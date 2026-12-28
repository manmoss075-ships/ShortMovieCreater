"""切り抜いた動画（か画像）を、縦型（9:16）のレイアウトに組み立てる。AIは使わない。

中央に画像を置くときは、指定した長さだけ画像を出し続ける動画にしてから、動画と同じように組み立てる。

上部（タイトル・アーティスト名）と下部（歌詞・字幕など）のレイヤーを絵として描き（app/layout.py）、
中央の動画と ffmpeg で重ねる（app/media.py）。組み立ては動画の長さによって数十秒〜数分かかるので、
ジョブにして裏のスレッドで進める。
"""

import io
import logging
import tempfile
from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from app import layout, media
from app.config import get_settings
from app.layout import LayoutError
from app.progress import log_progress
from app.schemas.asset import AssetKind
from app.schemas.layout import LayoutJob, LayoutPreviewRequest, LayoutRequest
from app.schemas.video import Video, VideoKind, VideoOrientation
from app.services.asset import AssetError, find_asset_file, get_asset, overlay_audio
from app.services.job_runner import Job, JobRunner
from app.services.layout_styles import saved_styles
from app.services.video import save_video_file

logger = logging.getLogger(__name__)


@dataclass(kw_only=True)
class _LayoutJob(Job[Video]):
    source_asset_id: str
    audio_asset_id: str | None


runner: JobRunner[_LayoutJob] = JobRunner(
    "縦型レイアウト",
    explained_errors=(LayoutError, AssetError),
    failure_message="縦型の動画を作れませんでした。docker compose logs backend で原因を確認してください。",
)


@dataclass(frozen=True)
class _SubtitleImage:
    image: Image.Image
    y: int
    start: float
    end: float


@dataclass(frozen=True)
class _Prepared:
    """組み立ての材料。中央に置く動画（か画像）と、描き終えた文字のレイヤー。"""

    source: Path
    # 中央の動画（画像）を画面いっぱいに広げるか
    full_screen: bool
    # 中央の動画（画像）のどこを映すか。None なら枠に収める（画面いっぱいなら真ん中）
    framing: media.Framing | None
    # 中央に画像を置くときの、できあがる動画の長さ（秒）。動画なら None
    image_seconds: float | None
    settings: layout.LayoutSettings
    top: Image.Image
    bottom: Image.Image
    subtitles: list[_SubtitleImage]
    audio: media.BackgroundAudio | None


def _prepare(request: LayoutRequest) -> _Prepared:
    """素材と設定を確かめ、文字のレイヤーを描く。本番の組み立てとプレビューで同じものを使う。

    問題（素材が無い、設定の誤り、文字が収まらない、字幕の時間が動画を超える、重ねる音声が使えない）は、
    AssetError か LayoutError で返す。
    """
    asset = get_asset(request.asset_id)
    source = find_asset_file(request.asset_id)
    if asset is None or source is None:
        raise AssetError("中央に置く動画の素材が見つかりません")
    if asset.kind not in (AssetKind.VIDEO, AssetKind.IMAGE):
        raise AssetError("中央に置けるのは動画か画像の素材だけです")
    image_seconds = None
    if asset.kind is AssetKind.IMAGE:
        if request.image_seconds is None:
            raise LayoutError("中央に画像を置くときは、動画の長さ（秒）を指定してください")
        image_seconds = request.image_seconds

    # 動画ごとに細かく設定していなければ、画面で保存した見た目（無ければ layout.toml のまま）
    styles = request.styles or saved_styles()
    settings = layout.with_styles(layout.load_settings(get_settings().layout_file), styles)
    if request.subtitles and settings.subtitle.position == "bottom" and request.bottom_text.strip():
        raise LayoutError("時間指定の字幕を下部に出すときは、下部の文字は使えません。どちらかを空にしてください")
    return _Prepared(
        source=source,
        full_screen=request.full_screen,
        framing=media.Framing(**request.framing.model_dump()) if request.framing else None,
        image_seconds=image_seconds,
        settings=settings,
        top=layout.render_top(settings.top, request.title.strip(), request.artist.strip(), transparent=request.full_screen),
        bottom=layout.render_bottom(settings, request.bottom_text, transparent=request.full_screen),
        subtitles=_render_subtitles(request, settings, source, image_seconds),
        audio=overlay_audio(request.audio) if request.audio else None,
    )


