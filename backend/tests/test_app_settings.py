"""画面の「設定」（台本を作るAIの選択）の保存と、台本の作成への反映を、AIを呼ばずに確かめる。"""

import json

import pytest
from fastapi.testclient import TestClient

from app.agents import script_writer
from app.config import Settings
from app.main import app
from app.services import app_settings as app_settings_service
from tests.test_scripts import FakeChatModel

client = TestClient(app)


@pytest.fixture
def storage(monkeypatch, tmp_path):
    """保存先を一時フォルダーにし、環境変数の既定のプロバイダーを openai にする。"""
    settings = Settings(_env_file=None, llm_provider="openai", app_settings_file=tmp_path / "data" / "settings.json")
    monkeypatch.setattr(app_settings_service, "get_settings", lambda: settings)
    return settings


@pytest.fixture
def providers(monkeypatch):
    """台本を作るときに使われたプロバイダーを記録する。"""
    used = []

    def get_chat_model(provider=None):
        used.append(provider)
        return FakeChatModel()

    monkeypatch.setattr(script_writer, "get_chat_model", get_chat_model)
    return used


def test_保存していなければ環境変数の既定を返す(storage):
    assert client.get("/api/settings").json() == {"script_provider": "openai"}


def test_選んだAIを保存して返す(storage):
    response = client.put("/api/settings", json={"script_provider": "gemini"})

    assert response.status_code == 200
    assert response.json() == {"script_provider": "gemini"}
    assert json.loads(storage.app_settings_file.read_text()) == {"script_provider": "gemini"}
    assert client.get("/api/settings").json() == {"script_provider": "gemini"}


def test_知らないAIは422で保存しない(storage):
    response = client.put("/api/settings", json={"script_provider": "claude"})

    assert response.status_code == 422
    assert not storage.app_settings_file.exists()


def test_壊れたファイルは環境変数の既定を使う(storage, caplog):
    storage.app_settings_file.parent.mkdir(parents=True)
    storage.app_settings_file.write_text("{壊れている")

    assert client.get("/api/settings").json() == {"script_provider": "openai"}
    assert "読めないので、環境変数の値を使います" in caplog.text


def test_台本は保存したAIで作る(storage, providers):
    client.put("/api/settings", json={"script_provider": "gemini"})

    response = client.post("/api/scripts", json={"theme": "朝", "duration_seconds": 10})

    assert response.status_code == 200
    assert providers == ["gemini"]


def test_保存していなければ環境変数の既定で作る(storage, providers):
    client.post("/api/scripts", json={"theme": "朝", "duration_seconds": 10})

    assert providers == ["openai"]


def test_依頼でAIを指定すればそちらを使う(storage, providers):
    client.put("/api/settings", json={"script_provider": "gemini"})

    client.post("/api/scripts", json={"theme": "朝", "duration_seconds": 10, "provider": "openai"})

    assert providers == ["openai"]
