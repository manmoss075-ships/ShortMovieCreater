"""Movie の画面のタイムラインで組んだ動画を、1本の動画にする。AIは使わない。

映像のトラックの動画・画像を並びの順に隙間なくつなげ（動画は使う範囲だけを切り出す）、
音声のトラックの音声を、それぞれ決めた位置から重ねる。つなげる仕組みは media.concat_videos。
ずっと出す文字（タイトル・アーティスト名・下の文字）と字幕は、透明な絵に描いて映像の上に重ねる（字幕は決めた時間だけ）。
重ねる順は、映像 → ずっと出す文字 → 字幕。

時間がかかるので、ジョブにして裏のスレッドで進める。できた動画は新しい動画として backend/data/videos/ に置く。
"""

import logging
import tempfile
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, replace
from datetime import datetime
from itertools import accumulate
from pathlib import Path

from PIL import Image

from app import layout, media
from app.progress import log_progress
from app.schemas.asset import AssetKind
from app.schemas.movie import (
    FixedTextRole,
    MovieAudioClip,
    MovieFixedText,
    MovieJob,
    MovieRequest,
    MovieSubtitle,
    MovieTransition,
    MovieVideoClip,
)
from app.schemas.video import Video, VideoKind, VideoOrientation
from app.services.asset import asset_kind, find_asset_file
from app.services.job_runner import Job, JobRunner
from app.services.layout_styles import default_layout
from app.services.project import project_edited_at
from app.services.video import find_video_file, save_video_file

logger = logging.getLogger(__name__)

# 使う範囲が、もとの長さを少しはみ出すのは許す（秒）。長さの丸めのずれのため
_LENGTH_TOLERANCE_SECONDS = 0.1

# 字幕の既定の大きさと置き場所（向きごと）。縦は Instagram の画面の下の文字やボタンに隠れないよう、高めに置く。
# 画面のプレビュー（frontend の modules/movie.ts の MOVIE_CAPTION）と同じ値にする
CAPTIONS = {
    VideoOrientation.HORIZONTAL: layout.Caption(size=60, margin_bottom=80, padding_x=120),
    VideoOrientation.VERTICAL: layout.Caption(size=56, margin_bottom=380, padding_x=80),
}

# 横の画面の、ずっと出す文字の決まった場所（ピクセル）。縦は Shorts と同じ場所（layout.toml）に置く。
# タイトルの上端は、画面の上から 8%。下の文字の下端は、既定の大きさの字幕2行（下端から 80px に78px ずつ）に重ならない高さ。
# 画面のプレビュー（frontend の modules/movie.ts の HORIZONTAL_FIXED_TEXT）と同じ値にする
HORIZONTAL_HEADING_TOP = 86
HORIZONTAL_BOTTOM_MARGIN = 260

_FIXED_TEXT_NAMES = {
    FixedTextRole.TITLE: "タイトル",
    FixedTextRole.ARTIST: "アーティスト名",
    FixedTextRole.BOTTOM: "下の文字",
}


@dataclass(frozen=True)
class _FixedText:
    """描いた、ずっと出す文字と、重ねる位置の上端の y。"""

    image: Image.Image
    y: int = 0


@dataclass(frozen=True)
class _Caption:
    """描いた字幕1つと、できあがる動画で出す時間（秒）。"""

    image: Image.Image
    start: float
    end: float


def _media_transition(clip: MovieVideoClip, width: int) -> media.Transition | None:
    """映像の1本の前のつなぎ目を、ffmpeg での作り方にする。width は動画の幅（ブレや色ずれの大きさをこれに合わせる）。

    長さ（transition_seconds）の指定が無ければ、効果ごとの既定の長さにする。
    """
    join = _default_transition(clip.transition, width)
    if join is None or clip.transition_seconds is None:
        return join
    return replace(join, seconds=clip.transition_seconds)