def start_layout_job(request: LayoutRequest) -> LayoutJob:
    """組み立てを裏で始め、ジョブをすぐに返す。

    始める前に分かる問題は、ジョブにせずその場で返す。そのために、文字のレイヤーはここで描いておく。
    """
    prepared = _prepare(request)
    job = _LayoutJob(
        title=request.title.strip(),
        source_asset_id=request.asset_id,
        audio_asset_id=request.audio.asset_id if request.audio else None,
        work=lambda: _compose(job, prepared),
    )
    return runner.start(
        job,
        _to_schema,
        素材ID=request.asset_id,
        タイトル=job.title,
        文字の見た目="細かく設定" if request.styles else ("保存した設定" if saved_styles() else "layout.toml"),
        字幕=f"{len(prepared.subtitles)}件（{prepared.settings.subtitle.position}）" if prepared.subtitles else "なし",
        音声="あり" if prepared.audio else "なし",
        中央="動画" if prepared.image_seconds is None else f"画像（{prepared.image_seconds:g}秒）",
        画面いっぱい="はい" if prepared.full_screen else "いいえ",
    )


def preview_layout(request: LayoutPreviewRequest) -> bytes:
    """動画を作らずに、at_seconds 秒目のコマで仕上がりの1枚（9:16 の JPEG）を作って返す。

    中央にはそのコマ（画像ならその画像）を、本番と同じ大きさ・位置で置き、その時刻に出る時間指定の字幕だけを重ねる。
    """
    prepared = _prepare(request)
    try:
        if prepared.image_seconds is not None:
            at = min(request.at_seconds, prepared.image_seconds)
            frame = Image.open(io.BytesIO(media.to_jpeg(prepared.source, max_side=1920)))
        else:
            duration = media.video_seconds(prepared.source)
            # 最後のコマより後を指定されても、最後のあたりのコマを見せる。長さぎりぎりはコマが無いことがあるので、
            # 少し手前（フレームレートが低い動画でも1コマ以上ある 0.25 秒前）にする
            at = min(request.at_seconds, max(duration - 0.25, 0))
            frame = Image.open(io.BytesIO(media.to_jpeg(prepared.source, max_side=1920, at_seconds=at)))
    except media.MediaError as exc:
        raise AssetError("中央に置く素材を読み込めませんでした") from exc
    shown = [(s.image, s.y) for s in prepared.subtitles if s.start <= at < s.end]
    image = layout.compose_preview(
        prepared.settings,
        frame,
        prepared.top,
        prepared.bottom,
        shown,
        full_screen=prepared.full_screen,
        framing=prepared.framing,
    )
    output = io.BytesIO()
    image.convert("RGB").save(output, format="JPEG", quality=85)
    return output.getvalue()


def _render_subtitles(
    request: LayoutRequest, settings: layout.LayoutSettings, source: Path, image_seconds: float | None
) -> list[_SubtitleImage]:
    """時間指定の字幕を絵にする。動画の長さを超える字幕や、収まらない字幕は LayoutError。

    中央が画像なら、動画の長さは image_seconds。
    """
    if not request.subtitles:
        return []
    if image_seconds is not None:
        duration = image_seconds
    else:
        try:
            duration = media.video_seconds(source)
        except media.MediaError as exc:
            raise AssetError("中央に置く動画を読み込めませんでした") from exc
    images = []
    for number, subtitle in enumerate(request.subtitles, start=1):
        # 動画の長さは小数で、画面のつまみは0.1秒刻みなので、少しだけ余裕を持たせる
        if subtitle.end_seconds > duration + 0.1:
            raise LayoutError(
                f"{number}行目の字幕の終了（{subtitle.end_seconds:g}秒）が、動画の長さ（{duration:.1f}秒）を超えています"
            )
        image, y = layout.render_subtitle(settings, subtitle.text, f"{number}行目の字幕")
        images.append(_SubtitleImage(image=image, y=y, start=subtitle.start_seconds, end=subtitle.end_seconds))
    return images


