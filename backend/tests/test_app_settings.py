"""画面の「設定」（台本を作るAIと言語の選択）の保存と、台本・動画の作成への反映を、AIを呼ばずに確かめる。"""

import json

import pytest
from fastapi.testclient import TestClient

from app.agents import script_writer, video_maker
from app.config import Settings
from app.main import app
from app.services import app_settings as app_settings_service
from app.services import video_job
from tests.script_samples import sample_script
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
    assert client.get("/api/settings").json() == {"script_provider": "openai", "script_language": "en", "ui_locale": None}


def test_選んだAIと言語を保存して返す(storage):
    response = client.put("/api/settings", json={"script_provider": "gemini", "script_language": "ja", "ui_locale": "ja"})

    expected = {"script_provider": "gemini", "script_language": "ja", "ui_locale": "ja"}
    assert response.status_code == 200
    assert response.json() == expected
    assert json.loads(storage.app_settings_file.read_text()) == expected
    assert client.get("/api/settings").json() == expected


def test_言語の無い前のファイルは英語として読む(storage):
    storage.app_settings_file.parent.mkdir(parents=True)
    storage.app_settings_file.write_text('{"script_provider": "gemini"}')

    assert client.get("/api/settings").json() == {"script_provider": "gemini", "script_language": "en", "ui_locale": None}


@pytest.mark.parametrize("ui_locale", ["fr", "JA"])
def test_知らない表示言語は422で保存しない(storage, ui_locale):
    response = client.put("/api/settings", json={"script_provider": "openai", "ui_locale": ui_locale})

    assert response.status_code == 422
    assert not storage.app_settings_file.exists()


def test_知らない言語は422で保存しない(storage):
    response = client.put("/api/settings", json={"script_provider": "openai", "script_language": "fr"})

    assert response.status_code == 422
    assert not storage.app_settings_file.exists()


def test_知らないAIは422で保存しない(storage):
    response = client.put("/api/settings", json={"script_provider": "claude"})

    assert response.status_code == 422
    assert not storage.app_settings_file.exists()


def test_壊れたファイルは環境変数の既定を使う(storage, caplog):
    storage.app_settings_file.parent.mkdir(parents=True)
    storage.app_settings_file.write_text("{壊れている")

    assert client.get("/api/settings").json() == {"script_provider": "openai", "script_language": "en", "ui_locale": None}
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


@pytest.fixture
def prompts(monkeypatch):
    """台本を作るときにAIへ渡した依頼文を記録する。"""
    fake = FakeChatModel()
    monkeypatch.setattr(script_writer, "get_chat_model", lambda provider=None: fake)
    return fake.calls


@pytest.mark.parametrize(("saved", "language"), [(None, "英語（English）"), ("ja", "日本語")])
def test_台本は保存した言語で作る(storage, prompts, saved, language):
    if saved:
        client.put("/api/settings", json={"script_provider": "openai", "script_language": saved})

    client.post("/api/scripts", json={"theme": "朝", "duration_seconds": 10})

    human = prompts[0][1][1]
    assert f"言語: {language}" in human


def test_依頼で言語を指定すればそちらを使う(storage, prompts):
    client.put("/api/settings", json={"script_provider": "openai", "script_language": "ja"})

    client.post("/api/scripts", json={"theme": "朝", "duration_seconds": 10, "language": "en"})

    assert "言語: 英語（English）" in prompts[0][1][1]


@pytest.mark.parametrize(("saved", "language"), [("en", "English"), ("ja", "Japanese")])
def test_動画は保存した言語で読み上げる(storage, monkeypatch, saved, language):
    client.put("/api/settings", json={"script_provider": "openai", "script_language": saved})
    request = video_job.VideoRequest.model_validate(
        {"script": sample_script(5, title="朝", narration="Hi")}
    )
    captured = []
    monkeypatch.setattr(video_job, "create_video", lambda r: captured.append(r))
    monkeypatch.setattr(video_job.runner, "start", lambda job, *_args, **_kwargs: job.work())

    video_job.start_video_job(request)

    assert captured[0].language == saved
    assert f"Language: {language}" in video_maker.build_user_prompt(captured[0])
    assert f'Voice-over ({language}): "Hi"' in video_maker.build_user_prompt(captured[0])
