"""ナレーション（台本をAIに書かせ、音声合成で音声にし、AI動画に重ねる）を、AIもAWSも呼ばずに確かめる。

音声を並べる・動画に重ねるのには本物の ffmpeg を使う。
"""

import math
import struct
import subprocess
import time
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from langchain_core.runnables import RunnableLambda

from app import media
from app.agents import narration_writer, video_maker
from app.config import Settings
from app.llm import Speech, SpeechGenerationError
from app.main import app
from app.schemas.narration import NarrationScript
from app.services import asset as asset_service
from app.services import narration as narration_service
from app.services import video as video_service
from app.services import video_job
from tests.test_layout import loudness

client = TestClient(app)

# 無音とみなす大きさ（dB）と、鳴っているとみなす大きさ
SILENT_DB = -60
SOUNDING_DB = -40
SPEECH_RATE = 24000

SCRIPT = {
    "title": "朝のストレッチ",
    "voice_style": "A calm, warm female narrator",
    "lines": [
        {"start_seconds": 2, "text": "首をゆっくり倒します。", "delivery": "gentle"},
        {"start_seconds": 0, "text": "朝、体が重くないですか？", "delivery": "curious"},
    ],
}


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """動画と素材の置き場を一時フォルダーにし、ジョブの記録を空にする。"""
    settings = Settings(_env_file=None, asset_dir=tmp_path / "assets", video_dir=tmp_path / "videos")
    monkeypatch.setattr(video_service, "get_settings", lambda: settings)
    monkeypatch.setattr(asset_service, "get_settings", lambda: settings)
    narration_service.runner.clear()
    video_job.runner.clear()
    yield settings
    narration_service.runner.clear()
    video_job.runner.clear()


def tone(seconds: float, frequency: int = 440) -> bytes:
    """符号付き16ビット・モノラルの PCM で、seconds 秒の正弦波。"""
    count = round(SPEECH_RATE * seconds)
    return b"".join(
        struct.pack("<h", round(12000 * math.sin(2 * math.pi * frequency * i / SPEECH_RATE))) for i in range(count)
    )


@pytest.fixture
def fake_speech(monkeypatch):
    """synthesize_speech の代わり。受け取った引数を記録し、1秒の音を返す。"""
    calls = []

    def synthesize_speech(text, *, voice, style):
        calls.append({"text": text, "voice": voice, "style": style})
        return Speech(pcm=tone(1), rate=SPEECH_RATE)

    monkeypatch.setattr(narration_service, "synthesize_speech", synthesize_speech)
    return calls


class FakeChatModel:
    """get_chat_model の代わり。受け取った入力を記録し、固定のナレーションの台本を返す。"""

    def __init__(self):
        self.calls = []

    def with_structured_output(self, schema, **kwargs):
        assert schema is NarrationScript

        def respond(messages):
            self.calls.append(messages)
            return NarrationScript.model_validate(SCRIPT)

        return RunnableLambda(respond)


@pytest.fixture
def fake_model(monkeypatch):
    fake = FakeChatModel()
    monkeypatch.setattr(narration_writer, "get_chat_model", lambda provider=None: fake)
    return fake


def wait(job: dict) -> dict:
    """ジョブが終わるまで待って、終わったジョブを返す。"""
    deadline = time.monotonic() + 30
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.02)
        job = next(item for item in client.get("/api/jobs").json() if item["id"] == job["id"])
    return job


def asset_path(settings: Settings, asset_id: str) -> Path:
    return next(settings.asset_dir.glob(f"{asset_id}.*"))


# --- ナレーションの台本 ---


def test_ナレーションの台本を作り_行は時刻の順にして返す(fake_model):
    response = client.post("/api/narrations/scripts", json={"theme": "朝のストレッチ", "duration_seconds": 10, "language": "ja"})

    assert response.status_code == 200
    assert [line["start_seconds"] for line in response.json()["lines"]] == [0, 2]
    (system_role, system_prompt), (_, prompt) = fake_model.calls[0]
    assert (system_role, system_prompt) == ("system", narration_writer.SYSTEM_PROMPT)
    assert prompt == "次の条件でナレーションの台本を書いてください。\n\nテーマ: 朝のストレッチ\n長さ: 10秒\n言語: 日本語\n"


