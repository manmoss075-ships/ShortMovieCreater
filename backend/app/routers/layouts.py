from fastapi import APIRouter, HTTPException

from app.schemas.layout import LayoutJob, LayoutRequest
from app.services.layout_video import get_layout_job, start_layout_job

router = APIRouter(prefix="/api/videos/layouts", tags=["videos"])


@router.post("", status_code=202)
def post_layout(request: LayoutRequest) -> LayoutJob:
    return start_layout_job(request)


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> LayoutJob:
    job = get_layout_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="ジョブが見つかりません")
    return job