def get_layout_job(job_id: str) -> LayoutJob | None:
    """ジョブを返す。無ければ None。"""
    return runner.get(job_id, _to_schema)


def list_layout_jobs() -> list[LayoutJob]:
    """ジョブを新しい順に返す。"""
    return runner.list_all(_to_schema)


def _compose(job: _LayoutJob, prepared: _Prepared) -> Video:
    source, settings, top, bottom, subtitles = (
        prepared.source,
        prepared.settings,
        prepared.top,
        prepared.bottom,
        prepared.subtitles,
    )
    # レイヤーの絵と、組み立てた動画（保存先へ移す前）は、一時フォルダーに置く
    with tempfile.TemporaryDirectory() as work_dir:
        work = Path(work_dir)
        top_path, bottom_path = work / "top.png", work / "bottom.png"
        top.save(top_path)
        bottom.save(bottom_path)
        # 高さが0のレイヤーは重ねない。字幕は上下のレイヤーの上に、指定した時間だけ重ねる
        overlays = [
            media.Overlay(image=path, y=y)
            for path, y, height in [
                (top_path, 0, settings.top.height),
                (bottom_path, settings.bottom_y, settings.bottom_height),
            ]
            if height > 0
        ]
        for number, subtitle in enumerate(subtitles, start=1):
            path = work / f"subtitle{number}.png"
            subtitle.image.save(path)
            overlays.append(media.Overlay(image=path, y=subtitle.y, start=subtitle.start, end=subtitle.end))
        output = work / "layout.mp4"
        try:
            # 画像は、指定した長さだけ出し続ける動画にしてから組み立てる
            if prepared.image_seconds is not None:
                still = work / "still.mp4"
                media.still_to_video(source, still, seconds=prepared.image_seconds, cancel=job.cancelled)
                source = still
            with log_progress(logger, f"縦型の動画を組み立て中: ジョブID={job.id}"):
                media.compose_layers(
                    source,
                    output,
                    canvas=(layout.CANVAS_WIDTH, layout.CANVAS_HEIGHT),
                    video_box=(layout.CANVAS_WIDTH, layout.VIDEO_HEIGHT, settings.video_y),
                    video_background=settings.center.background,
                    cancel=job.cancelled,
                    overlays=overlays,
                    audio=prepared.audio,
                    full_screen=prepared.full_screen,
                    framing=prepared.framing,
                )
            seconds = media.video_seconds(output)
        except media.MediaError as exc:
            logger.warning("組み立てに失敗: ジョブID=%s 理由=%s", job.id, exc)
            raise LayoutError("動画を組み立てられませんでした。もとの動画が壊れていないか確認してください") from exc
        # 取り消されていたら、動画として保存しない
        job.raise_if_cancelled()
        video = save_video_file(
            output, VideoOrientation.VERTICAL, max(round(seconds), 1), title=job.title, kind=VideoKind.LAYOUT
        )
    logger.info("縦型の動画を保存: ジョブID=%s 動画ID=%s 長さ=%.1f秒", job.id, video.id, seconds)
    return video


def _to_schema(job: _LayoutJob) -> LayoutJob:
    return LayoutJob(
        id=job.id,
        status=job.status,
        title=job.title,
        source_asset_id=job.source_asset_id,
        audio_asset_id=job.audio_asset_id,
        created_at=job.created_at,
        elapsed_seconds=job.elapsed_seconds,
        video=job.result,
        error=job.error,
    )
