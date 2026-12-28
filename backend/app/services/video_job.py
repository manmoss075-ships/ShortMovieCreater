"""動画を作るジョブ。依頼を受けたらIDを発行し、作成は裏のスレッドで進める。

ジョブの記録はメモリーに置く。バックエンドを再起動すると消える（作成中だった動画も失われる）。
"""

from dataclasses import dataclass

from app.api_keys import ApiKeyUnavailableError
from app.llm import VideoGenerationError
from app.schemas.video import Video, VideoEditRequest, VideoJob, VideoKind, VideoOrientation, VideoRequest
from app.services.app_settings import get_app_settings
from app.schemas.audio import OverlayAudio
from app.services.asset import AssetError, check_for_video, overlay_audio
from app.services.job_runner import Job, JobRunner
from app.services.video import create_video, edit_video, get_video

# AIで直せない動画の種類。AIを通さずに作った動画は、もともと修正の対象にしていない
_NOT_EDITABLE = (VideoKind.LAYOUT, VideoKind.MOVIE)


class VideoEditError(Exception):
    """AIで直せない動画の修正を頼まれた。文面は利用者にそのまま見せる。"""


@dataclass(kw_only=True)
class _VideoJob(Job[Video]):
    orientation: VideoOrientation
    # 修正のジョブなら、もとにした動画のID
    source_video_id: str | None = None
    # 重ねるナレーションの音声の素材のID
    narration_asset_id: str | None = None
    # 画面が付けた依頼の番号
    request_id: str | None = None


runner: JobRunner[_VideoJob] = JobRunner(
    "動画",
    # 原因が利用者に伝わる文面になっているエラー。これ以外は文面をそのまま見せない
    explained_errors=(ApiKeyUnavailableError, VideoGenerationError, AssetError),
    failure_message="動画を作れませんでした。もう一度試しても直らなければ、「設定」の「困ったとき」を見てください。",
)


def start_video_job(request: VideoRequest) -> VideoJob:
    """動画の作成を裏で始め、ジョブをすぐに返す。参考素材を渡せない組み合わせなら AssetError。"""
    if request.request_id is not None and (sent := _find(request.request_id)) is not None:
        # 同じ依頼が2回届いても、料金のかかる作成は1回だけにする
        return _to_schema(sent)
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
        request_id=request.request_id,
        work=lambda: create_video(request),
    )
    return runner.start(job, _to_schema, 種類="作成", タイトル=job.title)


def start_video_edit_job(video_id: str, request: VideoEditRequest) -> VideoJob | None:
    """作ってある動画の修正を裏で始め、ジョブをすぐに返す。もとの動画が無ければ None。

    もとの動画は、ジョブの記録ではなく保存してある動画から探す（再起動して記録が消えても直せるように）。
    直した動画は新しいジョブの結果になる。もとのジョブと動画はそのまま残る。
    AIで作った動画でなければ VideoEditError。種類の分からない動画は、AIで作ったものかもしれないので受け付ける。
    """
    source = get_video(video_id)
    if source is None:
        return None
    if source.kind in _NOT_EDITABLE:
        raise VideoEditError("AIで直せるのは、AIで作った動画だけです")
    job = _VideoJob(
        # 名前の無い動画でも、タスクの一覧で空にならないようにする
        title=source.title or "名前の無い動画",
        orientation=source.orientation,
        work=lambda: edit_video(source, request),
        source_video_id=source.id,
    )
    return runner.start(job, _to_schema, 種類="修正", タイトル=job.title, もとの動画ID=source.id)


def get_video_job(job_id: str) -> VideoJob | None:
    """ジョブを返す。無ければ None。"""
    return runner.get(job_id, _to_schema)


def _find(request_id: str) -> _VideoJob | None:
    return runner.find(lambda job: job.request_id == request_id)


def find_requested_job(request_id: str) -> VideoJob | None:
    """画面が付けた番号（request_id）の依頼のジョブを返す。無ければ None。"""
    job = _find(request_id)
    return None if job is None else runner.get(job.id, _to_schema)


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
