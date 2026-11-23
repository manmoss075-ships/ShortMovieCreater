from fastapi import APIRouter, HTTPException, Response

from app.layout import TextStyles
from app.schemas.layout import LayoutJob, LayoutPreviewRequest, LayoutRequest, LayoutStylesInfo
from app.services.layout_styles import clear_saved_styles, get_styles_info, save_styles
from app.services.layout_video import get_layout_job, preview_layout, start_layout_job

router = APIRouter(prefix="/api/videos/layouts", tags=["videos"])


@router.get("/styles")
def get_styles() -> LayoutStylesInfo:
    return get_styles_info()


@router.put("/styles")
def put_styles(styles: TextStyles) -> LayoutStylesInfo:
    return save_styles(styles)


@router.delete("/styles")
def delete_styles() -> LayoutStylesInfo:
    return clear_saved_styles()


@router.post("/preview", response_class=Response, responses={200: {"content": {"image/jpeg": {}}}})
def post_preview(request: LayoutPreviewRequest) -> Response:
    return Response(content=preview_layout(request), media_type="image/jpeg")


@router.post("", status_code=202)
def post_layout(request: LayoutRequest) -> LayoutJob:
    return start_layout_job(request)


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> LayoutJob:
    job = get_layout_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="ジョブが見つかりません")
    return job
