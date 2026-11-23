"""画面のタスク一覧に出す、すべての種類のジョブ。"""

from typing import Annotated

from pydantic import Field

from app.schemas.video import VideoJob
from app.schemas.youtube import YoutubeImportJob
from app.services.video_job import list_video_jobs
from app.services.youtube_import import list_youtube_import_jobs

# どの種類のジョブかは kind で見分ける
AnyJob = Annotated[VideoJob | YoutubeImportJob, Field(discriminator="kind")]


def list_jobs() -> list[AnyJob]:
    """動画の作成・修正と、YouTubeからの取り込みのジョブを、まとめて新しい順に返す。"""
    jobs: list[AnyJob] = [*list_video_jobs(), *list_youtube_import_jobs()]
    return sorted(jobs, key=lambda job: job.created_at, reverse=True)
