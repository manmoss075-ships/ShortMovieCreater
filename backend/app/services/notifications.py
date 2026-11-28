"""画面のベルに出す通知。タスクが終わったときに job_runner が足す。

通知の記録はタスクと同じくメモリーに置く。バックエンドを再起動すると消える。
"""

import threading
import uuid
from datetime import UTC, datetime

from app.schemas.job import JobStatus
from app.schemas.notification import Notification

# 古いものから捨てて、この件数までを残す
MAX_NOTIFICATIONS = 100

_notifications: list[Notification] = []
# タスクを進めるスレッドとリクエストを受けるスレッドの両方から読み書きする
_lock = threading.Lock()


def notify_job_finished(*, label: str, job_id: str, job_title: str, status: JobStatus, error: str | None) -> None:
    """タスクが終わったことを通知に足す。label はタスクの種類の名前（「動画」「縦型レイアウト」など）。"""
    if status is JobStatus.FAILED:
        title, message = f"{label}のタスクが失敗しました", f"{job_title}: {error}" if error else job_title
    else:
        title, message = f"{label}のタスクが完了しました", job_title
    notification = Notification(
        id=uuid.uuid4().hex,
        job_id=job_id,
        status=status,
        title=title,
        message=message,
        created_at=datetime.now(UTC),
    )
    with _lock:
        _notifications.append(notification)
        del _notifications[:-MAX_NOTIFICATIONS]


def list_notifications() -> list[Notification]:
    """通知を新しい順に返す。"""
    with _lock:
        return [n.model_copy() for n in reversed(_notifications)]


def mark_all_read() -> list[Notification]:
    """すべての通知を見たことにして、新しい順に返す。"""
    with _lock:
        for notification in _notifications:
            notification.read = True
    return list_notifications()


def clear_notifications() -> None:
    """通知をすべて消す。"""
    with _lock:
        _notifications.clear()
