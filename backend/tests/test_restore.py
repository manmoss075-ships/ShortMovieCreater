"""削除した素材・動画・台本・ビート・作品を元に戻すのを、AIを呼ばずに確かめる。情報の無い動画を読むのにだけ、本物の ffmpeg を使う。"""

import json
import os
import shutil
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.schemas.video import VideoKind, VideoOrientation
from app.services import asset as asset_service
from app.services import beat as beat_service
from app.services import project as project_service
from app.services import saved_script as saved_script_service
from app.services import trash as trash_service
from app.services import video as video_service
from tests.test_beats import beat
from tests.test_projects import project
from tests.test_saved_scripts import saved
from tests.test_video_library import make_mp4

client = TestClient(app)

# 並びの順を確かめるための日時。1秒に満たない分も変わらないことを確かめるため、小数を付ける
TIME = 1_790_000_000.25


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """5種類の保存先とごみ箱を、一時フォルダーにする。"""
    settings = Settings(
        _env_file=None,
        asset_dir=tmp_path / "assets",
        video_dir=tmp_path / "videos",
        script_dir=tmp_path / "scripts",
        beat_dir=tmp_path / "beats",
        project_dir=tmp_path / "projects",
        trash_dir=tmp_path / "trash",
    )
    for module in (asset_service, video_service, saved_script_service, beat_service, project_service):
        monkeypatch.setattr(module, "get_settings", lambda: settings)
    return settings


def add_asset(settings: Settings, title: str, timestamp: float) -> str:
    asset_id = uuid.uuid4().hex
    settings.asset_dir.mkdir(exist_ok=True)
    path = settings.asset_dir / f"{asset_id}.mov"
    path.write_bytes(b"mov")
    path.with_suffix(".json").write_text(json.dumps({"title": title, "artist": "歌手", "filename": "a.mov"}))
    os.utime(path, (timestamp, timestamp))
    return asset_id


def add_video(settings: Settings, title: str, timestamp: float) -> str:
    source = settings.trash_dir.parent / "source.mp4"
    source.write_bytes(b"mp4")
    video_id = video_service.save_video_file(source, VideoOrientation.VERTICAL, 8, title=title, kind=VideoKind.MOVIE).id
    os.utime(settings.video_dir / f"{video_id}.mp4", (timestamp, timestamp))
    return video_id


def set_updated_at(path: Path, timestamp: float) -> None:
    """台本・ビート・作品の並びは、ファイルの日時ではなく、中の updated_at で決まる。"""
    content = json.loads(path.read_text(encoding="utf-8"))
    content["updated_at"] = datetime.fromtimestamp(timestamp, tz=UTC).isoformat()
    path.write_text(json.dumps(content), encoding="utf-8")


def add_script(settings: Settings, title: str, timestamp: float) -> str:
    script_id = client.post("/api/saved-scripts", json=saved(title)).json()["id"]
    set_updated_at(settings.script_dir / f"{script_id}.json", timestamp)
    return script_id


def add_beat(settings: Settings, title: str, timestamp: float) -> str:
    beat_id = client.post("/api/beats", json=beat(title)).json()["id"]
    set_updated_at(settings.beat_dir / f"{beat_id}.json", timestamp)
    return beat_id


def add_project(settings: Settings, title: str, timestamp: float) -> str:
    project_id = client.post("/api/projects", json=project(title)).json()["id"]
    set_updated_at(settings.project_dir / f"{project_id}.json", timestamp)
    return project_id


@dataclass
class Kind:
    """削除して戻せるものの1種類。folder は、保存先とごみ箱の中のフォルダーの名前。"""

    url: str
    folder: str
    add: Callable[[Settings, str, float], str]
    title_of: Callable[[dict], str]


KINDS = {
    "素材": Kind("/api/assets", "assets", add_asset, lambda item: item["title"]),
    "動画": Kind("/api/videos", "videos", add_video, lambda item: item["title"]),
    "台本": Kind("/api/saved-scripts", "scripts", add_script, lambda item: item["script"]["title"]),
    "ビート": Kind("/api/beats", "beats", add_beat, lambda item: item["name"]),
    "作品": Kind("/api/projects", "projects", add_project, lambda item: item["title"]),
}


@pytest.fixture(params=KINDS.values(), ids=KINDS.keys())
def kind(request) -> Kind:
    return request.param


def names(folder: Path) -> set[str]:
    return {path.name for path in folder.iterdir()} if folder.is_dir() else set()


# --- 5種類に共通のこと ---


def test_削除して戻すと_名前も並びの位置も元どおりになる(storage, kind):
    ids = [kind.add(storage, title, TIME - index) for index, title in enumerate(["新しい", "真ん中", "古い"])]
    before = client.get(kind.url).json()
    assert [kind.title_of(item) for item in before] == ["新しい", "真ん中", "古い"]
    files = names(storage.trash_dir.parent / kind.folder)

    assert client.delete(f"{kind.url}/{ids[1]}").status_code == 204
    assert [item["id"] for item in client.get(kind.url).json()] == [ids[0], ids[2]]
    response = client.post(f"{kind.url}/{ids[1]}/restore")

    assert response.status_code == 200
    # 一覧に出すものと同じ形で返すので、画面は一覧を読み直さずに足せる
    assert response.json() == before[1]
    assert client.get(kind.url).json() == before
    # 途中のファイルも、ごみ箱の中のファイルも残らない
    assert names(storage.trash_dir.parent / kind.folder) == files
    assert names(storage.trash_dir / kind.folder) == set()


