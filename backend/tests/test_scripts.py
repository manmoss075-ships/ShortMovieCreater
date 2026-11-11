"""台本APIの配線を、AIもAWSも呼ばずに確かめる。"""

import pytest
from fastapi.testclient import TestClient
from langchain_core.runnables import RunnableLambda

from app.agents import script_writer
from app.api_keys import ApiKeyUnavailableError
from app.main import app
from app.schemas.script import Scene, Script

client = TestClient(app)

FAKE_SCRIPT = Script(
    title="朝5分のストレッチ",
    scenes=[Scene(narration="朝、体が重くないですか？", visual="ベッドで伸びをする人", seconds=5)],
)


class FakeChatModel:
    """get_chat_model の代わり。受け取った入力を記録し、固定の台本を返す。"""

    def __init__(self):
        self.calls = []

    def with_structured_output(self, schema):
        assert schema is Script

        def respond(messages):
            self.calls.append(messages)
            return FAKE_SCRIPT

        return RunnableLambda(respond)


@pytest.fixture
def fake_model(monkeypatch):
    fake = FakeChatModel()
    providers = []

    def get_chat_model(provider=None):
        providers.append(provider)
        return fake

    monkeypatch.setattr(script_writer, "get_chat_model", get_chat_model)
    fake.providers = providers
    return fake


def test_台本を作って返す(fake_model):
    response = client.post("/api/scripts", json={"theme": "朝のストレッチ", "duration_seconds": 20})

    assert response.status_code == 200
    assert response.json() == FAKE_SCRIPT.model_dump()
    human_message = fake_model.calls[0][1][1]
    assert "朝のストレッチ" in human_message
    assert "20秒" in human_message


def test_リクエストで指定したプロバイダーがモデル選択に渡る(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "provider": "gemini"})

    assert fake_model.providers == ["gemini"]


def test_テーマが空なら422(fake_model):
    response = client.post("/api/scripts", json={"theme": ""})

    assert response.status_code == 422
    assert fake_model.calls == []


def test_未対応のプロバイダーは422(fake_model):
    response = client.post("/api/scripts", json={"theme": "朝のストレッチ", "provider": "unknown"})

    assert response.status_code == 422


def test_APIキーを取得できなければ503(monkeypatch):
    def get_chat_model(provider=None):
        raise ApiKeyUnavailableError("openai のAPIキーを取得できません")

    monkeypatch.setattr(script_writer, "get_chat_model", get_chat_model)

    response = client.post("/api/scripts", json={"theme": "朝のストレッチ"})

    assert response.status_code == 503
    assert "APIキー" in response.json()["detail"]
