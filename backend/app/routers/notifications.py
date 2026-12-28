from fastapi import APIRouter, Response

from app.schemas.notification import Notification
from app.services.notifications import clear_notifications, list_notifications, mark_all_read

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("")
def get_notifications() -> list[Notification]:
    return list_notifications()


@router.post("/read")
def read_notifications() -> list[Notification]:
    return mark_all_read()


@router.delete("", status_code=204)
def delete_notifications() -> Response:
    clear_notifications()
    return Response(status_code=204)
