"""動画APIの配線を、AIもAWSも呼ばずに確かめる。"""

import pytest
from fastapi.testclient import TestClient

from app.agents import video_maker
from app.api_keys import ApiKeyUnavailableError
from app.config import Settings
from app.llm import VideoGenerationError
from app.main import app
from app.schemas.video import VideoOrientation
from app.services import video as video_service

client = TestClient(app)

FAKE_MP4 = b"fake mp4 bytes"

SCRIPT = {
    "title": "朝5分のストレッチ",
    "scenes": [
        {"narration": "朝、体が重くないですか？", "visual": "ベッドで伸びをする人", "seconds": 3},
        {"narration": "首をゆっくり倒します。", "visual": "椅子に座って首を倒す人", "seconds": 5},
    ],
}


@pytest.fixture
def fake_generate(monkeypatch, tmp_path):
    """generate_video の代わり。受け取った引数を記録し、固定の中身を返す。保存先は一時フォルダーにする。"""
    calls = []

    def generate_video(prompt, *, aspect_ratio, duration_seconds):
        calls.append({"prompt": prompt, "aspect_ratio": aspect_ratio, "duration_seconds": duration_seconds})
        return FAKE_MP4

    monkeypatch.setattr(video_maker, "generate_video", generate_video)
    settings = Settings(_env_file=None, video_dir=tmp_path)
    monkeypatch.setattr(video_service, "get_settings", lambda: settings)
    return calls


def test_向きごとのサイズ():
    vertical, horizontal = VideoOrientation.VERTICAL, VideoOrientation.HORIZONTAL

    assert (vertical.aspect_ratio, vertical.width, vertical.height) == ("9:16", 1080, 1920)
    assert (horizontal.aspect_ratio, horizontal.width, horizontal.height) == ("16:9", 1920, 1080)


def test_動画を作って保存し取得できる(fake_generate, tmp_path):
    response = client.post("/api/videos", json={"script": SCRIPT})

    assert response.status_code == 200
    video = response.json()
    assert video == {
        "id": video["id"],
        "url": f"/api/videos/{video['id']}/file",
        "orientation": "vertical",
        "aspect_ratio": "9:16",
        "width": 1080,
        "height": 1920,
        "duration_seconds": 8,
    }
    assert (tmp_path / f"{video['id']}.mp4").read_bytes() == FAKE_MP4

    file_response = client.get(video["url"])
    assert file_response.status_code == 200
    assert file_response.headers["content-type"] == "video/mp4"
    assert file_response.content == FAKE_MP4


@pytest.mark.parametrize(
    ("orientation", "aspect_ratio", "framing"),
    [("vertical", "9:16", "Vertical 9:16"), ("horizontal", "16:9", "Horizontal 16:9")],
)
def test_選んだ向きが縦横比と依頼文の両方に渡る(fake_generate, orientation, aspect_ratio, framing):
    response = client.post("/api/videos", json={"script": SCRIPT, "orientation": orientation})

    assert response.json()["aspect_ratio"] == aspect_ratio
    assert fake_generate[0]["aspect_ratio"] == aspect_ratio
    assert fake_generate[0]["duration_seconds"] == 8
    assert framing in fake_generate[0]["prompt"]


def test_依頼文は共通の方針の後ろに台本の時刻表が続く(fake_generate):
    client.post("/api/videos", json={"script": SCRIPT, "instructions": "暖色の朝の光で"})

    prompt = fake_generate[0]["prompt"]
    assert prompt.startswith(video_maker.SYSTEM_PROMPT)
    assert "Title: 朝5分のストレッチ" in prompt
    assert '[0-3s] Visual: ベッドで伸びをする人\nVoice-over (Japanese): "朝、体が重くないですか？"' in prompt
    assert "[3-8s] Visual: 椅子に座って首を倒す人" in prompt
    assert prompt.endswith("# Additional instructions (these take priority)\n暖色の朝の光で\n")


def test_追加の指示が無ければ依頼文に項目を出さない(fake_generate):
    client.post("/api/videos", json={"script": SCRIPT})

    assert "Additional instructions" not in fake_generate[0]["prompt"]


def test_未対応の向きは422(fake_generate):
    response = client.post("/api/videos", json={"script": SCRIPT, "orientation": "square"})

    assert response.status_code == 422
    assert fake_generate == []


@pytest.mark.parametrize("seconds", [1, 20])
def test_作れない長さの台本は422(fake_generate, seconds):
    script = {"title": "t", "scenes": [{"narration": "a", "visual": "b", "seconds": seconds}]}

    response = client.post("/api/videos", json={"script": script})

    assert response.status_code == 422
    assert "3〜15秒" in response.json()["detail"][0]["msg"]
    assert fake_generate == []


def test_存在しない動画は404(fake_generate):
    assert client.get(f"/api/videos/{'0' * 32}/file").status_code == 404


def test_IDの形でないものはファイルを探さず404(fake_generate, tmp_path):
    (tmp_path / "secret.mp4").write_bytes(b"x")

    assert client.get("/api/videos/secret/file").status_code == 404
    assert video_service.find_video_file("../secret") is None


def test_APIキーを取得できなければ503(fake_generate, monkeypatch):
    def generate_video(prompt, **kwargs):
        raise ApiKeyUnavailableError("gemini のAPIキーがありません")

    monkeypatch.setattr(video_maker, "generate_video", generate_video)

    response = client.post("/api/videos", json={"script": SCRIPT})

    assert response.status_code == 503
    assert "APIキー" in response.json()["detail"]


def test_モデルが動画を返さなければ502(fake_generate, monkeypatch, tmp_path):
    def generate_video(prompt, **kwargs):
        raise VideoGenerationError("動画生成モデルが動画を返しませんでした")

    monkeypatch.setattr(video_maker, "generate_video", generate_video)

    response = client.post("/api/videos", json={"script": SCRIPT})

    assert response.status_code == 502
    assert "動画を返しませんでした" in response.json()["detail"]
    assert list(tmp_path.iterdir()) == []
