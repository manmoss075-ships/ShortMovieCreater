"""画面のタスク一覧に出す、すべての種類のジョブ。"""

from typing import Annotated

from pydantic import Field

from app.schemas.layout import LayoutJob
from app.schemas.movie import MovieJob
from app.schemas.narration import NarrationJob
from app.schemas.video import VideoJob
from app.schemas.youtube import YoutubeImportJob
from app.services import layout_video, movie, narration, video_job, youtube_import
from app.services.layout_video import list_layout_jobs
from app.services.movie import list_movie_jobs
from app.services.narration import list_narration_jobs
from app.services.video_job import list_video_jobs
from app.services.youtube_import import list_youtube_import_jobs

# どの種類のジョブかは kind で見分ける
AnyJob = Annotated[VideoJob | YoutubeImportJob | LayoutJob | MovieJob | NarrationJob, Field(discriminator="kind")]


def list_jobs() -> list[AnyJob]:
    """動画の作成・修正、YouTubeからの取り込み、縦型レイアウト、Movie、ナレーションのジョブを、まとめて新しい順に返す。"""
    jobs: list[AnyJob] = [
        *list_video_jobs(),
        *list_youtube_import_jobs(),
        *list_layout_jobs(),
        *list_movie_jobs(),
        *list_narration_jobs(),
    ]
    return sorted(jobs, key=lambda job: job.created_at, reverse=True)


def delete_job(job_id: str) -> bool:
    """ジョブを一覧から消す。実行中なら取り消す。無ければ False。できたファイルは消さない。"""
    return any(module.runner.remove(job_id) for module in (video_job, youtube_import, layout_video, movie, narration))
