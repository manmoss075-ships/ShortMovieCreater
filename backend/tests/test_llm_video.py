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

    def client(api_key, http_options):
        fake.http_options = http_options
        return SimpleNamespace(interactions=SimpleNamespace(create=create))

    monkeypatch.setattr(llm.genai, "Client", client)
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
            "timeout": 600,
        }
    ]


def test_動画が返らなければエラーにする(fake_client):
    fake_client.response = SimpleNamespace(status="failed", output_video=None)

    with pytest.raises(llm.VideoGenerationError, match="failed"):
        llm.generate_video("prompt", aspect_ratio="16:9", duration_seconds=8)


def test_時間切れは上限の秒数を添えたエラーにする(fake_client, monkeypatch):
    class ReadTimeout(Exception):
        pass

    def create(**kwargs):
        raise ReadTimeout("timed out")

    monkeypatch.setattr(
        llm.genai, "Client", lambda api_key, http_options: SimpleNamespace(interactions=SimpleNamespace(create=create))
    )

    with pytest.raises(llm.VideoGenerationError, match="600秒待っても"):
        llm.generate_video("prompt", aspect_ratio="9:16", duration_seconds=8)


def test_時間切れ以外の想定外のエラーはそのまま上げる(fake_client, monkeypatch):
    def create(**kwargs):
        raise RuntimeError("bug")

    monkeypatch.setattr(
        llm.genai, "Client", lambda api_key, http_options: SimpleNamespace(interactions=SimpleNamespace(create=create))
    )

    with pytest.raises(RuntimeError, match="bug"):
        llm.generate_video("prompt", aspect_ratio="9:16", duration_seconds=8)


def test_SDKに再試行させない(fake_client):
    fake_client.response = SimpleNamespace(
        status="completed", output_video=SimpleNamespace(data=base64.b64encode(b"mp4").decode())
    )

    llm.generate_video("prompt", aspect_ratio="9:16", duration_seconds=8)

    assert fake_client.http_options.retry_options.attempts == 1


class StatusError(Exception):
    """Interactions API が断られたときに出す例外の代わり（status_code と body を持つ）。"""

    def __init__(self, status_code, message):
        super().__init__(f"Error code: {status_code}")
        self.status_code = status_code
        self.body = {"error": {"message": message}}


def test_利用枠の上限は原因が分かるエラーにする(fake_client, monkeypatch):
    def create(**kwargs):
        raise StatusError(429, "Rate limit exceeded (limit: 0 requests per day on Free Tier).")

    monkeypatch.setattr(
        llm.genai, "Client", lambda api_key, http_options: SimpleNamespace(interactions=SimpleNamespace(create=create))
    )

    with pytest.raises(llm.VideoGenerationError, match="利用枠の上限.*Free Tier"):
        llm.generate_video("prompt", aspect_ratio="9:16", duration_seconds=8)


def test_そのほかの理由で断られたら状態コードを添えたエラーにする(fake_client, monkeypatch):
    def create(**kwargs):
        raise StatusError(400, "Invalid resolution.")

    monkeypatch.setattr(
        llm.genai, "Client", lambda api_key, http_options: SimpleNamespace(interactions=SimpleNamespace(create=create))
    )

    with pytest.raises(llm.VideoGenerationError, match="HTTP 400.*Invalid resolution"):
        llm.generate_video("prompt", aspect_ratio="9:16", duration_seconds=8)


@pytest.fixture
def fake_files(fake_client, monkeypatch):
    """ファイルのアップロードも持つ genai.Client の代わり。states は、状態を聞かれるたびに順に返す値。"""
    files = SimpleNamespace(uploaded=[], deleted=[], states=["ACTIVE"])

    def file():
        return SimpleNamespace(name="files/abc", uri="https://example/files/abc", state=files.states.pop(0))

    def upload(file, config):
        files.uploaded.append((file, config))
        return file_()

    file_ = file

    def create(**kwargs):
        fake_client.calls.append(kwargs)
        return fake_client.response

    monkeypatch.setattr(
        llm.genai,
        "Client",
        lambda api_key, http_options: SimpleNamespace(
            interactions=SimpleNamespace(create=create),
            files=SimpleNamespace(
                upload=upload, get=lambda name: file(), delete=lambda name: files.deleted.append(name)
            ),
        ),
    )
    monkeypatch.setattr(llm.time, "sleep", lambda seconds: None)
    return files


def test_修正はもとの動画をアップロードして指示と一緒に渡し終わったら消す(fake_client, fake_files, tmp_path):
    source = tmp_path / "source.mp4"
    source.write_bytes(b"old")
    fake_files.states = ["PROCESSING", "PROCESSING", "ACTIVE"]
    fake_client.response = SimpleNamespace(
        status="completed", output_video=SimpleNamespace(data=base64.b64encode(b"new").decode())
    )

    video = llm.edit_video(source, "prompt", aspect_ratio="9:16")

    assert video == b"new"
    assert fake_files.uploaded == [(source, {"mime_type": "video/mp4"})]
    assert fake_client.calls == [
        {
            "model": "gemini-omni-1.2-flash",
            "input": [
                {"type": "video", "uri": "https://example/files/abc", "mime_type": "video/mp4"},
                {"type": "text", "text": "prompt"},
            ],
            "response_format": {"type": "video", "aspect_ratio": "9:16", "resolution": "1080p"},
            "store": False,
            "timeout": 600,
        }
    ]
    assert fake_files.deleted == ["files/abc"]


def test_修正に失敗してもアップロードした動画は消す(fake_client, fake_files, tmp_path):
    source = tmp_path / "source.mp4"
    source.write_bytes(b"old")
    fake_client.response = SimpleNamespace(status="failed", output_video=None)

    with pytest.raises(llm.VideoGenerationError, match="failed"):
        llm.edit_video(source, "prompt", aspect_ratio="9:16")

    assert fake_files.deleted == ["files/abc"]


def test_もとの動画を読み込めなければエラーにする(fake_client, fake_files, tmp_path):
    source = tmp_path / "source.mp4"
    source.write_bytes(b"old")
    fake_files.states = ["PROCESSING", "FAILED"]

    with pytest.raises(llm.VideoGenerationError, match="読み込めませんでした（状態: FAILED）"):
        llm.edit_video(source, "prompt", aspect_ratio="9:16")

    assert fake_client.calls == []
