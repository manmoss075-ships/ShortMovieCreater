from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import FileResponse

from app.schemas.video import Video, VideoEditRequest, VideoJob, VideoRequest, VideoUpdate
from app.services.video import delete_video, find_video_file, list_videos, rename_video, restore_video
from app.services.video_job import (
    VideoEditError,
    get_video_job,
    list_video_jobs,
    start_video_edit_job,
    start_video_job,
)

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
    try:
        job = start_video_edit_job(video_id, request)
    except VideoEditError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if job is None:
        raise HTTPException(status_code=404, detail="もとの動画が見つかりません。削除されたか、移動されています。")
    return job


@router.get("/{video_id}/file")
def get_video_file(video_id: str) -> FileResponse:
    path = find_video_file(video_id)
    if path is None:
        raise HTTPException(status_code=404, detail="動画が見つかりません")
    return FileResponse(path, media_type="video/mp4", filename=f"{video_id}.mp4")


@router.patch("/{video_id}")
def patch_video(video_id: str, update: VideoUpdate) -> Video:
    video = rename_video(video_id, update.title)
    if video is None:
        raise HTTPException(status_code=404, detail="動画が見つかりません")
    return video


@router.delete("/{video_id}", status_code=204)
def remove_video(video_id: str) -> Response:
    if not delete_video(video_id):
        raise HTTPException(status_code=404, detail="動画が見つかりません")
    return Response(status_code=204)


@router.post("/{video_id}/restore")
def post_video_restore(video_id: str) -> Video:
    restored = restore_video(video_id)
    if restored is None:
        raise HTTPException(status_code=404, detail="動画がごみ箱に見つからないので、元に戻せません")
    return restored
