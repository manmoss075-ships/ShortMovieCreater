"""YouTube の動画の情報の取得と、指定した範囲のダウンロード。yt-dlp を呼ぶ。

yt-dlp は YouTube 側の都合（非公開、地域制限、bot判定など）で失敗することが多い。
失敗はできるだけ種類を見分け、利用者にそのまま見せられる文面の YoutubeError にする。
見分けられなかった失敗は、yt-dlp の例外のまま投げる（呼び出し側がログに残して、一般的な文面を返す）。
"""

import logging
import re
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import yt_dlp
from yt_dlp.utils import DownloadError, GeoRestrictedError, download_range_func

logger = logging.getLogger(__name__)

# yt-dlp の出力は、このロガーに流す（DEBUG にすると進み具合まで出る）
_yt_dlp_logger = logging.getLogger(f"{__name__}.yt_dlp")

# 動画のIDの形（YouTube は11文字）
_VIDEO_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
_YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"}

# 通信の待ち時間（秒）と、失敗したときに試し直す回数
_SOCKET_TIMEOUT_SECONDS = 30
_RETRIES = 3

URL_HELP = "YouTubeの動画のURL（youtube.com/watch?v=…、youtu.be/…、youtube.com/shorts/…）を入力してください"


class YoutubeError(Exception):
    """YouTube の動画を取得できなかった。文面は利用者にそのまま見せる。"""


@dataclass(frozen=True)
class VideoInfo:
    video_id: str
    title: str
    channel: str
    duration_seconds: float
    thumbnail_url: str | None


def parse_video_id(url: str) -> str:
    """URL から動画のIDを取り出す。受け付けない形なら YoutubeError。

    受け付けるのは通常の動画（watch?v=）、短縮URL（youtu.be）、ショート（shorts/）だけ。
    再生リストの URL は断り、watch?v=…&list=… のように両方あるときは動画だけを見る。
    """
    text = url.strip()
    if not re.match(r"^https?://", text):
        text = f"https://{text}"
    parsed = urlparse(text)
    host = (parsed.hostname or "").lower()
    parts = [part for part in parsed.path.split("/") if part]

    video_id = ""
    if host == "youtu.be" and len(parts) == 1:
        video_id = parts[0]
    elif host in _YOUTUBE_HOSTS:
        if parts == ["watch"]:
            video_id = parse_qs(parsed.query).get("v", [""])[0]
        elif len(parts) == 2 and parts[0] == "shorts":
            video_id = parts[1]
        elif parts and parts[0] == "playlist":
            raise YoutubeError("再生リストは取り込めません。動画1本のURLを入力してください")
        elif parts and parts[0] == "live":
            raise YoutubeError("ライブ配信のURLは取り込めません。配信が終わった動画のURLを入力してください")

    if not _VIDEO_ID.match(video_id):
        raise YoutubeError(URL_HELP)
    return video_id


def watch_url(video_id: str) -> str:
    return f"https://www.youtube.com/watch?v={video_id}"


def fetch_info(video_id: str) -> VideoInfo:
    """動画をダウンロードせずに、タイトルや長さを取得する。取り込めない動画なら YoutubeError。"""
    with yt_dlp.YoutubeDL(_options()) as ydl:
        info = _call(lambda: ydl.extract_info(watch_url(video_id), download=False))

    live_status = info.get("live_status")
    if live_status in ("is_live", "is_upcoming"):
        raise YoutubeError("ライブ配信中や配信前の動画は取り込めません")
    if live_status == "post_live":
        raise YoutubeError("配信が終わったばかりで、YouTube側でまだ処理中です。時間をおいて試してください")
    duration = info.get("duration")
    if not duration:
        raise YoutubeError("動画の長さが分かりませんでした。ライブ配信や特殊な動画は取り込めません")

    return VideoInfo(
        video_id=video_id,
        title=info.get("title") or video_id,
        channel=info.get("channel") or info.get("uploader") or "",
        duration_seconds=float(duration),
        thumbnail_url=info.get("thumbnail"),
    )