def test_消す_戻すをくり返しても壊れない(storage, kind):
    item_id = kind.add(storage, "くり返す", TIME)
    before = client.get(kind.url).json()

    for _ in range(3):
        assert client.delete(f"{kind.url}/{item_id}").status_code == 204
        assert client.get(kind.url).json() == []
        assert client.post(f"{kind.url}/{item_id}/restore").status_code == 200
        assert client.get(kind.url).json() == before


def test_ごみ箱に前のファイルが残っていても_最後に消したものが戻る(storage, kind):
    item_id = kind.add(storage, "今のもの", TIME)
    before = client.get(kind.url).json()
    # ごみ箱から手で写して戻したあとの形（同じIDのファイルが両方にある）
    shutil.copytree(storage.trash_dir.parent / kind.folder, storage.trash_dir / kind.folder)
    for path in (storage.trash_dir / kind.folder).iterdir():
        path.write_bytes(b"{}")

    assert client.delete(f"{kind.url}/{item_id}").status_code == 204
    assert client.post(f"{kind.url}/{item_id}/restore").status_code == 200

    assert client.get(kind.url).json() == before


def test_同じIDがもうあれば409で_どちらも変えない(storage, kind):
    item_id = kind.add(storage, "今のもの", TIME)
    before = client.get(kind.url).json()
    shutil.copytree(storage.trash_dir.parent / kind.folder, storage.trash_dir / kind.folder)
    trashed = names(storage.trash_dir / kind.folder)

    response = client.post(f"{kind.url}/{item_id}/restore")

    assert response.status_code == 409
    assert "もう一覧にあります" in response.json()["detail"]
    assert client.get(kind.url).json() == before
    assert names(storage.trash_dir / kind.folder) == trashed


def test_二度続けて戻すと_2回目は409(storage, kind):
    item_id = kind.add(storage, "二度押し", TIME)
    client.delete(f"{kind.url}/{item_id}")

    assert client.post(f"{kind.url}/{item_id}/restore").status_code == 200
    assert client.post(f"{kind.url}/{item_id}/restore").status_code == 409
    assert len(client.get(kind.url).json()) == 1


@pytest.mark.parametrize(
    "item_id", ["0" * 32, "0" * 31, "A" * 32, "secret", "..%2Fsecret", "layouts", "jobs", "youtube", "mp3"]
)
def test_ごみ箱に無いものとIDの形でないものは404で_何も動かさない(storage, kind, item_id):
    folder = storage.trash_dir / kind.folder
    folder.mkdir(parents=True)
    outside = [parent / name for parent in (folder, storage.trash_dir) for name in ("secret.mp4", "secret.json")]
    for path in outside:
        path.write_bytes(b"x")

    assert client.post(f"{kind.url}/{item_id}/restore").status_code == 404

    assert all(path.is_file() for path in outside)
    assert names(storage.trash_dir.parent / kind.folder) == set()


def test_途中で失敗したら_ごみ箱に残って_もう一度戻せる(storage, kind, monkeypatch):
    item_id = kind.add(storage, "失敗", TIME)
    before = client.get(kind.url).json()
    client.delete(f"{kind.url}/{item_id}")
    trashed = names(storage.trash_dir / kind.folder)

    def fail(self, target):
        raise OSError("書き込めない")

    with monkeypatch.context() as patch:
        patch.setattr(Path, "replace", fail)
        with pytest.raises(OSError, match="書き込めない"):
            client.post(f"{kind.url}/{item_id}/restore")
    assert client.get(kind.url).json() == []
    assert names(storage.trash_dir.parent / kind.folder) == set()
    assert names(storage.trash_dir / kind.folder) == trashed

    assert client.post(f"{kind.url}/{item_id}/restore").status_code == 200
    assert client.get(kind.url).json() == before


# --- 素材 ---


@pytest.mark.parametrize("extension", sorted(asset_service._TYPES))
def test_どの拡張子の素材も_情報のファイルと取り違えずに戻す(storage, extension):
    asset_id = uuid.uuid4().hex
    storage.asset_dir.mkdir()
    path = storage.asset_dir / f"{asset_id}{extension}"
    path.write_bytes(b"content")
    path.with_suffix(".json").write_text(json.dumps({"title": "名前"}))
    client.delete(f"/api/assets/{asset_id}")

    assert client.post(f"/api/assets/{asset_id}/restore").json()["title"] == "名前"

    assert path.read_bytes() == b"content"


def test_情報のファイルの無い素材も戻せる(storage):
    asset_id = add_asset(storage, "名前", TIME)
    (storage.asset_dir / f"{asset_id}.json").unlink()
    before = client.get("/api/assets").json()
    client.delete(f"/api/assets/{asset_id}")

    assert client.post(f"/api/assets/{asset_id}/restore").status_code == 200

    assert client.get("/api/assets").json() == before
    assert before[0]["title"] == ""