def _default_transition(transition: MovieTransition, width: int) -> media.Transition | None:
    """つなぎ目の効果を、既定の長さで ffmpeg での作り方にする（長さは frontend の modules/movie.ts と同じ）。"""
    match transition:
        case MovieTransition.NONE:
            return None
        case MovieTransition.FADE:
            return media.Transition("fade", 0.5)
        case MovieTransition.FADE_BLACK:
            return media.Transition("fadeblack", 0.6)
        case MovieTransition.FADE_WHITE:
            return media.Transition("fadewhite", 0.6)
        case MovieTransition.SLIDE_LEFT:
            return media.Transition("slideleft", 0.4)
        case MovieTransition.SLIDE_RIGHT:
            return media.Transition("slideright", 0.4)
        case MovieTransition.SLIDE_UP:
            return media.Transition("slideup", 0.4)
        case MovieTransition.SLIDE_DOWN:
            return media.Transition("slidedown", 0.4)
        case MovieTransition.WHIP_PAN:
            # 素早く横へ流しながら、横方向だけに強くぼかす
            return media.Transition("slideleft", 0.3, (f"avgblur=sizeX={width // 20}:sizeY=1",))
        case MovieTransition.GLITCH:
            # 短く切り替えながら、赤と青を左右にずらし、ノイズを乗せる
            shift = width // 30
            return media.Transition(
                "fade", 0.3, (f"rgbashift=rh={shift}:bh=-{shift}:gv={shift // 2}", "noise=alls=40:allf=t")
            )


class MovieError(Exception):
    """動画にできない（素材が見つからない、読めない、使う範囲が長さを超える、作るのに失敗した）。文面は利用者に見せてよい。"""


@dataclass(kw_only=True)
class _MovieJob(Job[Video]):
    video_clip_count: int
    audio_clip_count: int
    transitions: list[MovieTransition]
    project_id: str | None
    # 依頼を受けた時点の作品の edited_at。作っている間に作品を直しても変えない
    project_edited_at: datetime | None


runner: JobRunner[_MovieJob] = JobRunner(
    "タイムラインからの動画の作成",
    explained_errors=(MovieError,),
    failure_message="動画を作れませんでした。もう一度試しても直らなければ、「設定」の「困ったとき」を見てください。",
)


def start_movie_job(request: MovieRequest) -> MovieJob:
    """動画にする処理を裏で始め、ジョブをすぐに返す。

    始める前に分かる問題（作品や素材が見つからない、読めない、使う範囲が長さを超える）は、ジョブにせずその場で MovieError にする。
    """
    # 素材を調べている間に作品を直されても、その分を書き出したことにしないよう、最初に読む
    edited_at = None if request.project_id is None else _project_edited_at(request.project_id)
    clips = [_video_clip(number, clip) for number, clip in enumerate(request.video_clips, start=1)]
    placed = [_audio_clip(number, clip) for number, clip in enumerate(request.audio_clips, start=1)]
    total = request.total_seconds()
    # 全体より後ろから鳴らし始める音声は、鳴らないので入れない
    placed = [audio for audio in placed if audio.at < total]

    joins = [_media_transition(clip, request.orientation.width) for clip in request.video_clips[1:]]
    fixed_texts = _fixed_texts(request)
    captions = _captions(request, joins)

    title = request.title.strip() or f"Movie（{len(clips)}本）"
    job = _MovieJob(
        title=title,
        video_clip_count=len(clips),
        audio_clip_count=len(request.audio_clips),
        transitions=request.transitions(),
        project_id=request.project_id,
        project_edited_at=edited_at,
        work=lambda: _render(job, clips, placed, request.orientation, request.original_volume, joins, fixed_texts, captions),
    )
    return runner.start(
        job,
        _to_schema,
        タイトル=title,
        映像=len(clips),
        音声=len(placed),
        ずっと出す文字=len(request.fixed_texts),
        字幕=len(captions),
        向き=request.orientation.value,
        つなぎ目=",".join(transition.value for transition in request.transitions()) or "なし",
        長さ=f"{total:.1f}秒",
        作品=request.project_id or "なし",
    )


