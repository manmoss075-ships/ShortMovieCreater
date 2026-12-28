"""素材（画像・動画・音声）の保存と、AIに渡す形への加工。音声はAIには渡さず、Movie や縦型の動画に重ねる。"""

import json
import logging
import re
import shutil
import threading
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from app import media
from app.config import get_settings
from app.schemas.asset import ASSET_ID_PATTERN, Asset, AssetKind, RequestedSpeech, ScriptReference, VideoReference
from app.schemas.audio import OverlayAudio
from app.services.trash import AlreadyExistsError, move_to_trash, restore_from_trash

logger = logging.getLogger(__name__)

# 素材をごみ箱へ移す・ごみ箱から戻す間は、同じ素材の別の依頼に割り込ませない
_trash_lock = threading.Lock()

# 受け付けるファイルの拡張子と、その種類
_TYPES = {
    ".jpg": (AssetKind.IMAGE, "image/jpeg"),
    ".jpeg": (AssetKind.IMAGE, "image/jpeg"),
    ".png": (AssetKind.IMAGE, "image/png"),
    ".mp4": (AssetKind.VIDEO, "video/mp4"),
    ".mov": (AssetKind.VIDEO, "video/quicktime"),
    ".webm": (AssetKind.VIDEO, "video/webm"),
    ".mp3": (AssetKind.AUDIO, "audio/mpeg"),
    ".wav": (AssetKind.AUDIO, "audio/wav"),
    ".m4a": (AssetKind.AUDIO, "audio/mp4"),
    ".aac": (AssetKind.AUDIO, "audio/aac"),
    ".ogg": (AssetKind.AUDIO, "audio/ogg"),
}
# ブラウザーが送ってくる種類（Content-Type）から拡張子を決める。ファイル名に拡張子が無いときに使う
_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "video/mp4": ".mp4",
    "video/quicktime": ".mov",
    "video/webm": ".webm",
    "audio/mpeg": ".mp3",
    "audio/mp3": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/wave": ".wav",
    "audio/mp4": ".m4a",
    "audio/x-m4a": ".m4a",
    "audio/aac": ".aac",
    "audio/ogg": ".ogg",
}
# 種類の呼び名（利用者に見せる文面に使う）
_KIND_NAMES = {AssetKind.IMAGE: "画像", AssetKind.VIDEO: "動画", AssetKind.AUDIO: "音声"}

# 受け付けるファイルの大きさの上限（バイト）
MAX_BYTES = {AssetKind.IMAGE: 20 * 1024 * 1024, AssetKind.VIDEO: 200 * 1024 * 1024, AssetKind.AUDIO: 100 * 1024 * 1024}

# 台本を作るAIに見せる画像の長辺（ピクセル）。大きいほど細部まで読めるが、料金と時間が増える
_SCRIPT_IMAGE_SIDE = 1568
_SCRIPT_FRAME_SIDE = 1024
# 動画1本から抜き出して台本を作るAIに見せるコマの数
_SCRIPT_FRAMES = 4

# 動画生成モデル（Gemini Omni Flash）が参考として受け取れる範囲
MAX_VIDEO_REFERENCE_IMAGES = 6
VIDEO_REFERENCE_CLIP_SECONDS = 3
_VIDEO_IMAGE_SIDE = 2048
_VIDEO_CLIP_HEIGHT = 720


class AssetError(Exception):
    """素材を受け付けられない、または見つからない。文面は利用者にそのまま見せる。"""


def max_reference_videos(duration_seconds: int) -> int:
    """その長さの動画を作るときに、参考として渡せる動画の本数。"""
    return 3 if duration_seconds <= 10 else 1


