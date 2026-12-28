from fastapi import APIRouter, HTTPException, Response

from app.services.jobs import AnyJob, delete_job, list_jobs

router = APIRouter(prefix="/api/jobs", tags=["jobs"])


@router.get("")
def get_jobs() -> list[AnyJob]:
    return list_jobs()


@router.delete("/{job_id}", status_code=204)
def remove_job(job_id: str) -> Response:
    if not delete_job(job_id):
        raise HTTPException(status_code=404, detail="タスクが見つかりません（バックエンドを再起動すると、タスクの記録は消えます）")
    return Response(status_code=204)