def _project_edited_at(project_id: str) -> datetime:
    """作品の edited_at。作品が見つからなければ MovieError。"""
    edited_at = project_edited_at(project_id)
    if edited_at is None:
        raise MovieError("書き出す作品が見つかりません。削除されたか、移動されています。")
    return edited_at


def _video_clip(number: int, clip: MovieVideoClip) -> media.Clip:
    """映像のトラックの1本を、つなげる1本にする。見つからない・使えない・範囲が長さを超えるなら MovieError。"""
    framing = None if clip.framing is None else media.Framing(clip.framing.zoom, clip.framing.x, clip.framing.y)
    if clip.video_id is not None:
        path = find_video_file(clip.video_id)
        if path is None:
            raise MovieError(f"映像の{number}本目の動画が見つかりません。削除されたか、移動されています。")
    else:
        path = find_asset_file(clip.asset_id or "")
        if path is None:
            raise MovieError(f"映像の{number}本目の素材が見つかりません。削除されたか、移動されています。")
        match asset_kind(path):
            case AssetKind.IMAGE:
                return media.Clip(path, still_seconds=clip.seconds, framing=framing)
            case AssetKind.AUDIO:
                raise MovieError(f"映像の{number}本目は音声なので、映像のトラックには置けません")
            case AssetKind.VIDEO:
                pass
    length = _length(path, media.video_seconds, f"映像の{number}本目の動画")
    _check_range(clip.start_seconds, clip.seconds, length, f"映像の{number}本目の動画")
    return media.Clip(path, start=clip.start_seconds, seconds=clip.seconds, framing=framing, volume=clip.volume)


def _audio_clip(number: int, clip: MovieAudioClip) -> media.PlacedAudio:
    """音声のトラックの1つを、置く音声にする。見つからない・音声でない・範囲が長さを超えるなら MovieError。"""
    path = find_asset_file(clip.asset_id)
    if path is None:
        raise MovieError(f"音声の{number}つ目の素材が見つかりません。削除されたか、移動されています。")
    if asset_kind(path) != AssetKind.AUDIO:
        raise MovieError(f"音声の{number}つ目は音声ではないので、音声のトラックには置けません")
    length = _length(path, media.audio_seconds, f"音声の{number}つ目")
    _check_range(clip.start_seconds, clip.seconds, length, f"音声の{number}つ目")
    return media.PlacedAudio(
        path,
        at=clip.at_seconds,
        start=clip.start_seconds,
        seconds=clip.seconds,
        volume=clip.volume,
        repeat=clip.repeat,
        fade_out=clip.fade_out,
    )


def _length(path: Path, measure: Callable[[Path], float], name: str) -> float:
    """ファイルの長さ（秒）。読めなければ MovieError。"""
    try:
        return measure(path)
    except media.MediaError as exc:
        raise MovieError(f"{name}を読み込めませんでした") from exc


def _check_range(start: float, seconds: float, length: float, name: str) -> None:
    """start 秒目から seconds 秒が、長さ length に収まるか確かめる。"""
    if start + seconds > length + _LENGTH_TOLERANCE_SECONDS:
        raise MovieError(
            f"{name}は{length:.1f}秒しかありません。{start:.1f}秒目から{seconds:.1f}秒は使えません"
        )


