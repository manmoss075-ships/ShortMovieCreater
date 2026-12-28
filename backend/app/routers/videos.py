from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.schemas.video import Video, VideoEditRequest, VideoJob, VideoRequest
from app.services.video import find_video_file, list_videos
from app.services.video_job import get_video_job, list_video_jobs, start_video_edit_job, start_video_job

router = APIRouter(prefix="/api/videos", tags=["videos"])


@router.get("")
def get_videos() -> list[Video]:
    return list_videos()


@router.post("", status_code=202)
def post_video(request: VideoRequest) -> VideoJob:
    return start_video_job(request)


@router.get("/jobs")
def get_jobs() -> list[VideoJob]:
    return list_video_jobs()


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> VideoJob:
    job = get_video_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="ジョブが見つかりません")
    return job


@router.post("/{video_id}/edits", status_code=202)
def post_video_edit(video_id: str, request: VideoEditRequest) -> VideoJob:
    job = start_video_edit_job(video_id, request)
    if job is None:
        raise HTTPException(
            status_code=404,
            detail="もとの動画のタスクが見つかりません（バックエンドを再起動すると、タスクの記録は消えます）",
        )
    return job


@router.get("/{video_id}/file")
def get_video_file(video_id: str) -> FileResponse:
    path = find_video_file(video_id)
    if path is None:
        raise HTTPException(status_code=404, detail="動画が見つかりません")
    return FileResponse(path, media_type="video/mp4", filename=f"{video_id}.mp4")