def save_asset(filename: str | None, content_type: str | None, content: bytes) -> Asset:
    """アップロードされたファイルを確かめて保存する。"""
    extension = Path(filename or "").suffix.lower()
    if extension not in _TYPES:
        extension = _EXTENSIONS.get((content_type or "").split(";")[0].strip().lower(), "")
    if extension not in _TYPES:
        raise AssetError("使えるのは、画像（JPEG・PNG）・動画（MP4・MOV・WebM）・音声（MP3・WAV・M4A・AAC・OGG）です")
    kind, mime_type = _TYPES[extension]
    if not content:
        raise AssetError("ファイルが空です")
    if len(content) > MAX_BYTES[kind]:
        raise AssetError(f"{_KIND_NAMES[kind]}は{MAX_BYTES[kind] // (1024 * 1024)}MBまでです")

    asset_id = uuid.uuid4().hex
    path = get_settings().asset_dir / f"{asset_id}{extension}"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    try:
        # 拡張子だけ合っていて中身が壊れているファイルを、使う前に断る
        if kind is AssetKind.AUDIO:
            media.audio_seconds(path)
        else:
            if kind is AssetKind.VIDEO:
                media.video_seconds(path)
            media.to_jpeg(path, max_side=64, at_seconds=0 if kind is AssetKind.VIDEO else None)
    except media.MediaError as exc:
        path.unlink(missing_ok=True)
        logger.warning("素材を読めませんでした: %s", exc)
        raise AssetError("ファイルを読み込めませんでした。壊れているか、対応していない形式です") from exc

    # もとのファイル名は、一覧で見分けられるよう残す
    name = Path(filename or "").name
    if name:
        _write_info(path, {"filename": name})
    logger.info("素材を保存: 素材ID=%s 種類=%s 大きさ=%.1fMB", asset_id, kind.value, len(content) / 1e6)
    return _to_schema(path)


def save_video_file(source: Path, *, title: str = "", artist: str = "") -> Asset:
    """手元で作った動画（mp4）を素材として保存する。source は保存先へ移す。

    YouTubeから取り込んだ動画など、こちらで変換したファイルに使う。中身を確かめ、読めなければ AssetError。
    title・artist（もとの動画のタイトルとチャンネル名）は、素材の横に <素材ID>.json として残し、一覧で見せる。
    """
    try:
        media.video_seconds(source)
    except media.MediaError as exc:
        logger.warning("素材にする動画を読めませんでした: %s", exc)
        raise AssetError("動画を読み込めませんでした。変換に失敗した可能性があります") from exc

    asset_id = uuid.uuid4().hex
    path = get_settings().asset_dir / f"{asset_id}.mp4"
    path.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(source, path)
    if title or artist:
        _write_info(path, {"title": title, "artist": artist})
    logger.info("素材を保存: 素材ID=%s 種類=video 大きさ=%.1fMB", asset_id, path.stat().st_size / 1e6)
    return _to_schema(path)


def save_audio_file(source: Path, *, title: str, speech: RequestedSpeech | None = None) -> Asset:
    """手元で作った音声（mp3）を素材として保存する。source は保存先へ移す。

    AIで作ったナレーションなど、こちらで作ったファイルに使う。中身を確かめ、読めなければ AssetError。
    title は、一覧で見分けられるよう、タイトルとファイル名（<タイトル>.mp3）として残す。
    speech（依頼の番号と声の範囲）は、ジョブの記録が消えたあとも find_requested_speech() で探せるよう、一緒に残す。
    """
    try:
        media.audio_seconds(source)
    except media.MediaError as exc:
        logger.warning("素材にする音声を読めませんでした: %s", exc)
        raise AssetError("音声を読み込めませんでした。作成に失敗した可能性があります") from exc

    asset_id = uuid.uuid4().hex
    path = get_settings().asset_dir / f"{asset_id}.mp3"
    path.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(source, path)
    info = {"title": title, "filename": f"{title or 'narration'}.mp3"}
    _write_info(path, info if speech is None else {**info, "speech": speech.model_dump()})
    logger.info("素材を保存: 素材ID=%s 種類=audio 大きさ=%.1fMB", asset_id, path.stat().st_size / 1e6)
    return _to_schema(path)


def find_requested_speech(request_id: str) -> tuple[Asset, RequestedSpeech] | None:
    """AIへの依頼（request_id）でできた読み上げの音声と、その声の範囲。無ければ None。"""
    folder = get_settings().asset_dir
    for path in folder.glob("*.mp3") if folder.is_dir() else []:
        saved = _read_file(path).get("speech")
        if not isinstance(saved, dict) or saved.get("request_id") != request_id:
            continue
        try:
            return _to_schema(path), RequestedSpeech.model_validate(saved)
        except (FileNotFoundError, ValidationError) as exc:
            logger.warning("読み上げの音声の情報を読めません: 素材ID=%s 理由=%s", path.stem, exc)
    return None


def find_asset_file(asset_id: str) -> Path | None:
    """保存してある素材ファイルの場所を返す。無ければ None。"""
    return _find_file(get_settings().asset_dir, asset_id)


def _find_file(folder: Path, asset_id: str) -> Path | None:
    """folder から素材ファイルを探す。拡張子は素材ごとに違うので、IDで探して、横の情報のファイル（.json）は除く。"""
    if not re.fullmatch(ASSET_ID_PATTERN, asset_id):
        return None
    return next((path for path in folder.glob(f"{asset_id}.*") if path.suffix in _TYPES), None)