def _fixed_texts(request: MovieRequest) -> list[_FixedText]:
    """ずっと出す文字を絵にする。収まらなければ MovieError。

    場所を決めていない文字は、縦なら Shorts と同じ場所、横なら HORIZONTAL_ の場所に置く。
    見た目は、Shorts と同じく、画面で保存した見た目（無ければ layout.toml）に、文字ごとの style を上書きする。
    """
    if not request.fixed_texts:
        return []
    texts = {fixed.role: fixed for fixed in request.fixed_texts}
    styles = {role.value: fixed.style for role, fixed in texts.items() if fixed.style is not None}
    try:
        settings = layout.with_styles(default_layout(), layout.TextStyles(**styles))
    except layout.LayoutError as exc:
        raise MovieError(str(exc)) from exc

    images = []
    canvas = (request.orientation.width, request.orientation.height)
    vertical = request.orientation is VideoOrientation.VERTICAL
    title, artist, bottom = (texts.get(role) for role in FixedTextRole)
    show_title = title is not None and title.position is None
    show_artist = artist is not None and artist.position is None
    if show_title or show_artist:
        shown = [_FIXED_TEXT_NAMES[fixed.role] for fixed in (title, artist) if fixed is not None]
        with _fits("と".join(shown)):
            image = layout.render_heading(
                canvas,
                settings.top,
                title.text if title else "",
                artist.text if artist else "",
                top=None if vertical else HORIZONTAL_HEADING_TOP,
                show_title=show_title,
                show_artist=show_artist,
            )
        images.append(_FixedText(image))
    if bottom is not None and bottom.position is None:
        with _fits(_FIXED_TEXT_NAMES[bottom.role]):
            if vertical:
                image = layout.render_bottom(settings, bottom.text, transparent=True)
                images.append(_FixedText(image, settings.bottom_y))
            else:
                images.append(_FixedText(_placed_text(canvas, settings, bottom)))
    for fixed in (title, artist, bottom):
        if fixed is not None and fixed.position is not None:
            with _fits(_FIXED_TEXT_NAMES[fixed.role]):
                images.append(_FixedText(_placed_text(canvas, settings, fixed)))
    return images


def _placed_text(canvas: tuple[int, int], settings: layout.LayoutSettings, fixed: MovieFixedText) -> Image.Image:
    """ずっと出す文字1つを、字幕と同じ描き方で、決めた場所（無ければ下端から HORIZONTAL_BOTTOM_MARGIN）に描く。"""
    match fixed.role:
        case FixedTextRole.TITLE:
            layer, style = settings.top, settings.top.title
        case FixedTextRole.ARTIST:
            layer, style = settings.top, settings.top.artist
        case FixedTextRole.BOTTOM:
            layer, style = settings.bottom, settings.bottom.text
    caption = layout.Caption(
        size=style.size,
        margin_bottom=HORIZONTAL_BOTTOM_MARGIN,
        padding_x=layer.padding_x,
        line_spacing=layer.line_spacing,
        max_lines=style.max_lines,
    )
    center = None if fixed.position is None else (fixed.position.x, fixed.position.y)
    return layout.render_caption(canvas, caption, fixed.text, _FIXED_TEXT_NAMES[fixed.role], center, style)


@contextmanager
def _fits(name: str) -> Iterator[None]:
    """文字が収まらないとき（LayoutError）の文面を、Movie の画面でできる直し方にする。"""
    try:
        yield
    except layout.LayoutError as exc:
        raise MovieError(f"{name}が収まりません。文字を減らすか、文字の大きさを小さくしてください") from exc


def _captions(request: MovieRequest, joins: list[media.Transition | None]) -> list[_Caption]:
    """字幕を絵にし、出す時間を、できあがる動画の時間にする。収まらない字幕は MovieError。

    つなぎ目を重ねて切り替えると、その分だけ後ろの映像が前にずれるので、字幕も同じだけ前にずらす。
    全体より後ろから出す字幕は、出ないので入れない。
    """
    durations = [clip.seconds for clip in request.video_clips]
    overlaps = media.transition_overlaps(durations, joins)
    # つなぎ目の位置（タイムラインの時間）
    boundaries = list(accumulate(durations))[:-1]
    total = request.total_seconds()
    canvas = (request.orientation.width, request.orientation.height)
    caption = CAPTIONS[request.orientation]
    look = request.caption_style or layout.CaptionStyle()

    def output_time(at: float) -> float:
        return at - sum(overlap for boundary, overlap in zip(boundaries, overlaps, strict=True) if boundary <= at + 1e-6)

    captions = []
    for number, subtitle in enumerate(request.subtitles, start=1):
        if subtitle.at_seconds >= total:
            continue
        start = output_time(subtitle.at_seconds)
        end = output_time(min(subtitle.at_seconds + subtitle.seconds, total))
        if end <= start:
            continue
        captions.append(_Caption(image=_caption_image(canvas, caption, look, subtitle, number), start=start, end=end))
    return captions


