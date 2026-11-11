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

    def with_structured_output(self, schema, **kwargs):
        assert schema is Script
        self.structured_output_options = kwargs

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


def test_システムプロンプトとユーザープロンプトの2つを渡す(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "duration_seconds": 20})

    (system_role, system_prompt), (user_role, user_prompt) = fake_model.calls[0]
    assert (system_role, system_prompt) == ("system", script_writer.SYSTEM_PROMPT)
    assert user_role == "human"
    assert user_prompt == "次の条件でショート動画の台本を書いてください。\n\nテーマ: 朝のストレッチ\n長さ: 20秒\n"


def test_テーマに波かっこが入っていてもそのまま渡す(fake_model):
    client.post("/api/scripts", json={"theme": "{duration_seconds} と {x} の話"})

    assert "テーマ: {duration_seconds} と {x} の話\n" in fake_model.calls[0][1][1]


def test_出力形式はJSONSchemaで厳密に強制する(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ"})

    assert fake_model.structured_output_options == {"method": "json_schema", "strict": True}


def test_追加の指示がAIへの依頼文に入る(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "instructions": "関西弁で"})

    assert "追加の指示: 関西弁で" in fake_model.calls[0][1][1]


def test_追加の指示が無ければ依頼文に項目を出さない(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ"})

    assert "追加の指示" not in fake_model.calls[0][1][1]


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
