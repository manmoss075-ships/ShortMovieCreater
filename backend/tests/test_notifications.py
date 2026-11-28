"""タスクが終わったときの通知を、AIを呼ばずに確かめる。"""

import threading
import time

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.schemas.job import JobStatus
from app.services import notifications
from app.services.job_runner import Job, JobRunner

client = TestClient(app)


class _Failure(Exception):
    pass


@pytest.fixture(autouse=True)
def empty():
    notifications.clear_notifications()
    yield
    notifications.clear_notifications()


def make_runner() -> JobRunner[Job]:
    return JobRunner("テスト", explained_errors=(_Failure,), failure_message="うまくいきませんでした")


def wait_for_notifications(count: int, seconds: float = 5) -> list[dict]:
    deadline = time.monotonic() + seconds
    while len(body := client.get("/api/notifications").json()) < count:
        assert time.monotonic() < deadline, "待っても通知が来ない"
        time.sleep(0.02)
    return body


def test_タスクが完了すると未読の通知が来る():
    job = Job(title="朝の動画", work=lambda: "ok")
    make_runner().start(job, lambda j: j.id)

    [notification] = wait_for_notifications(1)
    assert notification["job_id"] == job.id
    assert notification["status"] == "done"
    assert notification["title"] == "テストのタスクが完了しました"
    assert notification["message"] == "朝の動画"
    assert notification["read"] is False


def test_タスクが失敗すると理由つきの通知が来る():
    def fail():
        raise _Failure("素材が見つかりません")

    make_runner().start(Job(title="夜の動画", work=fail), lambda j: j.id)

    [notification] = wait_for_notifications(1)
    assert notification["status"] == "failed"
    assert notification["title"] == "テストのタスクが失敗しました"
    assert notification["message"] == "夜の動画: 素材が見つかりません"


def test_取り消したタスクは通知しない():
    release = threading.Event()
    runner = make_runner()
    job = Job(title="取り消す", work=lambda: release.wait(5))
    runner.start(job, lambda j: j.id)
    runner.remove(job.id)
    release.set()
    # 後から終わったタスクの通知が来れば、取り消したタスクの通知の後ろに並ぶ
    runner.start(Job(title="次", work=lambda: "ok"), lambda j: j.id)

    time.sleep(0.2)
    assert [n["message"] for n in client.get("/api/notifications").json()] == ["次"]


def test_既読にする_すべて消す():
    runner = make_runner()
    runner.start(Job(title="1本目", work=lambda: "ok"), lambda j: j.id)
    wait_for_notifications(1)
    runner.start(Job(title="2本目", work=lambda: "ok"), lambda j: j.id)

    body = wait_for_notifications(2)
    assert [n["message"] for n in body] == ["2本目", "1本目"]

    read = client.post("/api/notifications/read").json()
    assert [n["read"] for n in read] == [True, True]

    assert client.delete("/api/notifications").status_code == 204
    assert client.get("/api/notifications").json() == []


def test_古い通知は上限の件数を超えると捨てる(monkeypatch):
    monkeypatch.setattr(notifications, "MAX_NOTIFICATIONS", 2)
    for title in ("a", "b", "c"):
        notifications.notify_job_finished(label="テスト", job_id=title, job_title=title, status=JobStatus.DONE, error=None)

    assert [n["message"] for n in client.get("/api/notifications").json()] == ["c", "b"]
