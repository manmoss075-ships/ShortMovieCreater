"""動画生成モデルの呼び出し方を、ネットワークに出ずに確かめる。"""

import base64
from types import SimpleNamespace

import pytest

from app import llm
from app.config import Settings


@pytest.fixture
def fake_client(monkeypatch):
    """genai.Client の代わり。interactions.create の引数を記録し、用意した応答を返す。"""
    fake = SimpleNamespace(calls=[], response=None)

    def create(**kwargs):
        fake.calls.append(kwargs)
        return fake.response

    monkeypatch.setattr(llm.genai, "Client", lambda api_key: SimpleNamespace(interactions=SimpleNamespace(create=create)))
    monkeypatch.setattr(llm, "get_api_key", lambda provider: "dummy")
    monkeypatch.setattr(llm, "get_settings", lambda: Settings(_env_file=None))
    return fake


def test_向きと長さをAPIの形式で渡し動画の中身を返す(fake_client):
    fake_client.response = SimpleNamespace(
        status="completed", output_video=SimpleNamespace(data=base64.b64encode(b"mp4").decode())
    )

    video = llm.generate_video("prompt", aspect_ratio="9:16", duration_seconds=8)

    assert video == b"mp4"
    assert fake_client.calls == [
        {
            "model": "gemini-omni-1.2-flash",
            "input": "prompt",
            "response_format": {"type": "video", "aspect_ratio": "9:16", "resolution": "1080p", "duration": "8s"},
            "store": False,
        }
    ]


def test_動画が返らなければエラーにする(fake_client):
    fake_client.response = SimpleNamespace(status="failed", output_video=None)

    with pytest.raises(llm.VideoGenerationError, match="failed"):
        llm.generate_video("prompt", aspect_ratio="16:9", duration_seconds=8)
