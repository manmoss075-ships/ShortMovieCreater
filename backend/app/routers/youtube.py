from fastapi import APIRouter, HTTPException

from app.schemas.youtube import YoutubeImportJob, YoutubeImportRequest, YoutubeInfo
from app.services.youtube_import import get_youtube_import_job, get_youtube_info, start_youtube_import

router = APIRouter(prefix="/api/assets/youtube", tags=["assets"])


@router.get("/info")
def get_info(url: str) -> YoutubeInfo:
    return get_youtube_info(url)


@router.post("", status_code=202)
def post_import(request: YoutubeImportRequest) -> YoutubeImportJob:
    return start_youtube_import(request)


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> YoutubeImportJob:
    job = get_youtube_import_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="ジョブが見つかりません")
    return job
