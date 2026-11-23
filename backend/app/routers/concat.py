from fastapi import APIRouter, HTTPException

from app.schemas.concat import ConcatJob, ConcatRequest
from app.services.concat_video import get_concat_job, start_concat_job

router = APIRouter(prefix="/api/videos/concat", tags=["videos"])


@router.post("", status_code=202)
def post_concat(request: ConcatRequest) -> ConcatJob:
    return start_concat_job(request)


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> ConcatJob:
    job = get_concat_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="ジョブが見つかりません")
    return job
