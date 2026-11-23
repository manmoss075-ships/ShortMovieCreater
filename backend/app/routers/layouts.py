from fastapi import APIRouter, HTTPException

from app.layout import TextStyles
from app.schemas.layout import LayoutJob, LayoutRequest
from app.services.layout_video import get_layout_job, get_layout_styles, start_layout_job

router = APIRouter(prefix="/api/videos/layouts", tags=["videos"])


@router.get("/styles")
def get_styles() -> TextStyles:
    return get_layout_styles()


@router.post("", status_code=202)
def post_layout(request: LayoutRequest) -> LayoutJob:
    return start_layout_job(request)


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> LayoutJob:
    job = get_layout_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="ジョブが見つかりません")
    return job
