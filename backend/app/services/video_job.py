"""動画を作るジョブ。依頼を受けたらIDを発行し、作成は裏のスレッドで進める。

ジョブの記録はメモリーに置く。バックエンドを再起動すると消える（作成中だった動画も失われる）。
"""

from dataclasses import dataclass

from app.api_keys import ApiKeyUnavailableError
from app.llm import VideoGenerationError
from app.schemas.video import Video, VideoEditRequest, VideoJob, VideoOrientation, VideoRequest
from app.services.app_settings import get_app_settings
from app.schemas.audio import OverlayAudio
from app.services.asset import AssetError, check_for_video, overlay_audio
from app.services.job_runner import Job, JobRunner
from app.services.video import create_video, edit_video


@dataclass(kw_only=True)
class _VideoJob(Job[Video]):
    orientation: VideoOrientation
    # 修正のジョブなら、もとにした動画のID
    source_video_id: str | None = None
    # 重ねるナレーションの音声の素材のID
    narration_asset_id: str | None = None


runner: JobRunner[_VideoJob] = JobRunner(
    "動画",
    # 原因が利用者に伝わる文面になっているエラー。これ以外は文面をそのまま見せない
    explained_errors=(ApiKeyUnavailableError, VideoGenerationError, AssetError),
    failure_message="動画を作れませんでした。docker compose logs backend で原因を確認してください。",
)


def start_video_job(request: VideoRequest) -> VideoJob:
    """動画の作成を裏で始め、ジョブをすぐに返す。参考素材を渡せない組み合わせなら AssetError。"""
    # 始める前に分かる問題は、ジョブにせずその場で返す
    check_for_video(request.asset_ids, request.duration_seconds)
    if request.narration_asset_id is not None:
        # 重ねる音声が無い・音声でない・読めないなら、AIに頼む前に断る
        overlay_audio(OverlayAudio(asset_id=request.narration_asset_id))
    if request.language is None:
        # 台本は設定の言語で書かれているので、読み上げも同じ言語にする
        request = request.model_copy(update={"language": get_app_settings().script_language})
    job = _VideoJob(
        title=request.script.title,
        orientation=request.orientation,
        narration_asset_id=request.narration_asset_id,
        work=lambda: create_video(request),
    )
    return runner.start(job, _to_schema, 種類="作成", タイトル=job.title)


def start_video_edit_job(video_id: str, request: VideoEditRequest) -> VideoJob | None:
    """作ってある動画の修正を裏で始め、ジョブをすぐに返す。もとの動画が記録に無ければ None。

    直した動画は新しいジョブの結果になる。もとのジョブと動画はそのまま残る。
    """
    source_job = runner.find(lambda job: job.result is not None and job.result.id == video_id)
    if source_job is None or source_job.result is None:
        return None
    source = source_job.result
    job = _VideoJob(
        title=source_job.title,
        orientation=source.orientation,
        work=lambda: edit_video(source, request),
        source_video_id=source.id,
    )
    return runner.start(job, _to_schema, 種類="修正", タイトル=job.title, もとの動画ID=source.id)


def get_video_job(job_id: str) -> VideoJob | None:
    """ジョブを返す。無ければ None。"""
    return runner.get(job_id, _to_schema)


def list_video_jobs() -> list[VideoJob]:
    """ジョブを新しい順に返す。"""
    return runner.list_all(_to_schema)


def _to_schema(job: _VideoJob) -> VideoJob:
    return VideoJob(
        id=job.id,
        status=job.status,
        title=job.title,
        orientation=job.orientation,
        created_at=job.created_at,
        elapsed_seconds=job.elapsed_seconds,
        source_video_id=job.source_video_id,
        narration_asset_id=job.narration_asset_id,
        video=job.result,
        error=job.error,
    )
