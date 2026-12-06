"""画面の「Script」で作った台本の保存を確かめる。"""

import json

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


SCENE = {
    "seconds": 5,
    "scene_purpose": "hook",
    "narration": "おはようございます",
    "subtitle": "おはようございます",
    "visual_description": "朝の部屋",
    "subject": "女性",
    "action": "カーテンを開ける",
    "environment": "朝日の差す寝室",
    "camera": "ミディアムショット、固定",
    "visual_style": "明るい自然光",
    "video_prompt": "A woman opens the curtains in a sunny bedroom.",
}


def saved(title="朝のストレッチ", **changes):
    return {
        "script": {"title": title, "theme": "朝のストレッチ", "visual_style": "明るい自然光", "characters": [], "scenes": [SCENE]},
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


def test_詳細設定も保存し_前に保存した台本では空にする(storage):
    details = {"characters": "女性トレーナー", "setting": "明るい部屋", "tone": "", "visual_style": "", "opening": "問いかけ", "ending": ""}
    created = client.post("/api/saved-scripts", json=saved(details=details)).json()

    assert client.get(f"/api/saved-scripts/{created['id']}").json()["details"] == details
    # details の無い前の形
    old = saved()
    assert "details" not in old
    reopened = client.post("/api/saved-scripts", json=old).json()
    assert reopened["details"] == {key: "" for key in details}


def test_向きも保存し_前に保存した台本では縦型にする():
    created = client.post("/api/saved-scripts", json=saved(orientation="horizontal")).json()

    assert client.get(f"/api/saved-scripts/{created['id']}").json()["orientation"] == "horizontal"
    # orientation の無い前の形
    old = saved()
    assert "orientation" not in old
    assert client.post("/api/saved-scripts", json=old).json()["orientation"] == "vertical"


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
        {"script": {"title": "場面なし", "theme": "", "visual_style": "", "characters": [], "scenes": []}},
        # 前の形の台本は、新しく保存するときには受け付けない（読むときだけ今の形にする）
        {"script": {"title": "前の形", "scenes": [{"narration": "a", "visual": "b", "seconds": 5}]}},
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


def test_前の形で保存した台本は今の形にして返す(storage):
    old_id = "c" * 32
    storage.script_dir.mkdir(parents=True)
    (storage.script_dir / f"{old_id}.json").write_text(
        json.dumps(
            {
                "id": old_id,
                "updated_at": "2026-11-01T00:00:00Z",
                "theme": "朝のストレッチ",
                "duration_seconds": 10,
                "instructions": "",
                "asset_ids": [],
                "script": {
                    "title": "前の台本",
                    "scenes": [
                        {"narration": "1つ目", "visual": "ベッドで伸びをする人", "seconds": 3},
                        {"narration": "2つ目", "visual": "首を倒す人", "seconds": 4},
                        {"narration": "3つ目", "visual": "窓の外を見る人", "seconds": 3},
                    ],
                },
            }
        ),
        encoding="utf-8",
    )

    script = client.get(f"/api/saved-scripts/{old_id}").json()["script"]

    assert (script["title"], script["theme"], script["visual_style"], script["characters"]) == ("前の台本", "朝のストレッチ", "", [])
    first = script["scenes"][0]
    assert first["visual_description"] == first["video_prompt"] == "ベッドで伸びをする人"
    assert first["subtitle"] == first["narration"] == "1つ目"
    assert (first["subject"], first["camera"]) == ("", "")
    assert [scene["scene_purpose"] for scene in script["scenes"]] == ["hook", "development", "ending"]
    assert "visual" not in first
    assert len(client.get("/api/saved-scripts").json()) == 1
