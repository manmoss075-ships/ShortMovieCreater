"""切り抜いた動画を、縦型（9:16）のレイアウトに組み立てる。AIは使わない。

上部（タイトル・アーティスト名）と下部（歌詞・字幕など）のレイヤーを絵として描き（app/layout.py）、
中央の動画と ffmpeg で重ねる（app/media.py）。組み立ては動画の長さによって数十秒〜数分かかるので、
ジョブにして裏のスレッドで進める。
"""

import logging
import tempfile
from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from app import layout, media
from app.config import get_settings
from app.layout import LayoutError, TextStyles
from app.progress import log_progress
from app.schemas.asset import AssetKind
from app.schemas.layout import LayoutJob, LayoutRequest
from app.schemas.video import Video, VideoOrientation
from app.services.asset import AssetError, find_asset_file, get_asset
from app.services.job_runner import Job, JobRunner
from app.services.video import save_video_file

logger = logging.getLogger(__name__)


@dataclass(kw_only=True)
class _LayoutJob(Job[Video]):
    source_asset_id: str


runner: JobRunner[_LayoutJob] = JobRunner(
    "縦型レイアウト",
    explained_errors=(LayoutError, AssetError),
    failure_message="縦型の動画を作れませんでした。docker compose logs backend で原因を確認してください。",
)


def start_layout_job(request: LayoutRequest) -> LayoutJob:
    """組み立てを裏で始め、ジョブをすぐに返す。

    始める前に分かる問題（素材が無い、設定の誤り、文字が収まらない）は、ジョブにせず
    AssetError か LayoutError でその場で返す。そのために、文字のレイヤーはここで描いておく。
    """
    asset = get_asset(request.asset_id)
    source = find_asset_file(request.asset_id)
    if asset is None or source is None:
        raise AssetError("中央に置く動画の素材が見つかりません")
    if asset.kind is not AssetKind.VIDEO:
        raise AssetError("中央に置けるのは動画の素材だけです")

    settings = layout.with_styles(layout.load_settings(get_settings().layout_file), request.styles)
    top = layout.render_top(settings.top, request.title.strip(), request.artist.strip())
    bottom = layout.render_bottom(settings, request.bottom_text)

    job = _LayoutJob(
        title=request.title.strip(),
        source_asset_id=request.asset_id,
        work=lambda: _compose(job, source, settings, top, bottom),
    )
    return runner.start(
        job,
        _to_schema,
        素材ID=request.asset_id,
        タイトル=job.title,
        文字の見た目="細かく設定" if request.styles else "layout.toml",
    )


def get_layout_styles() -> TextStyles:
    """今の設定（backend/layout.toml）の文字の見た目。画面の「字幕を細かく設定」の初期値に使う。"""
    return layout.current_styles(layout.load_settings(get_settings().layout_file))


def get_layout_job(job_id: str) -> LayoutJob | None:
    """ジョブを返す。無ければ None。"""
    return runner.get(job_id, _to_schema)


def list_layout_jobs() -> list[LayoutJob]:
    """ジョブを新しい順に返す。"""
    return runner.list_all(_to_schema)


def _compose(
    job: _LayoutJob, source: Path, settings: layout.LayoutSettings, top: Image.Image, bottom: Image.Image
) -> Video:
    # レイヤーの絵と、組み立てた動画（保存先へ移す前）は、一時フォルダーに置く
    with tempfile.TemporaryDirectory() as work_dir:
        work = Path(work_dir)
        top_path, bottom_path = work / "top.png", work / "bottom.png"
        top.save(top_path)
        bottom.save(bottom_path)
        output = work / "layout.mp4"
        try:
            with log_progress(logger, f"縦型の動画を組み立て中: ジョブID={job.id}"):
                media.compose_layers(
                    source,
                    output,
                    canvas=(layout.CANVAS_WIDTH, layout.CANVAS_HEIGHT),
                    video_box=(layout.CANVAS_WIDTH, layout.VIDEO_HEIGHT, settings.video_y),
                    video_background=settings.center.background,
                    cancel=job.cancelled,
                    # 高さが0のレイヤーは重ねない
                    overlays=[
                        (path, y)
                        for path, y, height in [
                            (top_path, 0, settings.top.height),
                            (bottom_path, settings.bottom_y, settings.bottom_height),
                        ]
                        if height > 0
                    ],
                )
            seconds = media.video_seconds(output)
        except media.MediaError as exc:
            logger.warning("組み立てに失敗: ジョブID=%s 理由=%s", job.id, exc)
            raise LayoutError("動画を組み立てられませんでした。もとの動画が壊れていないか確認してください") from exc
        # 取り消されていたら、動画として保存しない
        job.raise_if_cancelled()
        video = save_video_file(output, VideoOrientation.VERTICAL, max(round(seconds), 1))
    logger.info("縦型の動画を保存: ジョブID=%s 動画ID=%s 長さ=%.1f秒", job.id, video.id, seconds)
    return video


def _to_schema(job: _LayoutJob) -> LayoutJob:
    return LayoutJob(
        id=job.id,
        status=job.status,
        title=job.title,
        source_asset_id=job.source_asset_id,
        created_at=job.created_at,
        elapsed_seconds=job.elapsed_seconds,
        video=job.result,
        error=job.error,
    )
