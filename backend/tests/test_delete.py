"""タスクと素材の削除、実行中のタスクの取り消しを、AIを呼ばずに確かめる。"""

import threading
import time

import pytest
from fastapi.testclient import TestClient

from app import media
from app.agents import video_maker
from app.config import Settings
from app.main import app
from app.services import asset as asset_service
from app.services import layout_styles, layout_video, video_job, youtube_import
from app.services import video as video_service
from tests.test_layout import make_video, upload

client = TestClient(app)

SCRIPT = {"title": "朝", "scenes": [{"narration": "a", "visual": "b", "seconds": 5}]}


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """素材・動画・ごみ箱を一時フォルダーにし、ジョブの記録を空にする。"""
    settings = Settings(
        _env_file=None,
        asset_dir=tmp_path / "assets",
        video_dir=tmp_path / "videos",
        trash_dir=tmp_path / "trash",
        layout_file=tmp_path / "layout.toml",
        layout_styles_file=tmp_path / "layout_styles.json",
    )
    for module in (asset_service, video_service, layout_video, layout_styles):
        monkeypatch.setattr(module, "get_settings", lambda: settings)
    runners = (video_job.runner, youtube_import.runner, layout_video.runner)
    for runner in runners:
        runner.clear()
    yield settings
    for runner in runners:
        runner.clear()


def wait_until(condition, seconds=10):
    deadline = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < deadline, "待っても条件が満たされない"
        time.sleep(0.02)


def job_ids() -> list[str]:
    return [job["id"] for job in client.get("/api/jobs").json()]


# --- タスクの削除 ---


def test_終わったタスクを削除してもできた動画は残る(monkeypatch, storage):
    monkeypatch.setattr(video_maker, "generate_video", lambda prompt, **kwargs: b"mp4")
    job = client.post("/api/videos", json={"script": SCRIPT}).json()
    wait_until(lambda: client.get(f"/api/videos/jobs/{job['id']}").json()["status"] == "done")
    video = client.get(f"/api/videos/jobs/{job['id']}").json()["video"]

    response = client.delete(f"/api/jobs/{job['id']}")

    assert response.status_code == 204
    assert job_ids() == []
    assert client.get(f"/api/videos/jobs/{job['id']}").status_code == 404
    assert (storage.video_dir / f"{video['id']}.mp4").read_bytes() == b"mp4"


def test_無いタスクの削除は404():
    response = client.delete("/api/jobs/nothing")

    assert response.status_code == 404
    assert "タスクが見つかりません" in response.json()["detail"]


def test_実行中のタスクを削除すると止められない処理の結果は捨てる(monkeypatch, caplog):
    caplog.set_level("INFO", logger="app")
    started, release = threading.Event(), threading.Event()

    def generate_video(prompt, **kwargs):
        started.set()
        release.wait(5)
        return b"mp4"

    monkeypatch.setattr(video_maker, "generate_video", generate_video)
    job = client.post("/api/videos", json={"script": SCRIPT}).json()
    started.wait(5)

    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204
    assert job_ids() == []
    release.set()

    wait_until(lambda: "結果を捨てました" in caplog.text)
    assert f"動画のジョブを取り消して削除: ジョブID={job['id']}" in caplog.text
    # 終わっても一覧に戻ってこない
    assert job_ids() == []


def test_実行中の組み立てを削除するとffmpegを止めて動画を保存しない(tmp_path, monkeypatch, storage, caplog):
    caplog.set_level("INFO", logger="app")
    asset_id = upload(make_video(tmp_path, "640x360"))
    started = threading.Event()

    def compose_layers(*args, cancel, **kwargs):
        # 本物の ffmpeg の代わりに、取り消されるまで待つ
        started.set()
        assert cancel.wait(5), "取り消しの合図が届かない"
        raise media.MediaError("ffmpeg を取り消しました")

    monkeypatch.setattr(media, "compose_layers", compose_layers)
    job = client.post("/api/videos/layouts", json={"asset_id": asset_id, "title": "t"}).json()
    started.wait(5)

    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204

    wait_until(lambda: "取り消した縦型レイアウトのジョブが止まりました" in caplog.text)
    assert job_ids() == []
    assert list(storage.video_dir.glob("*.mp4")) == []


def test_ffmpegは取り消しの合図で途中で止まる():
    cancel = threading.Event()
    threading.Timer(0.2, cancel.set).start()
    started = time.monotonic()

    with pytest.raises(media.MediaError, match="取り消しました"):
        media._run(["sleep", "30"], cancel=cancel)

    assert time.monotonic() - started < 5


# --- 素材の削除 ---


def test_素材を削除すると一覧から消えファイルはごみ箱に移る(tmp_path, storage):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.delete(f"/api/assets/{asset_id}")

    assert response.status_code == 204
    assert client.get("/api/assets").json() == []
    assert client.get(f"/api/assets/{asset_id}/file").status_code == 404
    assert not (storage.asset_dir / f"{asset_id}.mp4").exists()
    assert (storage.trash_dir / "assets" / f"{asset_id}.mp4").is_file()


def test_ごみ箱から戻せばまた一覧に出る(tmp_path, storage):
    asset_id = upload(make_video(tmp_path, "640x360"))
    client.delete(f"/api/assets/{asset_id}")

    (storage.trash_dir / "assets" / f"{asset_id}.mp4").rename(storage.asset_dir / f"{asset_id}.mp4")

    assert [asset["id"] for asset in client.get("/api/assets").json()] == [asset_id]


def test_もとの動画の情報も一緒にごみ箱に移る(tmp_path, storage):
    source = tmp_path / "source.mp4"
    source.write_bytes(make_video(tmp_path, "640x360"))
    asset = asset_service.save_video_file(source, title="曲名", artist="歌手")
    assert (client.get("/api/assets").json()[0]["title"], asset.artist) == ("曲名", "歌手")

    client.delete(f"/api/assets/{asset.id}")

    assert not (storage.asset_dir / f"{asset.id}.json").exists()
    assert (storage.trash_dir / "assets" / f"{asset.id}.json").is_file()


def test_無い素材の削除は404():
    assert client.delete(f"/api/assets/{'0' * 32}").status_code == 404
    assert client.delete("/api/assets/not-an-id").status_code == 404
