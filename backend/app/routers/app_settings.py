from fastapi import APIRouter

from app.schemas.app_settings import AppSettings
from app.services.app_settings import get_app_settings, save_app_settings

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("")
def read_settings() -> AppSettings:
    return get_app_settings()


@router.put("")
def update_settings(settings: AppSettings) -> AppSettings:
    return save_app_settings(settings)