def list_assets() -> list[Asset]:
    """保存してある素材を、新しい順に返す。"""
    folder = get_settings().asset_dir
    if not folder.is_dir():
        return []
    paths = [
        path
        for path in folder.iterdir()
        if path.suffix in _TYPES and re.fullmatch(ASSET_ID_PATTERN, path.stem) and path.is_file()
    ]
    paths.sort(key=lambda path: path.stat().st_mtime, reverse=True)
    return [_to_schema(path) for path in paths]


def rename_asset(asset_id: str, title: str) -> Asset | None:
    """素材に名前を付ける。title が空なら名前を消し、ファイル名の表示に戻す。素材が無ければ None。"""
    path = find_asset_file(asset_id)
    if path is None:
        return None
    # 情報のファイルは丸ごと書き換わるので、ほかの項目（チャンネル名・ファイル名・声の範囲）を読んでから足す
    info = _read_file(path)
    info.pop("title", None)
    if title:
        info["title"] = title
    _write_info(path, info)
    logger.info("素材の名前を変更: 素材ID=%s", asset_id)
    return _to_schema(path)


def delete_asset(asset_id: str) -> bool:
    """素材を画面から見えなくする。無ければ False。

    ファイルは消さず、trash_dir の assets/ へ移す（restore_asset() で戻せる）。
    """
    trash = _trash_dir()
    with _trash_lock:
        path = find_asset_file(asset_id)
        if path is None:
            return False
        move_to_trash(path, trash)
    logger.info("素材を削除（%s へ移動）: 素材ID=%s", trash, asset_id)
    return True


def restore_asset(asset_id: str) -> Asset | None:
    """削除した素材を、名前などの情報と一緒に戻す。ごみ箱に無ければ None、もう戻っていれば AlreadyExistsError。"""
    with _trash_lock:
        if find_asset_file(asset_id) is not None:
            raise AlreadyExistsError("この素材は、もう一覧にあります。画面を再読み込みしてください")
        trashed = _find_file(_trash_dir(), asset_id)
        if trashed is None:
            return None
        asset = _to_schema(restore_from_trash(trashed, get_settings().asset_dir))
    logger.info("削除した素材を戻しました: 素材ID=%s", asset_id)
    return asset


def _trash_dir() -> Path:
    return get_settings().trash_dir / "assets"


def get_asset(asset_id: str) -> Asset | None:
    path = find_asset_file(asset_id)
    return _to_schema(path) if path else None


def overlay_audio(audio: OverlayAudio) -> media.BackgroundAudio:
    """重ねる音声の素材を探して確かめ、ffmpeg で重ねる形にする。見つからない・読めないなら AssetError。"""
    path = find_asset_file(audio.asset_id)
    if path is None:
        raise AssetError("重ねる音声が見つかりません。削除されたか、移動されています")
    if asset_kind(path) is not AssetKind.AUDIO:
        raise AssetError("重ねる音声には、音声の素材を選んでください")
    try:
        seconds = media.audio_seconds(path)
    except media.MediaError as exc:
        raise AssetError("重ねる音声を読み込めませんでした。音声の入ったファイルを選んでください") from exc
    if audio.start_seconds >= seconds:
        raise AssetError(
            f"音声を使い始める位置（{audio.start_seconds:g}秒）が、音声の長さ（{seconds:.1f}秒）を超えています"
        )
    return media.BackgroundAudio(
        path,
        volume=audio.volume,
        keep_original=audio.keep_original,
        loop=audio.loop,
        start=audio.start_seconds,
    )


def check_for_video(asset_ids: list[str], duration_seconds: int) -> None:
    """その素材の組み合わせを、動画を作るAIに渡せるか確かめる。渡せなければ AssetError。"""
    kinds = [asset_kind(path) for path in _find_all(asset_ids)]
    images, videos = kinds.count(AssetKind.IMAGE), kinds.count(AssetKind.VIDEO)
    if images > MAX_VIDEO_REFERENCE_IMAGES:
        raise AssetError(f"動画の参考にできる画像は{MAX_VIDEO_REFERENCE_IMAGES}枚までです（いま{images}枚）")
    limit = max_reference_videos(duration_seconds)
    if videos > limit:
        raise AssetError(
            f"{duration_seconds}秒の動画を作るときに参考にできる動画は{limit}本までです（いま{videos}本）"
        )