def download_section(
    video_id: str,
    start_seconds: float,
    end_seconds: float,
    work_dir: Path,
    *,
    preroll_seconds: float = 0,
    force_keyframes: bool = False,
    cancel: threading.Event | None = None,
) -> tuple[Path, float]:
    """動画の start〜end 秒を、取れる最高画質（音声付き）で work_dir にダウンロードする。

    (ファイル, そのファイルの中で start が何秒目にあたるか) を返す。範囲の外はダウンロードしない。
    形式（AV1・VP9 など）は YouTube 次第なので、呼び出し側で変換し、返した位置から切り出す。

    映像は作り直さずに切り出すので、区切りのコマ（キーフレーム）でしか切れない。開始位置より後の
    区切りから始まると、映像が音声より遅れて始まり、最初が止まって見える。それを避けるため、
    preroll_seconds だけ前から取る。force_keyframes なら、切れ目で映像を作り直して正確に切る
    （確実だが、遅い）。cancel が立ったら、yt-dlp が進み具合を知らせてきたところで止める。
    """

    def stop_if_cancelled(_: dict) -> None:
        if cancel is not None and cancel.is_set():
            raise YoutubeError("ダウンロードを取り消しました")

    range_start = max(start_seconds - preroll_seconds, 0)
    options = _options() | {
        "progress_hooks": [stop_if_cancelled],
        # 最高画質の映像と最高音質の音声。分かれていなければ、両方入った最高のもの
        "format": "bv*+ba/b",
        "outtmpl": str(work_dir / "source.%(ext)s"),
        "download_ranges": download_range_func(None, [(range_start, end_seconds)]),
        "force_keyframes_at_cuts": force_keyframes,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = _call(lambda: ydl.extract_info(watch_url(video_id), download=True))

    downloads = info.get("requested_downloads") or []
    path = Path(downloads[0]["filepath"]) if downloads and downloads[0].get("filepath") else None
    if path is None or not path.is_file():
        raise YoutubeError("ダウンロードしたファイルが見つかりませんでした。もう一度試してください")
    return path, start_seconds - range_start


def _options() -> dict:
    return {
        "quiet": True,
        "no_warnings": False,
        "noprogress": True,
        "noplaylist": True,
        "socket_timeout": _SOCKET_TIMEOUT_SECONDS,
        "retries": _RETRIES,
        "logger": _YtDlpLogger(),
    }


def _call[T](action: Callable[[], T]) -> T:
    """yt-dlp を呼び、見分けられる失敗を YoutubeError にする。"""
    try:
        return action()
    except DownloadError as exc:
        message = explain(exc)
        if message is None:
            raise
        # 利用者向けの文面に変える前の、yt-dlp の文面を残しておく
        logger.warning("yt-dlp が失敗: %s", exc)
        raise YoutubeError(message) from exc


# 失敗の文面に含まれる言葉と、利用者に見せる文面。上から順に調べる
# （「Sign in to confirm you're not a bot」は「Sign in」より先に、
#   「Service Unavailable」(503) や「format is not available」は「unavailable」より先に調べる、など順番に意味がある）
_PATTERNS: list[tuple[tuple[str, ...], str]] = [
    (("not a bot",), "YouTubeに自動アクセスと判定されました。時間をおいて試してください"),
    (("private video",), "非公開の動画は取り込めません"),
    (
        ("confirm your age", "age-restricted", "inappropriate for some users"),
        "年齢制限のある動画は、ログインが必要なため取り込めません",
    ),
    (
        ("members-only", "join this channel", "channel's members", "members only"),
        "メンバー限定の動画は取り込めません",
    ),
    (
        ("not made this video available in your country", "not available in your country", "geo restrict"),
        "この地域では見られない動画です",
    ),
    (
        ("live event will begin", "premieres in", "premiere will begin"),
        "ライブ配信中や配信前の動画は取り込めません",
    ),
    (("sign in", "login required", "log in"), "ログインが必要な動画は取り込めません"),
    (("requested format is not available",), "取得できる形式の動画が見つかりませんでした"),
    (
        (
            "unable to download webpage",
            "unable to download api page",
            "timed out",
            "connection",
            "network is unreachable",
            "name resolution",
            "name or service not known",
            "getaddrinfo",
            "http error 5",
        ),
        "YouTubeにつながりませんでした。ネットワークを確認して、もう一度試してください",
    ),
    (
        (
            "unavailable",
            "has been removed",
            "no longer available",
            "is not available",
            "does not exist",
            "has been terminated",
            "copyright",
            "incomplete youtube id",
        ),
        "この動画は削除されたか、存在しません",
    ),
    (("ffmpeg",), "動画をダウンロードしながら切り出せませんでした。もう一度試してください"),
]


def explain(exc: DownloadError) -> str | None:
    """yt-dlp の失敗を、利用者に見せる文面にする。見分けられなければ None。"""
    original = exc.exc_info[1] if exc.exc_info else None
    if isinstance(original, GeoRestrictedError):
        return "この地域では見られない動画です"
    # 429 は「http error 4」系の中でも別扱いにしたいので、先に調べる
    text = f"{exc} {original or ''}".lower()
    if "http error 429" in text or "too many requests" in text:
        return "YouTubeへのアクセスが多すぎると判定されました。時間をおいて試してください"
    if isinstance(original, (TimeoutError, ConnectionError)):
        return "YouTubeにつながりませんでした。ネットワークを確認して、もう一度試してください"
    for words, message in _PATTERNS:
        if any(word in text for word in words):
            return message
    return None


class _YtDlpLogger:
    """yt-dlp の出力を、アプリのログに流す。"""

    def debug(self, message: str) -> None:
        _yt_dlp_logger.debug(message)

    def info(self, message: str) -> None:
        _yt_dlp_logger.debug(message)

    def warning(self, message: str) -> None:
        _yt_dlp_logger.warning(message)

    def error(self, message: str) -> None:
        # 失敗は例外として呼び出し側に届き、そこでログに出すので、ここでは debug に留める
        _yt_dlp_logger.debug(message)
