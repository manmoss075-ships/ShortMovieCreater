from typing import Annotated

from fastapi import APIRouter, Path

from app.schemas.ai import AiInfo, AiPurpose, AiResult
from app.schemas.job import REQUEST_ID_PATTERN
from app.services.ai import get_ai_info, get_ai_result

router = APIRouter(prefix="/api/ai", tags=["ai"])


@router.get("/info/{purpose}")
def read_ai_info(purpose: AiPurpose) -> AiInfo:
    return get_ai_info(purpose)


@router.get("/requests/{request_id}")
def read_ai_result(request_id: Annotated[str, Path(pattern=REQUEST_ID_PATTERN)]) -> AiResult:
    return get_ai_result(request_id)
