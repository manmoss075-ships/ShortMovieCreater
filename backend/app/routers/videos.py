from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.schemas.video import Video, VideoRequest
from app.services.video import create_video, find_video_file

router = APIRouter(prefix="/api/videos", tags=["videos"])


@router.post("")
def post_video(request: VideoRequest) -> Video:
    return create_video(request)


@router.get("/{video_id}/file")
def get_video_file(video_id: str) -> FileResponse:
    path = find_video_file(video_id)
    if path is None:
        raise HTTPException(status_code=404, detail="動画が見つかりません")
    return FileResponse(path, media_type="video/mp4", filename=f"{video_id}.mp4")
