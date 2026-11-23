from fastapi import APIRouter

from app.services.jobs import AnyJob, list_jobs

router = APIRouter(prefix="/api/jobs", tags=["jobs"])


@router.get("")
def get_jobs() -> list[AnyJob]:
    return list_jobs()
