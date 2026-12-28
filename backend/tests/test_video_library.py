"""作った動画の一覧と、名前の変更・削除・再起動したあとの修正を、AIを呼ばずに確かめる。ffmpeg は本物を使う。"""

import os
import subprocess
import threading
import time
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import media
from app.agents import video_editor, video_maker
from app.config import Settings
from app.main import app
from app.schemas.video import VideoKind, VideoOrientation
from app.services import asset as asset_service
from app.services import layout_styles, layout_video, movie, video_job
from app.services import video as video_service
from tests.script_samples import sample_script

client = TestClient(app)


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """動画・素材・ごみ箱を一時フォルダーにし、ジョブの記録を空にする。"""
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
    settings.video_dir.mkdir()
    runners = (video_job.runner, layout_video.runner, movie.runner)
    for runner in runners:
        runner.clear()
    yield settings
    for runner in runners:
        runner.clear()


def make_mp4(path: Path, size: str = "180x320", seconds: float = 2) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c=white:size={size}:rate=10"]
        + ["-t", f"{seconds:g}", "-pix_fmt", "yuv420p", "-c:v", "libx264", str(path)],
        check=True,
    )


def old_video(settings: Settings, size: str = "180x320", seconds: float = 2) -> str:
    """情報のファイルの無い動画（情報を残していなかったころに作った動画）を置く。動画のIDを返す。"""
    video_id = uuid.uuid4().hex
    make_mp4(settings.video_dir / f"{video_id}.mp4", size, seconds)
    return video_id


def saved_video(tmp_path: Path, title: str = "朝の歌", kind: VideoKind = VideoKind.AI) -> str:
    """情報と一緒に保存した動画を置く。動画のIDを返す。"""
    source = tmp_path / "source.mp4"
    source.write_bytes(b"mp4")
    return video_service.save_video_file(source, VideoOrientation.HORIZONTAL, 8, title=title, kind=kind).id


def set_time(settings: Settings, video_id: str, timestamp: float) -> None:
    os.utime(settings.video_dir / f"{video_id}.mp4", (timestamp, timestamp))


def wait(path: str, job: dict) -> dict:
    deadline = time.monotonic() + 60
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.02)
        job = client.get(f"{path}/{job['id']}").json()
    assert job["status"] == "done", job["error"]
    return job


@pytest.fixture
def probes(monkeypatch):
    """動画のファイルを読んだ回数を数える。中身は本物を呼ぶ。"""
    calls = []
    original = media.video_size

    def video_size(path):
        calls.append(path.stem)
        return original(path)

    monkeypatch.setattr(media, "video_size", video_size)
    return calls


# --- 一覧 ---


def test_保存先のフォルダーが無ければ一覧は空(storage):
    storage.video_dir.rmdir()

    response = client.get("/api/videos")

    assert response.status_code == 200
    assert response.json() == []


def test_情報の無い動画も_向きと長さをファイルから読んで一覧に出す(storage):
    vertical, horizontal = old_video(storage, "180x320", 2), old_video(storage, "320x180", 3)

    videos = {video["id"]: video for video in client.get("/api/videos").json()}

    assert videos.keys() == {vertical, horizontal}
    assert videos[vertical] == {
        "id": vertical,
        "url": f"/api/videos/{vertical}/file",
        "orientation": "vertical",
        "aspect_ratio": "9:16",
        "width": 1080,
        "height": 1920,
        "duration_seconds": 2,
        "title": "",
        "kind": "unknown",
        "created_at": videos[vertical]["created_at"],
        "project_id": None,
        "project_edited_at": None,
    }
    assert (videos[horizontal]["orientation"], videos[horizontal]["duration_seconds"]) == ("horizontal", 3)


def test_情報の無い動画のファイルを読むのは最初の1回だけ(storage, probes):
    video_id = old_video(storage)

    first = client.get("/api/videos").json()
    second = client.get("/api/videos").json()

    assert first == second
    assert probes == [video_id]


def test_情報のある動画はファイルを読まずに一覧に出す(tmp_path, probes):
    video_id = saved_video(tmp_path)

    [video] = client.get("/api/videos").json()

    assert (video["id"], video["title"], video["kind"]) == (video_id, "朝の歌", "ai")
    assert (video["orientation"], video["duration_seconds"]) == ("horizontal", 8)
    assert probes == []