def _caption_image(
    canvas: tuple[int, int], caption: layout.Caption, look: layout.CaptionStyle, subtitle: MovieSubtitle, number: int
) -> Image.Image:
    try:
        center = None if subtitle.position is None else (subtitle.position.x, subtitle.position.y)
        style = layout.caption_text_style(caption, look)
        if subtitle.style is not None:
            style = layout.override_style(style, subtitle.style)
        return layout.render_caption(canvas, caption, subtitle.text, f"字幕の{number}つ目", center, style)
    except layout.LayoutError as exc:
        raise MovieError(
            f"字幕の{number}つ目が長すぎます。折り返して{caption.max_lines}行に収まるよう、"
            "文字を減らすか、文字の大きさを小さくしてください"
        ) from exc


def get_movie_job(job_id: str) -> MovieJob | None:
    """ジョブを返す。無ければ None。"""
    return runner.get(job_id, _to_schema)


def list_movie_jobs() -> list[MovieJob]:
    """ジョブを新しい順に返す。"""
    return runner.list_all(_to_schema)


def _render(
    job: _MovieJob,
    clips: list[media.Clip],
    placed: list[media.PlacedAudio],
    orientation: VideoOrientation,
    original_volume: float,
    joins: list[media.Transition | None],
    fixed_texts: list[_FixedText],
    captions: list[_Caption],
) -> Video:
    with tempfile.TemporaryDirectory() as work_dir:
        output = Path(work_dir) / "movie.mp4"
        overlays = []
        # 後に重ねるものほど上に出る。字幕が読めるよう、ずっと出す文字を先に重ねる
        for number, fixed in enumerate(fixed_texts, start=1):
            path = Path(work_dir) / f"fixed{number}.png"
            fixed.image.save(path)
            overlays.append(media.Overlay(image=path, y=fixed.y))
        for number, caption in enumerate(captions, start=1):
            path = Path(work_dir) / f"caption{number}.png"
            caption.image.save(path)
            overlays.append(media.Overlay(image=path, y=0, start=caption.start, end=caption.end))
        try:
            with log_progress(logger, f"タイムラインから動画を作成中: ジョブID={job.id} 映像={len(clips)} 音声={len(placed)}"):
                media.concat_videos(
                    clips,
                    output,
                    canvas=(orientation.width, orientation.height),
                    transitions=joins,
                    placed_audio=placed,
                    original_volume=original_volume,
                    overlays=overlays,
                    cancel=job.cancelled,
                )
            seconds = media.video_seconds(output)
        except media.MediaError as exc:
            # 取り消したときも MediaError になるが、その場合は土台が記録を残さずに終える
            logger.warning("タイムラインから動画を作るのに失敗: ジョブID=%s 理由=%s", job.id, exc)
            raise MovieError("動画を作れませんでした。もとの動画・画像・音声が壊れていないか確認してください") from exc
        # 取り消されていたら、動画として保存しない
        job.raise_if_cancelled()
        video = save_video_file(
            output,
            orientation,
            max(round(seconds), 1),
            title=job.title,
            kind=VideoKind.MOVIE,
            project_id=job.project_id,
            project_edited_at=job.project_edited_at,
        )
    logger.info("タイムラインから作った動画を保存: ジョブID=%s 動画ID=%s 長さ=%.1f秒", job.id, video.id, seconds)
    return video


def _to_schema(job: _MovieJob) -> MovieJob:
    return MovieJob(
        id=job.id,
        status=job.status,
        title=job.title,
        video_clip_count=job.video_clip_count,
        audio_clip_count=job.audio_clip_count,
        transitions=job.transitions,
        project_id=job.project_id,
        created_at=job.created_at,
        elapsed_seconds=job.elapsed_seconds,
        video=job.result,
        error=job.error,
    )