def test_ごみ箱に情報だけが残っていても_情報の無い素材に古い名前は付かない(storage):
    asset_id = add_asset(storage, "古い名前", TIME)
    client.delete(f"/api/assets/{asset_id}")
    # 本体だけを手で戻した（情報はごみ箱に残した）あと、もう一度消す
    shutil.move(storage.trash_dir / "assets" / f"{asset_id}.mov", storage.asset_dir / f"{asset_id}.mov")
    client.delete(f"/api/assets/{asset_id}")

    assert client.post(f"/api/assets/{asset_id}/restore").json()["title"] == ""


def test_ごみ箱に情報だけがあっても_素材は戻せない(storage):
    asset_id = "a" * 32
    (storage.trash_dir / "assets").mkdir(parents=True)
    (storage.trash_dir / "assets" / f"{asset_id}.json").write_text("{}")

    assert client.post(f"/api/assets/{asset_id}/restore").status_code == 404


# --- 動画 ---


def test_情報のファイルの無い動画も戻せる(storage):
    video_id = uuid.uuid4().hex
    path = storage.video_dir / f"{video_id}.mp4"
    make_mp4(path)
    os.utime(path, (TIME, TIME))
    newer, older = add_video(storage, "新しい", TIME + 1), add_video(storage, "古い", TIME - 1)
    # 一覧を読む前に消すので、情報のファイルはまだ無い
    assert client.delete(f"/api/videos/{video_id}").status_code == 204

    response = client.post(f"/api/videos/{video_id}/restore")

    assert response.status_code == 200
    restored = response.json()
    assert (restored["title"], restored["kind"], restored["orientation"]) == ("", "unknown", "vertical")
    videos = client.get("/api/videos").json()
    assert [video["id"] for video in videos] == [newer, video_id, older]
    assert videos[1] == restored


def test_動画として読めないものは戻さず_ごみ箱に残す(storage):
    video_id = "a" * 32
    path = storage.trash_dir / "videos" / f"{video_id}.mp4"
    path.parent.mkdir(parents=True)
    path.write_bytes(b"broken")

    assert client.post(f"/api/videos/{video_id}/restore").status_code == 404

    assert path.is_file()
    assert names(storage.video_dir) == set()


def test_動画と情報がそろう前に一覧を読んでも_半端な状態で出ない(storage, monkeypatch):
    video_id = add_video(storage, "名前", TIME)
    before = client.get("/api/videos").json()
    client.delete(f"/api/videos/{video_id}")
    seen = []
    original = shutil.copy2

    def copy2(source, target):
        # 本体を移したあと、情報を戻す前に、ほかの画面が一覧を読んだ、という形にする
        seen.append(video_service.list_videos())
        return original(source, target)

    monkeypatch.setattr(trash_service.shutil, "copy2", copy2)

    assert client.post(f"/api/videos/{video_id}/restore").status_code == 200

    assert seen == [[]]
    assert client.get("/api/videos").json() == before


# --- 台本・ビート・作品（情報のファイルは無く、1つのファイルにすべて入っている） ---


@pytest.mark.parametrize("name", ["台本", "ビート", "作品"])
def test_壊れている台本とビートと作品は戻さず_ごみ箱に残す(storage, name):
    kind = KINDS[name]
    path = storage.trash_dir / kind.folder / f"{'a' * 32}.json"
    path.parent.mkdir(parents=True)
    path.write_text("{壊れた", encoding="utf-8")

    assert client.post(f"{kind.url}/{'a' * 32}/restore").status_code == 404

    assert path.is_file()
    assert names(storage.trash_dir.parent / kind.folder) == set()


def test_前の形で保存した台本とビートも戻せる(storage):
    script_id, beat_id = "a" * 32, "b" * 32
    old_script = {
        "id": script_id,
        "updated_at": "2026-11-01T00:00:00Z",
        "theme": "朝",
        "duration_seconds": 5,
        "instructions": "",
        "asset_ids": [],
        "script": {"title": "前の台本", "scenes": [{"narration": "おはよう", "visual": "朝の部屋", "seconds": 5}]},
    }
    old_beat = {
        "id": beat_id,
        "updated_at": "2026-11-01T00:00:00Z",
        "name": "前のビート",
        "bpm": 90,
        "bars": 1,
        "tracks": [{"instrument": "kick", "volume": 0.8, "steps": [{"note": None}] + [None] * 15}],
    }
    for folder, item_id, content in (("scripts", script_id, old_script), ("beats", beat_id, old_beat)):
        path = storage.trash_dir / folder / f"{item_id}.json"
        path.parent.mkdir(parents=True)
        path.write_text(json.dumps(content), encoding="utf-8")

    assert client.post(f"/api/saved-scripts/{script_id}/restore").json()["script"]["title"] == "前の台本"
    assert client.post(f"/api/beats/{beat_id}/restore").json()["name"] == "前のビート"

    assert len(client.get("/api/saved-scripts").json()) == 1
    assert len(client.get("/api/beats").json()) == 1
