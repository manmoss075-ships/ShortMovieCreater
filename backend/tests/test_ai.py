"""AIに頼む前の確かめと、頼んだものの受け取りを、AIもAWSも呼ばずに確かめる。音声を並べるのには本物の ffmpeg を使う。"""

import threading
import uuid

import pytest
from fastapi.testclient import TestClient

from app.agents import video_maker
from app.api_keys import ApiKeyUnavailableError
from app.config import Settings
from app.llm import VideoGenerationError
from app.main import app
from app.schemas.app_settings import AppSettings
from app.schemas.video import VideoRequest
from app.services import ai as ai_service
from app.services import asset as asset_service
from app.services import video as video_service
from app.services import narration as narration_service
from app.services import video_job
from tests.test_narrations import SCRIPT as SPEECH
from tests.test_narrations import fake_speech, wait  # noqa: F401
from tests.test_videos import SCRIPT

client = TestClient(app)


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    settings = Settings(
        _env_file=None,
        asset_dir=tmp_path / "assets",
        video_dir=tmp_path / "videos",
        trash_dir=tmp_path / "trash",
        openai_model="gpt-test",
        gemini_model="gemini-test",
        gemini_video_model="omni-test",
        gemini_video_resolution="720p",
        gemini_tts_model="tts-test",
    )
    for module in (ai_service, asset_service, video_service):
        monkeypatch.setattr(module, "get_settings", lambda: settings)
    video_job.runner.clear()
    narration_service.runner.clear()
    yield settings
    video_job.runner.clear()
    narration_service.runner.clear()


@pytest.fixture
def fake_video(monkeypatch):
    calls = []

    def generate_video(prompt, *, aspect_ratio, duration_seconds):
        calls.append(prompt)
        return b"fake mp4"

    monkeypatch.setattr(video_maker, "generate_video", generate_video)
    return calls


def result(request_id: str) -> dict:
    response = client.get(f"/api/ai/requests/{request_id}")
    assert response.status_code == 200, response.text
    return response.json()


def restart():
    """アプリの再起動の代わり。ジョブの記録だけが消える。"""
    video_job.runner.clear()
    narration_service.runner.clear()


# --- 頼む前の確かめ ---


@pytest.mark.parametrize(
    ("purpose", "script_provider", "expected"),
    [
        ("script", "openai", ("openai", "gpt-test", None)),
        ("script", "gemini", ("gemini", "gemini-test", None)),
        ("video", "openai", ("gemini", "omni-test", "720p")),
        ("speech", "openai", ("gemini", "tts-test", None)),
    ],
)
def test_目的ごとに_使うモデルとキーの有無を返す(monkeypatch, purpose, script_provider, expected):
    asked = []
    monkeypatch.setattr(ai_service, "get_app_settings", lambda: AppSettings(script_provider=script_provider))
    monkeypatch.setattr(ai_service, "get_api_key", lambda provider: asked.append(provider) or "secret-value")

    response = client.get(f"/api/ai/info/{purpose}")

    info = response.json()
    assert (info["provider"], info["model"], info["resolution"]) == expected
    assert info["key_available"] is True
    # 要るほうのキーだけを確かめ、値は返さない
    assert asked == [expected[0]]
    assert "secret-value" not in response.text


def test_キーが無ければ_無いことだけを返す(monkeypatch):
    def get_api_key(provider):
        raise ApiKeyUnavailableError("gemini のAPIキーがありません")

    monkeypatch.setattr(ai_service, "get_api_key", get_api_key)

    response = client.get("/api/ai/info/video")

    assert response.status_code == 200
    assert response.json()["key_available"] is False


def test_知らない目的は422():
    assert client.get("/api/ai/info/music").status_code == 422


# --- 頼んだものの受け取り ---


def test_動画は_ジョブの記録が消えたあとも受け取れる(fake_video):
    request_id = uuid.uuid4().hex
    job = wait(client.post("/api/videos", json={"script": SCRIPT, "request_id": request_id}).json())

    before = result(request_id)
    restart()

    assert before["status"] == "done"
    assert before["video"] == job["video"]
    assert result(request_id) == before
    # 作品から書き出した動画とは区別する
    assert before["video"]["project_id"] is None


def test_名前を変えても受け取れ_消したら受け取れない(fake_video):
    request_id = uuid.uuid4().hex
    job = wait(client.post("/api/videos", json={"script": SCRIPT, "request_id": request_id}).json())
    url = f"/api/videos/{job['video']['id']}"

    client.patch(url, json={"title": "変えた名前"})
    assert result(request_id)["video"]["title"] == "変えた名前"

    client.delete(url)
    assert result(request_id)["status"] is None


def test_作っている間と_失敗を伝える(monkeypatch, fake_video):
    release = threading.Event()

    def generate_video(prompt, *, aspect_ratio, duration_seconds):
        release.wait(5)
        raise VideoGenerationError("断られました")

    monkeypatch.setattr(video_maker, "generate_video", generate_video)
    request_id = uuid.uuid4().hex
    job = client.post("/api/videos", json={"script": SCRIPT, "request_id": request_id}).json()

    assert result(request_id)["status"] == "running"
    release.set()
    wait(job)

    failed = result(request_id)
    assert (failed["status"], failed["error"]) == ("failed", "断られました")


def test_同じ依頼が2回届いても_AIは1回だけ呼ぶ(fake_video, fake_speech):  # noqa: F811
    for url, body, calls, count in (
        ("/api/videos", {"script": SCRIPT}, fake_video, 1),
        ("/api/narrations", {"script": SPEECH}, fake_speech, len(SPEECH["lines"])),
    ):
        body = {**body, "request_id": uuid.uuid4().hex}
        first, second = client.post(url, json=body).json(), client.post(url, json=body).json()

        assert first["id"] == second["id"]
        wait(first)
        assert len(calls) == count


def test_読み上げは_行ごとの声の範囲と一緒に受け取れる(fake_speech):  # noqa: F811
    request_id = uuid.uuid4().hex
    script = {
        **SPEECH,
        "lines": [{"start_seconds": 0, "text": "一", "delivery": ""}, {"start_seconds": 0.5, "text": "二", "delivery": ""}],
    }
    job = wait(client.post("/api/narrations", json={"script": script, "request_id": request_id}).json())
    asset = job["asset"]
    client.patch(f"/api/assets/{asset['id']}", json={"title": "変えた名前"})
    restart()

    found = result(request_id)

    assert found["status"] == "done"
    assert found["asset"] == {**asset, "title": "変えた名前"}
    # 1行が1秒の声。2行目は、1行目の声の終わりのあとにずれる
    assert found["speech_lines"] == [
        {"start_seconds": 0, "end_seconds": 1},
        {"start_seconds": 1.15, "end_seconds": 2.15},
    ]


def test_頼んだ覚えのない番号は_何も無いと返す():
    assert result("0" * 32) == {"status": None, "video": None, "asset": None, "speech_lines": [], "error": None}
    assert client.get("/api/ai/requests/x").status_code == 422


# --- 声の無い動画 ---


def test_声の無い動画を頼むと_読み上げる文を渡さない():
    request = VideoRequest.model_validate({"script": SCRIPT, "voice_over": False, "subtitles": False})

    prompt = video_maker.build_user_prompt(request)

    assert "Voice-over" not in prompt
    assert f"Narrator: {video_maker.EXTERNAL_NARRATION}" in prompt
