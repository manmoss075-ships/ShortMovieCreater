"""動画を作るジョブ。依頼を受けたらIDを発行し、作成は裏のスレッドで進める。

ジョブの記録はメモリーに置く。バックエンドを再起動すると消える（作成中だった動画も失われる）。
"""

import logging
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from app.api_keys import ApiKeyUnavailableError
from app.llm import VideoGenerationError
from app.schemas.video import Video, VideoEditRequest, VideoJob, VideoJobStatus, VideoOrientation, VideoRequest
from app.services.asset import AssetError, check_for_video
from app.services.video import create_video, edit_video

logger = logging.getLogger(__name__)

# 原因が利用者に伝わる文面になっているエラー。これ以外は文面をそのまま見せない
_EXPLAINED_ERRORS = (ApiKeyUnavailableError, VideoGenerationError, AssetError)


@dataclass
class _Job:
    id: str
    title: str
    orientation: VideoOrientation
    # 動画を作る（または直す）処理。裏のスレッドで呼ぶ
    work: Callable[[], Video]
    # 修正のジョブなら、もとにした動画のID
    source_video_id: str | None = None
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    started: float = field(default_factory=time.monotonic)
    finished: float | None = None
    status: VideoJobStatus = VideoJobStatus.RUNNING
    video: Video | None = None
    error: str | None = None


_jobs: dict[str, _Job] = {}
# ジョブは、リクエストを受けるスレッドと作成を進めるスレッドの両方から読み書きする
_lock = threading.Lock()


def start_video_job(request: VideoRequest) -> VideoJob:
    """動画の作成を裏で始め、ジョブをすぐに返す。参考素材を渡せない組み合わせなら AssetError。"""
    # 始める前に分かる問題は、ジョブにせずその場で返す
    check_for_video(request.asset_ids, request.duration_seconds)
    job = _Job(
        id=uuid.uuid4().hex,
        title=request.script.title,
        orientation=request.orientation,
        work=lambda: create_video(request),
    )
    return _start(job)


def start_video_edit_job(video_id: str, request: VideoEditRequest) -> VideoJob | None:
    """作ってある動画の修正を裏で始め、ジョブをすぐに返す。もとの動画が記録に無ければ None。

    直した動画は新しいジョブの結果になる。もとのジョブと動画はそのまま残る。
    """
    with _lock:
        source_job = next((job for job in _jobs.values() if job.video and job.video.id == video_id), None)
    if source_job is None:
        return None
    source = source_job.video
    job = _Job(
        id=uuid.uuid4().hex,
        title=source_job.title,
        orientation=source.orientation,
        work=lambda: edit_video(source, request),
        source_video_id=source.id,
    )
    return _start(job)


def _start(job: _Job) -> VideoJob:
    with _lock:
        _jobs[job.id] = job
    logger.info(
        "動画のジョブを開始: ジョブID=%s タイトル=%r 種類=%s",
        job.id,
        job.title,
        "修正" if job.source_video_id else "作成",
    )
    threading.Thread(target=_run, args=(job,), name=f"video-job-{job.id}", daemon=True).start()
    return _to_schema(job)


def get_video_job(job_id: str) -> VideoJob | None:
    """ジョブを返す。無ければ None。"""
    with _lock:
        job = _jobs.get(job_id)
        return _to_schema(job) if job else None


def list_video_jobs() -> list[VideoJob]:
    """ジョブを新しい順に返す。"""
    with _lock:
        return [_to_schema(job) for job in reversed(_jobs.values())]


def _run(job: _Job) -> None:
    video: Video | None = None
    error: str | None = None
    try:
        video = job.work()
    except _EXPLAINED_ERRORS as exc:
        error = str(exc)
    except Exception:
        # 詳細は create_video / edit_video がログに出している
        error = "動画を作れませんでした。docker compose logs backend で原因を確認してください。"

    with _lock:
        job.video = video
        job.error = error
        job.status = VideoJobStatus.DONE if video else VideoJobStatus.FAILED
        job.finished = time.monotonic()
    logger.info("動画のジョブが終了: ジョブID=%s 状態=%s", job.id, job.status.value)


def _to_schema(job: _Job) -> VideoJob:
    return VideoJob(
        id=job.id,
        status=job.status,
        title=job.title,
        orientation=job.orientation,
        created_at=job.created_at,
        elapsed_seconds=int((job.finished or time.monotonic()) - job.started),
        source_video_id=job.source_video_id,
        video=job.video,
        error=job.error,
    )
