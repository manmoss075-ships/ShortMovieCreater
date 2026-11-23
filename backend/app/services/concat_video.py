"""作ってある動画（AIで作った動画、修正した動画、縦型にした動画、つなげた動画）を、1本につなげる。AIは使わない。

つなげるのは動画の長さによって数十秒〜数分かかるので、ジョブにして裏のスレッドで進める。
もとの動画は消さずに残し、つなげた動画は新しい動画として backend/data/videos/ に置く。
"""

import logging
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app import media
from app.progress import log_progress
from app.schemas.concat import ConcatJob, ConcatRequest
from app.schemas.video import Video, VideoOrientation
from app.services.job_runner import Job, JobRunner
from app.services.video import find_video_file, save_video_file

logger = logging.getLogger(__name__)


class ConcatError(Exception):
    """つなげられない（動画が見つからない、読めない、つなげるのに失敗した）。文面は利用者に見せてよい。"""


@dataclass(kw_only=True)
class _ConcatJob(Job[Video]):
    source_video_ids: list[str]


runner: JobRunner[_ConcatJob] = JobRunner(
    "動画のつなぎ合わせ",
    explained_errors=(ConcatError,),
    failure_message="動画をつなげられませんでした。docker compose logs backend で原因を確認してください。",
)


def start_concat_job(request: ConcatRequest) -> ConcatJob:
    """つなげる処理を裏で始め、ジョブをすぐに返す。

    始める前に分かる問題（動画が見つからない、読めない）は、ジョブにせずその場で ConcatError にする。
    """
    sources = []
    for number, video_id in enumerate(request.video_ids, start=1):
        path = find_video_file(video_id)
        if path is None:
            raise ConcatError(f"{number}本目の動画が見つかりません（backend/data/videos/ から消えています）")
        sources.append(path)
    try:
        width, height = media.video_size(sources[0])
    except media.MediaError as exc:
        raise ConcatError("1本目の動画を読み込めませんでした") from exc
    # 大きさは1本目の向きに合わせる（縦なら 1080×1920、横なら 1920×1080）。ほかの動画は縦横比を保って収め、余りは黒
    orientation = VideoOrientation.VERTICAL if height > width else VideoOrientation.HORIZONTAL

    title = request.title.strip() or f"つなげた動画（{len(sources)}本）"
    job = _ConcatJob(
        title=title,
        source_video_ids=list(request.video_ids),
        work=lambda: _concat(job, sources, orientation),
    )
    return runner.start(job, _to_schema, タイトル=title, 本数=len(sources), 向き=orientation.value)


def get_concat_job(job_id: str) -> ConcatJob | None:
    """ジョブを返す。無ければ None。"""
    return runner.get(job_id, _to_schema)


def list_concat_jobs() -> list[ConcatJob]:
    """ジョブを新しい順に返す。"""
    return runner.list_all(_to_schema)


def _concat(job: _ConcatJob, sources: list[Path], orientation: VideoOrientation) -> Video:
    with tempfile.TemporaryDirectory() as work_dir:
        output = Path(work_dir) / "concat.mp4"
        try:
            with log_progress(logger, f"動画をつなげ中: ジョブID={job.id} 本数={len(sources)}"):
                media.concat_videos(
                    sources, output, canvas=(orientation.width, orientation.height), cancel=job.cancelled
                )
            seconds = media.video_seconds(output)
        except media.MediaError as exc:
            # 取り消したときも MediaError になるが、その場合は土台が記録を残さずに終える
            logger.warning("つなげるのに失敗: ジョブID=%s 理由=%s", job.id, exc)
            raise ConcatError("動画をつなげられませんでした。もとの動画が壊れていないか確認してください") from exc
        # 取り消されていたら、動画として保存しない
        job.raise_if_cancelled()
        video = save_video_file(output, orientation, max(round(seconds), 1))
    logger.info("つなげた動画を保存: ジョブID=%s 動画ID=%s 長さ=%.1f秒", job.id, video.id, seconds)
    return video


def _to_schema(job: _ConcatJob) -> ConcatJob:
    return ConcatJob(
        id=job.id,
        status=job.status,
        title=job.title,
        source_video_ids=job.source_video_ids,
        created_at=job.created_at,
        elapsed_seconds=job.elapsed_seconds,
        video=job.result,
        error=job.error,
    )
