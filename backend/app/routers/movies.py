from fastapi import APIRouter, HTTPException

from app.schemas.movie import MovieJob, MovieRequest
from app.services.movie import get_movie_job, start_movie_job

router = APIRouter(prefix="/api/movies", tags=["videos"])


@router.post("", status_code=202)
def post_movie(request: MovieRequest) -> MovieJob:
    return start_movie_job(request)


@router.get("/jobs/{job_id}")
def get_job(job_id: str) -> MovieJob:
    job = get_movie_job(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="ジョブが見つかりません")
    return job
