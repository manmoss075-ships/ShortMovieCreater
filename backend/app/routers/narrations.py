from fastapi import APIRouter

from app.schemas.narration import NarrationJob, NarrationRequest, NarrationScript, NarrationScriptRequest
from app.services.narration import create_narration_script, start_narration_job

router = APIRouter(prefix="/api/narrations", tags=["narrations"])


@router.post("/scripts")
def post_narration_script(request: NarrationScriptRequest) -> NarrationScript:
    return create_narration_script(request)


@router.post("", status_code=202)
def post_narration(request: NarrationRequest) -> NarrationJob:
    return start_narration_job(request)
