"""画面の「Script」で作った台本の保存を確かめる。"""

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.services import saved_script as saved_script_service

client = TestClient(app)


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """台本とごみ箱を一時フォルダーにする。"""
    settings = Settings(_env_file=None, script_dir=tmp_path / "scripts", trash_dir=tmp_path / "trash")
    monkeypatch.setattr(saved_script_service, "get_settings", lambda: settings)
    return settings


def saved(title="朝のストレッチ", **changes):
    return {
        "script": {
            "title": title,
            "scenes": [{"narration": "おはようございます", "visual": "朝の部屋", "seconds": 5}],
        },
        "theme": "朝5分でできるストレッチ",
        "duration_seconds": 10,
        "instructions": "",
        "asset_ids": ["a" * 32],
        **changes,
    }


def test_保存した台本を一覧と1件で返す():
    created = client.post("/api/saved-scripts", json=saved())

    assert created.status_code == 201
    body = created.json()
    assert body["script"]["title"] == "朝のストレッチ"
    assert body["asset_ids"] == ["a" * 32]
    assert client.get("/api/saved-scripts").json() == [body]
    assert client.get(f"/api/saved-scripts/{body['id']}").json() == body


def test_一覧は最後に保存した順():
    first = client.post("/api/saved-scripts", json=saved("1本目")).json()
    client.post("/api/saved-scripts", json=saved("2本目"))
    client.put(f"/api/saved-scripts/{first['id']}", json=saved("1本目（直した）"))

    titles = [item["script"]["title"] for item in client.get("/api/saved-scripts").json()]

    assert titles == ["1本目（直した）", "2本目"]


def test_上書き保存する():
    created = client.post("/api/saved-scripts", json=saved()).json()

    updated = client.put(f"/api/saved-scripts/{created['id']}", json=saved("夜のストレッチ"))

    assert updated.status_code == 200
    assert updated.json()["id"] == created["id"]
    assert client.get(f"/api/saved-scripts/{created['id']}").json()["script"]["title"] == "夜のストレッチ"


def test_無い台本は404():
    missing = "0" * 32

    assert client.get(f"/api/saved-scripts/{missing}").status_code == 404
    assert client.put(f"/api/saved-scripts/{missing}", json=saved()).status_code == 404
    assert client.delete(f"/api/saved-scripts/{missing}").status_code == 404
    # ファイル名に使えない形のIDも、見つからない扱いにする
    assert client.get("/api/saved-scripts/..%2Fsettings").status_code == 404


def test_削除するとごみ箱へ移す(storage):
    created = client.post("/api/saved-scripts", json=saved()).json()

    assert client.delete(f"/api/saved-scripts/{created['id']}").status_code == 204
    assert client.get("/api/saved-scripts").json() == []
    assert (storage.trash_dir / "scripts" / f"{created['id']}.json").is_file()


@pytest.mark.parametrize(
    "changes",
    [
        {"script": {"title": "場面なし", "scenes": []}},
        {"duration_seconds": 30},
        {"asset_ids": ["not-an-id"]},
    ],
)
def test_おかしな値は422(changes):
    assert client.post("/api/saved-scripts", json=saved(**changes)).status_code == 422


def test_壊れたファイルは一覧に出さない(storage, caplog):
    client.post("/api/saved-scripts", json=saved())
    (storage.script_dir / ("b" * 32 + ".json")).write_text("{壊れた", encoding="utf-8")

    assert len(client.get("/api/saved-scripts").json()) == 1
    assert "読めないので" in caplog.text