def references_for_script(asset_ids: list[str]) -> list[ScriptReference]:
    """素材を、台本を作るAIに見せる形にする。画像は縮め、動画は数コマの画像にする。"""
    references = []
    for number, path in enumerate(_find_all(asset_ids), start=1):
        kind = asset_kind(path)
        try:
            if kind is AssetKind.IMAGE:
                images = [media.to_jpeg(path, max_side=_SCRIPT_IMAGE_SIDE)]
            else:
                seconds = media.video_seconds(path)
                # 動画を等分した各区間の真ん中のコマを取る（最初と最後は暗転していることが多い）
                images = [
                    media.to_jpeg(path, max_side=_SCRIPT_FRAME_SIDE, at_seconds=seconds * (i + 0.5) / _SCRIPT_FRAMES)
                    for i in range(_SCRIPT_FRAMES)
                ]
        except media.MediaError as exc:
            raise AssetError(f"参考{number}を読み込めませんでした") from exc
        references.append(ScriptReference(number=number, kind=kind, images=images))
    return references


def references_for_video(asset_ids: list[str], work_dir: Path) -> list[VideoReference]:
    """素材を、動画を作るAIに渡せる形にして work_dir に書き出す。

    画像は縮めた JPEG に、動画は先頭3秒・音声なしの mp4 にする（モデルが参考にできる動画は3秒まで）。
    """
    references = []
    for number, path in enumerate(_find_all(asset_ids), start=1):
        kind = asset_kind(path)
        try:
            if kind is AssetKind.IMAGE:
                prepared = work_dir / f"reference{number}.jpg"
                prepared.write_bytes(media.to_jpeg(path, max_side=_VIDEO_IMAGE_SIDE))
                mime_type = "image/jpeg"
            else:
                prepared = work_dir / f"reference{number}.mp4"
                media.clip_video(
                    path, prepared, seconds=VIDEO_REFERENCE_CLIP_SECONDS, max_height=_VIDEO_CLIP_HEIGHT
                )
                mime_type = "video/mp4"
        except media.MediaError as exc:
            raise AssetError(f"参考{number}を読み込めませんでした") from exc
        references.append(VideoReference(number=number, kind=kind, path=prepared, mime_type=mime_type))
    return references


def _find_all(asset_ids: list[str]) -> list[Path]:
    """AIの参考にする素材を探す。見つからない、または参考にできない（音声）なら AssetError。"""
    paths = []
    for number, asset_id in enumerate(asset_ids, start=1):
        path = find_asset_file(asset_id)
        if path is None:
            raise AssetError(f"参考{number}の素材が見つかりません。もう一度アップロードしてください")
        if asset_kind(path) is AssetKind.AUDIO:
            raise AssetError(f"参考{number}は音声なので、参考にできません。画像か動画を選んでください")
        paths.append(path)
    return paths


def asset_kind(path: Path) -> AssetKind:
    """保存してある素材ファイルの種類。"""
    return _TYPES[path.suffix][0]



def _info_file(path: Path) -> Path:
    """素材の横に置く、素材の情報（もとの動画のタイトルか利用者が付けた名前、チャンネル名、アップロードしたファイル名）のファイル。"""
    return path.with_suffix(".json")


def _write_info(path: Path, info: dict[str, Any]) -> None:
    _info_file(path).write_text(json.dumps(info, ensure_ascii=False) + "\n", encoding="utf-8")


def _read_file(path: Path) -> dict[str, Any]:
    """情報のファイルの中身を、そのまま読む。無い・壊れているなら空。"""
    info = _info_file(path)
    if not info.is_file():
        return {}
    try:
        data = json.loads(info.read_text(encoding="utf-8"))
    except (ValueError, OSError) as exc:
        logger.warning("素材の情報（%s）を読めません: %s", info.name, exc)
        return {}
    return data if isinstance(data, dict) else {}


def _read_info(path: Path) -> dict[str, str]:
    """一覧に出す情報（名前など）を読む。無い・壊れているなら空。"""
    data = _read_file(path)
    return {key: value for key in ("title", "artist", "filename") if isinstance(value := data.get(key), str)}


def _to_schema(path: Path) -> Asset:
    kind, mime_type = _TYPES[path.suffix]
    return Asset(
        id=path.stem,
        kind=kind,
        mime_type=mime_type,
        url=f"/api/assets/{path.stem}/file",
        created_at=datetime.fromtimestamp(path.stat().st_mtime, tz=UTC),
        **_read_info(path),
    )