def test_もとにする台本があれば_場面の時刻とナレーションを依頼文に入れ_長さは台本の合計(fake_model):
    scene = {
        "seconds": 3,
        "scene_purpose": "hook",
        "narration": "朝、体が重くないですか？",
        "subtitle": "朝、体が重くないですか？",
        "visual_description": "ベッドの上で伸びをする女性",
        "subject": "女性",
        "action": "伸びをする",
        "environment": "寝室",
        "camera": "固定",
        "visual_style": "明るい",
        "video_prompt": "A woman stretches on a bed.",
    }
    scenario = {"title": "朝5分", "theme": "朝のストレッチ", "visual_style": "明るい", "characters": [], "scenes": [scene, {**scene, "seconds": 4.5}]}

    response = client.post("/api/narrations/scripts", json={"scenario": scenario, "duration_seconds": 60})

    assert response.status_code == 200
    prompt = fake_model.calls[0][1][1]
    assert "テーマ: 朝のストレッチ\n長さ: 8秒\n" in prompt
    assert "[0-3s] 映像: ベッドの上で伸びをする女性\nナレーション: 朝、体が重くないですか？" in prompt
    assert "[3-7.5s] 映像:" in prompt


def test_テーマももとにする台本も無ければ422(fake_model):
    response = client.post("/api/narrations/scripts", json={"theme": "  "})

    assert response.status_code == 422
    assert "テーマを入れるか" in response.text


# --- ナレーションの音声 ---


def test_行ごとに音声を作り_時刻に並べて音声の素材にする(storage, fake_speech):
    response = client.post("/api/narrations", json={"script": SCRIPT, "voice": "puck"})
    assert response.status_code == 202
    job = wait(response.json())

    assert job["status"] == "done", job["error"]
    assert (job["kind"], job["title"], job["voice"], job["line_count"]) == ("narration", "朝のストレッチ", "puck", 2)
    # 時刻の順に、Gemini の声の名前で、全体の調子と行の読み方を合わせて頼む
    assert [call["text"] for call in fake_speech] == ["朝、体が重くないですか？", "首をゆっくり倒します。"]
    assert {call["voice"] for call in fake_speech} == {"Puck"}
    assert fake_speech[0]["style"] == "A calm, warm female narrator curious"

    asset = job["asset"]
    assert (asset["kind"], asset["title"], asset["filename"]) == ("audio", "朝のストレッチ", "朝のストレッチ.mp3")
    path = asset_path(storage, asset["id"])
    # 0〜1秒と2〜3秒に音があり、間は無音
    assert media.audio_seconds(path) == pytest.approx(3, abs=0.1)
    assert loudness(path, 0.2, 0.6) > SOUNDING_DB
    assert loudness(path, 1.3, 0.5) < SILENT_DB
    assert loudness(path, 2.2, 0.6) > SOUNDING_DB


def test_前の行と重なる行は_前の行の終わりのあとにずらす(storage, fake_speech):
    script = {**SCRIPT, "lines": [{"start_seconds": 0, "text": "一", "delivery": ""}, {"start_seconds": 0.5, "text": "二", "delivery": ""}]}

    job = wait(client.post("/api/narrations", json={"script": script}).json())

    assert job["status"] == "done", job["error"]
    path = asset_path(storage, job["asset"]["id"])
    # 2行目は 1.15秒目から1秒
    assert media.audio_seconds(path) == pytest.approx(2.15, abs=0.1)


def test_音声合成に断られたら失敗にして理由を見せる(monkeypatch):
    def synthesize_speech(text, *, voice, style):
        raise SpeechGenerationError("音声合成モデルの呼び出しに失敗しました（HTTP 400）: blocked")

    monkeypatch.setattr(narration_service, "synthesize_speech", synthesize_speech)

    job = wait(client.post("/api/narrations", json={"script": SCRIPT}).json())

    assert job["status"] == "failed"
    assert job["error"] == "音声合成モデルの呼び出しに失敗しました（HTTP 400）: blocked"