def test_一覧は新しい順(storage, tmp_path):
    ids = [saved_video(tmp_path), old_video(storage), saved_video(tmp_path)]
    for video_id, timestamp in zip(ids, (2000, 3000, 1000), strict=True):
        set_time(storage, video_id, timestamp)

    videos = client.get("/api/videos").json()

    assert [video["id"] for video in videos] == [ids[1], ids[0], ids[2]]
    assert videos[0]["created_at"] == "1970-01-01T00:50:00Z"


def test_壊れた動画や関係の無いファイルは飛ばす(storage):
    video_id = old_video(storage)
    (storage.video_dir / f"{'0' * 32}.mp4").write_bytes(b"broken")
    (storage.video_dir / f"{'1' * 32}.mp4").write_bytes(b"")
    (storage.video_dir / f"{'2' * 32}.json").write_text("{}")
    make_mp4(storage.video_dir / "memo.mp4")

    response = client.get("/api/videos")

    assert response.status_code == 200
    assert [video["id"] for video in response.json()] == [video_id]


@pytest.mark.parametrize("content", ["", "{", "[]", '{"title": "名前だけ"}', '{"title": null}'])
def test_情報のファイルが壊れていれば動画から読み直す(storage, content, probes):
    video_id = old_video(storage)
    (storage.video_dir / f"{video_id}.json").write_text(content, encoding="utf-8")

    [video] = client.get("/api/videos").json()

    assert (video["id"], video["kind"], video["duration_seconds"]) == (video_id, "unknown", 2)
    client.get("/api/videos")
    assert probes == [video_id]


