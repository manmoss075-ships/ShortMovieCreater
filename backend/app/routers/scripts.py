from fastapi import APIRouter

from app.schemas.script import Script, ScriptRequest
from app.services.script import create_script

router = APIRouter(prefix="/api/scripts", tags=["scripts"])


@router.post("")
def post_script(request: ScriptRequest) -> Script:
    return create_script(request)