@pytest.mark.parametrize(
    "changes",
    [
        {"lines": [{"start_seconds": 0, "text": "  ", "delivery": ""}]},
        {"lines": []},
        {"lines": [{"start_seconds": -1, "text": "あ", "delivery": ""}]},
    ],
)
def test_おかしな台本は422(fake_speech, changes):
    response = client.post("/api/narrations", json={"script": {**SCRIPT, **changes}})

    assert response.status_code == 422


# --- AI動画に重ねる ---


def mp4_bytes(tmp_path: Path, seconds: float) -> bytes:
    """ffmpeg で作った、低い音（220Hz）の入った単色の動画の中身。"""
    path = tmp_path / f"{uuid.uuid4().hex}.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:size=160x284:rate=10"]
        + ["-f", "lavfi", "-i", "sine=frequency=220", "-t", f"{seconds:g}", "-pix_fmt", "yuv420p"]
        + ["-c:v", "libx264", "-c:a", "aac", str(path)],
        check=True,
    )
    return path.read_bytes()


def audio_asset(settings: Settings, seconds: float) -> str:
    asset_id = uuid.uuid4().hex
    settings.asset_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=880", "-t", f"{seconds:g}"]
        + [str(settings.asset_dir / f"{asset_id}.mp3")],
        check=True,
    )
    return asset_id


VIDEO_SCRIPT = {
    "title": "朝5分",
    "theme": "朝のストレッチ",
    "visual_style": "明るい",
    "characters": [],
    "scenes": [
        {
            "seconds": 3,
            "scene_purpose": "hook",
            "narration": "朝、体が重くないですか？",
            "subtitle": "朝、体が重い？",
            "visual_description": "映像",
            "subject": "女性",
            "action": "伸びをする",
            "environment": "寝室",
            "camera": "固定",
            "visual_style": "明るい",
            "video_prompt": "A woman stretches on a bed.",
        }
    ],
}


@pytest.fixture
def fake_generate(monkeypatch, tmp_path):
    """generate_video の代わり。受け取った依頼文を記録し、ffmpeg で作った3秒の動画を返す。"""
    prompts = []
    content = mp4_bytes(tmp_path, 3)

    def generate_video(prompt, *, aspect_ratio, duration_seconds):
        prompts.append(prompt)
        return content

    monkeypatch.setattr(video_maker, "generate_video", generate_video)
    return prompts


def test_ナレーションの音声を選ぶと_AIには読み上げさせず_できた動画に重ねる(storage, fake_generate):
    narration_id = audio_asset(storage, 2)

    response = client.post("/api/videos", json={"script": VIDEO_SCRIPT, "narration_asset_id": narration_id})
    assert response.status_code == 202
    job = wait(response.json())

    assert job["status"] == "done", job["error"]
    assert job["narration_asset_id"] == narration_id
    prompt = fake_generate[0]
    assert f"Narrator: {video_maker.EXTERNAL_NARRATION}" in prompt
    assert "Voice-over" not in prompt
    # 字幕は今までどおり場面ごとに出す
    assert 'Subtitle: "朝、体が重い？"' in prompt

    path = storage.video_dir / f"{job['video']['id']}.mp4"
    # 長さはAIが作った動画のまま。ナレーション（2秒）の後ろも、もとの動画の音が残る
    assert media.video_seconds(path) == pytest.approx(3, abs=0.15)
    assert loudness(path, 0.5, 1) > SOUNDING_DB
    assert loudness(path, 2.3, 0.4) > SOUNDING_DB


def test_ナレーションの音声が無ければAIに頼む前に400(storage, fake_generate):
    response = client.post("/api/videos", json={"script": VIDEO_SCRIPT, "narration_asset_id": "a" * 32})

    assert response.status_code == 400
    assert "重ねる音声が見つかりません" in response.json()["detail"]
    assert fake_generate == []


def test_ナレーションの音声を選ばなければ今までどおりAIが読み上げる(storage, fake_generate):
    job = wait(client.post("/api/videos", json={"script": VIDEO_SCRIPT}).json())

    assert job["status"] == "done", job["error"]
    assert job["narration_asset_id"] is None
    assert 'Voice-over (' in fake_generate[0]
    assert '"朝、体が重くないですか？"' in fake_generate[0]