def test_同時に2回呼んでも同じ一覧を返す(storage, monkeypatch):
    ids = {old_video(storage) for _ in range(3)}
    # 2つの依頼が、どちらも情報の無いうちに読み始めるようにそろえる
    barrier = threading.Barrier(2)
    waited = threading.local()
    original = media.video_size

    def video_size(path):
        if not getattr(waited, "done", False):
            waited.done = True
            barrier.wait(10)
        return original(path)

    monkeypatch.setattr(media, "video_size", video_size)
    results = []
    threads = [threading.Thread(target=lambda: results.append(video_service.list_videos())) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(30)

    assert len(results) == 2
    assert results[0] == results[1]
    assert {video.id for video in results[0]} == ids
    # 書きかけのファイルを残さない
    assert {path.name for path in storage.video_dir.iterdir()} == {
        f"{video_id}{suffix}" for video_id in ids for suffix in (".mp4", ".json")
    }


# --- 作るときに残す情報 ---


def test_AIで作った動画とそれを直した動画は_台本のタイトルと種類が残る(monkeypatch):
    monkeypatch.setattr(video_maker, "generate_video", lambda prompt, **kwargs: b"mp4")
    monkeypatch.setattr(video_editor, "edit_video", lambda source, prompt, **kwargs: b"edited")
    body = {"script": sample_script(5, title="朝の体操")}
    made = wait("/api/videos/jobs", client.post("/api/videos", json=body).json())["video"]
    response = client.post(f"/api/videos/{made['id']}/edits", json={"instructions": "明るく"})
    edited = wait("/api/videos/jobs", response.json())["video"]

    assert (made["title"], made["kind"]) == ("朝の体操", "ai")
    assert (edited["title"], edited["kind"]) == ("朝の体操", "ai_edit")
    videos = {video["id"]: video for video in client.get("/api/videos").json()}
    assert videos == {made["id"]: made, edited["id"]: edited}


def test_縦型の動画とMovieの動画も_タスクの名前と種類が残る(tmp_path):
    make_mp4(tmp_path / "clip.mp4", "320x180", 1)
    upload = {"file": ("clip.mp4", (tmp_path / "clip.mp4").read_bytes(), "video/mp4")}
    asset_id = client.post("/api/assets", files=upload).json()["id"]

    response = client.post("/api/videos/layouts", json={"asset_id": asset_id, "title": "縦の歌"})
    layout = wait("/api/videos/layouts/jobs", response.json())["video"]
    # 作った動画（横に情報のファイルがある）を、Movie のクリップに使う
    clip = {"video_id": layout["id"], "start_seconds": 0, "seconds": 0.5}
    response = client.post("/api/movies", json={"title": "旅の記録", "video_clips": [clip]})
    assert response.status_code == 202, response.text
    made = wait("/api/movies/jobs", response.json())["video"]

    assert (layout["title"], layout["kind"]) == ("縦の歌", "layout")
    assert (made["title"], made["kind"]) == ("旅の記録", "movie")
    videos = {video["id"]: video for video in client.get("/api/videos").json()}
    assert videos == {layout["id"]: layout, made["id"]: made}


# --- 名前の変更 ---


def test_名前を変えても並び順と日時とほかの情報は変わらない(storage, tmp_path):
    older, newer = saved_video(tmp_path, "古い動画"), saved_video(tmp_path, "新しい動画", VideoKind.MOVIE)
    set_time(storage, older, 1000)
    set_time(storage, newer, 2000)
    before = client.get("/api/videos").json()

    response = client.patch(f"/api/videos/{older}", json={"title": "  夏の思い出  "})

    assert response.status_code == 200
    assert response.json() == {**before[1], "title": "夏の思い出"}
    assert client.get("/api/videos").json() == [before[0], response.json()]


def test_情報の無い動画にも名前を付けられる(storage):
    video_id = old_video(storage)

    response = client.patch(f"/api/videos/{video_id}", json={"title": "昔の動画"})

    assert (response.status_code, response.json()["title"], response.json()["kind"]) == (200, "昔の動画", "unknown")
    assert client.get("/api/videos").json() == [response.json()]


def test_空の名前にすると名前が消える(tmp_path):
    video_id = saved_video(tmp_path)

    assert client.patch(f"/api/videos/{video_id}", json={"title": "  "}).json()["title"] == ""
    assert client.get("/api/videos").json()[0]["title"] == ""


def test_長すぎる名前は422(tmp_path):
    video_id = saved_video(tmp_path)

    assert client.patch(f"/api/videos/{video_id}", json={"title": "あ" * 200}).status_code == 200
    assert client.patch(f"/api/videos/{video_id}", json={"title": "あ" * 201}).status_code == 422


def test_一覧がファイルを読んでいる間に付けた名前は消えない(storage, monkeypatch):
    video_id = old_video(storage)
    original = media.video_seconds
    renamed = []

    def video_seconds(path):
        # 一覧がファイルを読んでいる途中で、名前の変更が終わった、という形にする
        if not renamed:
            renamed.append(True)
            assert video_service.rename_video(video_id, "先に付けた名前") is not None
        return original(path)

    monkeypatch.setattr(media, "video_seconds", video_seconds)

    assert client.get("/api/videos").json()[0]["title"] == "先に付けた名前"
    assert client.get("/api/videos").json()[0]["title"] == "先に付けた名前"


# --- 削除 ---


def test_削除すると一覧から消え_情報と一緒にごみ箱に移る(storage, tmp_path):
    video_id, other = saved_video(tmp_path), saved_video(tmp_path)

    response = client.delete(f"/api/videos/{video_id}")

    assert response.status_code == 204
    assert [video["id"] for video in client.get("/api/videos").json()] == [other]
    assert list(storage.video_dir.glob(f"{video_id}*")) == []
    trash = storage.trash_dir / "videos"
    assert {path.name for path in trash.iterdir()} == {f"{video_id}.mp4", f"{video_id}.json"}
    # 削除した動画を使おうとしても、想定外のエラーにはならない
    assert client.get(f"/api/videos/{video_id}/file").status_code == 404
    assert client.delete(f"/api/videos/{video_id}").status_code == 404
    clip = {"video_id": video_id, "start_seconds": 0, "seconds": 1}
    response = client.post("/api/movies", json={"video_clips": [clip]})
    assert response.status_code == 400
    assert "動画が見つかりません" in response.json()["detail"]


def test_ごみ箱から戻せば_名前も日時も元のまま一覧に出る(storage, tmp_path):
    video_id = saved_video(tmp_path, "戻す動画")
    before = client.get("/api/videos").json()
    client.delete(f"/api/videos/{video_id}")

    for path in (storage.trash_dir / "videos").iterdir():
        path.rename(storage.video_dir / path.name)

    assert client.get("/api/videos").json() == before


def test_情報の無い動画も削除できる(storage):
    video_id = old_video(storage)

    assert client.delete(f"/api/videos/{video_id}").status_code == 204
    assert client.get("/api/videos").json() == []


@pytest.mark.parametrize("video_id", ["0" * 32, "secret", "layouts", "jobs", "..%2Fsecret"])
def test_無い動画やIDの形でないものは_名前の変更も削除も404(storage, video_id):
    make_mp4(storage.video_dir / "secret.mp4")
    make_mp4(storage.video_dir.parent / "secret.mp4")

    assert client.patch(f"/api/videos/{video_id}", json={"title": "x"}).status_code == 404
    assert client.delete(f"/api/videos/{video_id}").status_code == 404
    assert (storage.video_dir / "secret.mp4").is_file()
    assert (storage.video_dir.parent / "secret.mp4").is_file()


def test_動画のIDを受ける入口は_縦型とタスクの固定の入口とぶつからない():
    assert client.get("/api/videos/jobs").json() == []
    assert client.get("/api/videos/layouts/styles").status_code == 200
    assert client.delete("/api/videos/layouts/styles").status_code == 200


# --- 再起動したあとの修正 ---


@pytest.fixture
def fake_edit(monkeypatch):
    """edit_video の代わり。受け取ったもとの動画の名前と縦横比を記録し、固定の中身を返す。"""
    calls = []

    def edit_video(source, prompt, *, aspect_ratio):
        calls.append((source.stem, aspect_ratio))
        return b"edited"

    monkeypatch.setattr(video_editor, "edit_video", edit_video)
    return calls


def test_再起動してタスクの記録が消えても_一覧に出て直せる(monkeypatch, fake_edit):
    monkeypatch.setattr(video_maker, "generate_video", lambda prompt, **kwargs: b"mp4")
    body = {"script": sample_script(5, title="朝の体操"), "orientation": "horizontal"}
    made = wait("/api/videos/jobs", client.post("/api/videos", json=body).json())["video"]
    client.patch(f"/api/videos/{made['id']}", json={"title": "付け直した名前"})
    video_job.runner.clear()

    assert [video["id"] for video in client.get("/api/videos").json()] == [made["id"]]
    response = client.post(f"/api/videos/{made['id']}/edits", json={"instructions": "明るく"})

    assert response.status_code == 202, response.text
    job = wait("/api/videos/jobs", response.json())
    assert (job["title"], job["source_video_id"]) == ("付け直した名前", made["id"])
    video = job["video"]
    assert (video["title"], video["kind"]) == ("付け直した名前", "ai_edit")
    assert (video["orientation"], video["duration_seconds"]) == ("horizontal", 5)
    assert fake_edit == [(made["id"], "16:9")]
    assert len(client.get("/api/videos").json()) == 2


def test_情報の無い動画も直せる(storage, fake_edit):
    video_id = old_video(storage, "320x180", 3)

    response = client.post(f"/api/videos/{video_id}/edits", json={"instructions": "明るく"})

    assert response.status_code == 202, response.text
    job = wait("/api/videos/jobs", response.json())
    assert job["title"] == "名前の無い動画"
    video = job["video"]
    assert (video["title"], video["kind"], video["duration_seconds"]) == ("", "ai_edit", 3)
    assert fake_edit == [(video_id, "16:9")]


@pytest.mark.parametrize("kind", [VideoKind.LAYOUT, VideoKind.MOVIE])
def test_AIを使わずに作った動画は_AIに頼まず400(tmp_path, fake_edit, kind):
    video_id = saved_video(tmp_path, kind=kind)

    response = client.post(f"/api/videos/{video_id}/edits", json={"instructions": "明るく"})

    assert response.status_code == 400
    assert "AIで作った動画だけ" in response.json()["detail"]
    assert client.get("/api/videos/jobs").json() == []
    assert fake_edit == []


def test_壊れた動画の修正は404(storage, fake_edit):
    (storage.video_dir / f"{'0' * 32}.mp4").write_bytes(b"broken")

    response = client.post(f"/api/videos/{'0' * 32}/edits", json={"instructions": "明るく"})

    assert response.status_code == 404
    assert fake_edit == []
