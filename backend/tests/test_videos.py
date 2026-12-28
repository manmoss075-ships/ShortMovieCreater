"""動画APIの配線を、AIもAWSも呼ばずに確かめる。"""

import threading
import time

import pytest
from fastapi.testclient import TestClient

from app.agents import video_editor, video_maker
from app.api_keys import ApiKeyUnavailableError
from app.config import Settings
from app.llm import VideoGenerationError
from app.main import app
from app.schemas.video import Video, VideoEditRequest, VideoOrientation
from app.services import video as video_service
from app.services import video_job

client = TestClient(app)

FAKE_MP4 = b"fake mp4 bytes"
EDITED_MP4 = b"edited mp4 bytes"

def scene(seconds, narration, video_prompt, subtitle=None):
    return {
        "seconds": seconds,
        "scene_purpose": "development",
        "narration": narration,
        "subtitle": narration if subtitle is None else subtitle,
        "visual_description": "映像の描写",
        "subject": "被写体",
        "action": "動作",
        "environment": "環境",
        "camera": "カメラ",
        "visual_style": "スタイル",
        "video_prompt": video_prompt,
    }


def script(scenes, characters=None):
    return {
        "title": "朝5分のストレッチ",
        "theme": "朝のストレッチで体が軽くなる",
        "visual_style": "Bright natural light, realistic",
        "characters": characters or [],
        "scenes": scenes,
    }


SCRIPT = script(
    [
        scene(3, "朝、体が重くないですか？", "A person stretching on a bed", subtitle="朝、体が重い？"),
        scene(5, "首をゆっくり倒します。", "A person tilting their head on a chair"),
    ],
    characters=[{"name": "女性", "appearance": "灰色のスウェットを着た30代の女性"}],
)


def create_and_wait(body: dict) -> dict:
    """動画を依頼し、裏の作成が終わるまで待って、終わったジョブを返す。"""
    response = client.post("/api/videos", json=body)
    assert response.status_code == 202
    job = response.json()
    deadline = time.monotonic() + 5
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.01)
        job = client.get(f"/api/videos/jobs/{job['id']}").json()
    return job


@pytest.fixture(autouse=True)
def no_jobs():
    """ジョブの記録を、テストごとに空にする。"""
    video_job.runner.clear()
    yield
    video_job.runner.clear()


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


@pytest.fixture
def fake_edit(monkeypatch, fake_generate):
    """edit_video の代わり。受け取った引数と、もとの動画の中身を記録し、固定の中身を返す。"""
    calls = []

    def edit_video(source, prompt, *, aspect_ratio):
        calls.append({"source": source.read_bytes(), "prompt": prompt, "aspect_ratio": aspect_ratio})
        return EDITED_MP4

    monkeypatch.setattr(video_editor, "edit_video", edit_video)
    return calls


def wait(job: dict) -> dict:
    deadline = time.monotonic() + 5
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.01)
        job = client.get(f"/api/videos/jobs/{job['id']}").json()
    return job


def test_向きごとのサイズ():
    vertical, horizontal = VideoOrientation.VERTICAL, VideoOrientation.HORIZONTAL

    assert (vertical.aspect_ratio, vertical.width, vertical.height) == ("9:16", 1080, 1920)
    assert (horizontal.aspect_ratio, horizontal.width, horizontal.height) == ("16:9", 1920, 1080)


def test_動画を作って保存し取得できる(fake_generate, tmp_path):
    job = create_and_wait({"script": SCRIPT})

    assert job["status"] == "done"
    assert job["title"] == "朝5分のストレッチ"
    assert job["orientation"] == "vertical"
    assert job["error"] is None
    video = job["video"]
    assert video == {
        "id": video["id"],
        "url": f"/api/videos/{video['id']}/file",
        "orientation": "vertical",
        "aspect_ratio": "9:16",
        "width": 1080,
        "height": 1920,
        "duration_seconds": 8,
        "title": "朝5分のストレッチ",
        "kind": "ai",
        "created_at": video["created_at"],
        "project_id": None,
        "project_edited_at": None,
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
    job = create_and_wait({"script": SCRIPT, "orientation": orientation})

    assert job["video"]["aspect_ratio"] == aspect_ratio
    assert fake_generate[0]["aspect_ratio"] == aspect_ratio
    assert fake_generate[0]["duration_seconds"] == 8
    assert framing in fake_generate[0]["prompt"]


def test_依頼文は共通の方針の後ろに台本の時刻表が続く(fake_generate):
    create_and_wait({"script": SCRIPT, "language": "ja", "instructions": "暖色の朝の光で"})

    prompt = fake_generate[0]["prompt"]
    assert prompt.startswith(video_maker.SYSTEM_PROMPT)
    assert "Title: 朝5分のストレッチ" in prompt
    assert "Theme: 朝のストレッチで体が軽くなる" in prompt
    assert "Visual style: Bright natural light, realistic" in prompt
    assert "Language: Japanese" in prompt
    assert "# Characters\n- 女性: 灰色のスウェットを着た30代の女性\n\n# Timeline" in prompt
    assert (
        '[0-3s] Shot: A person stretching on a bed\nVoice-over (Japanese): "朝、体が重くないですか？"\nSubtitle: "朝、体が重い？"'
        in prompt
    )
    assert "[3-8s] Shot: A person tilting their head on a chair" in prompt
    assert prompt.endswith("# Additional instructions (these take priority)\n暖色の朝の光で\n")


def test_字幕なしなら字幕の文を時刻表に入れない(fake_generate):
    create_and_wait({"script": SCRIPT, "subtitles": False})

    assert "Subtitle:" not in fake_generate[0]["prompt"]


def test_人物の設定が無ければ項目を出さない(fake_generate):
    create_and_wait({"script": {**SCRIPT, "characters": []}})

    assert "# Characters" not in fake_generate[0]["prompt"]


def test_追加の指示が無ければ依頼文に項目を出さない(fake_generate):
    create_and_wait({"script": SCRIPT})

    assert "Additional instructions" not in fake_generate[0]["prompt"]


@pytest.mark.parametrize(("voice", "narrator"), [("female", "Female voice"), ("male", "Male voice")])
def test_選んだナレーターの声が依頼文に入る(fake_generate, voice, narrator):
    create_and_wait({"script": SCRIPT, "narrator_voice": voice})

    assert f"Narrator: {narrator}" in fake_generate[0]["prompt"]


@pytest.mark.parametrize(("subtitles", "setting"), [(True, "Subtitles: On."), (False, "Subtitles: Off.")])
def test_字幕の有無が依頼文に入る(fake_generate, subtitles, setting):
    create_and_wait({"script": SCRIPT, "subtitles": subtitles})

    assert setting in fake_generate[0]["prompt"]


def test_声と字幕を選ばなければ女性の声で字幕あり(fake_generate):
    create_and_wait({"script": SCRIPT})

    prompt = fake_generate[0]["prompt"]
    assert "Narrator: Female voice" in prompt
    assert "Subtitles: On." in prompt


def test_未対応の声は422(fake_generate):
    response = client.post("/api/videos", json={"script": SCRIPT, "narrator_voice": "robot"})

    assert response.status_code == 422
    assert fake_generate == []


def test_未対応の向きは422(fake_generate):
    response = client.post("/api/videos", json={"script": SCRIPT, "orientation": "square"})

    assert response.status_code == 422
    assert fake_generate == []
    assert client.get("/api/videos/jobs").json() == []


@pytest.mark.parametrize("seconds", [1, 20])
def test_作れない長さの台本は422(fake_generate, seconds):
    response = client.post("/api/videos", json={"script": script([scene(seconds, "a", "b")])})

    assert response.status_code == 422
    assert "3〜15秒" in response.json()["detail"][0]["msg"]
    assert fake_generate == []


def test_存在しない動画は404(fake_generate):
    assert client.get(f"/api/videos/{'0' * 32}/file").status_code == 404


def test_IDの形でないものはファイルを探さず404(fake_generate, tmp_path):
    (tmp_path / "secret.mp4").write_bytes(b"x")

    assert client.get("/api/videos/secret/file").status_code == 404
    assert video_service.find_video_file("../secret") is None


def test_依頼はすぐ返り作成中のジョブを一覧と個別で取得できる(fake_generate, monkeypatch):
    release = threading.Event()

    def generate_video(prompt, **kwargs):
        release.wait(5)
        return FAKE_MP4

    monkeypatch.setattr(video_maker, "generate_video", generate_video)

    response = client.post("/api/videos", json={"script": SCRIPT})
    try:
        assert response.status_code == 202
        job = response.json()
        assert job["status"] == "running"
        assert job["video"] is None
        assert client.get(f"/api/videos/jobs/{job['id']}").json()["status"] == "running"
        assert [j["id"] for j in client.get("/api/videos/jobs").json()] == [job["id"]]
    finally:
        release.set()

    deadline = time.monotonic() + 5
    while client.get(f"/api/videos/jobs/{job['id']}").json()["status"] == "running":
        assert time.monotonic() < deadline
        time.sleep(0.01)
    assert client.get(f"/api/videos/jobs/{job['id']}").json()["status"] == "done"


def test_ジョブの一覧は新しい順(fake_generate):
    first = create_and_wait({"script": SCRIPT})
    second = create_and_wait({"script": SCRIPT})

    assert [j["id"] for j in client.get("/api/videos/jobs").json()] == [second["id"], first["id"]]


def test_存在しないジョブは404(fake_generate):
    assert client.get("/api/videos/jobs/nothing").status_code == 404


def test_APIキーを取得できなければジョブが失敗し理由が入る(fake_generate, monkeypatch):
    def generate_video(prompt, **kwargs):
        raise ApiKeyUnavailableError("gemini のAPIキーがありません")

    monkeypatch.setattr(video_maker, "generate_video", generate_video)

    job = create_and_wait({"script": SCRIPT})

    assert job["status"] == "failed"
    assert job["video"] is None
    assert "APIキー" in job["error"]


def test_モデルが動画を返さなければジョブが失敗し理由が入る(fake_generate, monkeypatch, tmp_path):
    def generate_video(prompt, **kwargs):
        raise VideoGenerationError("動画生成モデルが動画を返しませんでした")

    monkeypatch.setattr(video_maker, "generate_video", generate_video)

    job = create_and_wait({"script": SCRIPT})

    assert job["status"] == "failed"
    assert "動画を返しませんでした" in job["error"]
    assert list(tmp_path.iterdir()) == []


def test_想定外の失敗は中身を見せず調べ方の場所を知らせる(fake_generate, monkeypatch):
    def generate_video(prompt, **kwargs):
        raise RuntimeError("内部の詳細")

    monkeypatch.setattr(video_maker, "generate_video", generate_video)

    job = create_and_wait({"script": SCRIPT})

    assert job["status"] == "failed"
    assert "内部の詳細" not in job["error"]
    assert "「設定」の「困ったとき」" in job["error"]
    assert "docker" not in job["error"]


def test_作った動画を指示のとおりに直し新しい動画として保存する(fake_edit, tmp_path):
    original = create_and_wait({"script": SCRIPT, "orientation": "horizontal"})
    source = original["video"]

    response = client.post(f"/api/videos/{source['id']}/edits", json={"instructions": "空を夕焼けにして"})

    assert response.status_code == 202
    assert response.json()["status"] == "running"
    job = wait(response.json())
    assert job["status"] == "done"
    assert job["title"] == "朝5分のストレッチ"
    assert job["source_video_id"] == source["id"]
    video = job["video"]
    assert video["id"] != source["id"]
    assert (video["orientation"], video["aspect_ratio"], video["duration_seconds"]) == ("horizontal", "16:9", 8)
    assert client.get(video["url"]).content == EDITED_MP4
    # もとの動画は残る
    assert client.get(source["url"]).content == FAKE_MP4

    assert fake_edit == [
        {"source": FAKE_MP4, "prompt": video_editor.build_prompt("空を夕焼けにして"), "aspect_ratio": "16:9"}
    ]
    assert fake_edit[0]["prompt"].startswith(video_editor.SYSTEM_PROMPT)
    assert fake_edit[0]["prompt"].endswith("# Requested change\n空を夕焼けにして\n")


def test_新しく作るジョブにはもとの動画が無い(fake_generate):
    assert create_and_wait({"script": SCRIPT})["source_video_id"] is None


def test_直した動画をさらに直せる(fake_edit):
    original = create_and_wait({"script": SCRIPT})
    first = wait(client.post(f"/api/videos/{original['video']['id']}/edits", json={"instructions": "明るく"}).json())

    second = wait(client.post(f"/api/videos/{first['video']['id']}/edits", json={"instructions": "もっと"}).json())

    assert second["status"] == "done"
    assert second["source_video_id"] == first["video"]["id"]
    assert fake_edit[1]["source"] == EDITED_MP4


def test_無い動画の修正は404(fake_edit):
    response = client.post(f"/api/videos/{'0' * 32}/edits", json={"instructions": "明るく"})

    assert response.status_code == 404
    assert fake_edit == []


@pytest.mark.parametrize("instructions", ["", "   "])
def test_指示が空の修正は422(fake_edit, instructions):
    original = create_and_wait({"script": SCRIPT})

    response = client.post(f"/api/videos/{original['video']['id']}/edits", json={"instructions": instructions})

    assert response.status_code == 422
    assert fake_edit == []


def test_もとの動画のファイルが消えていたら修正は404(fake_edit, tmp_path):
    original = create_and_wait({"script": SCRIPT})
    (tmp_path / f"{original['video']['id']}.mp4").unlink()

    response = client.post(f"/api/videos/{original['video']['id']}/edits", json={"instructions": "明るく"})

    assert response.status_code == 404
    assert "もとの動画が見つかりません" in response.json()["detail"]
    assert len(client.get("/api/videos/jobs").json()) == 1
    assert fake_edit == []


def test_修正を始めたあとにもとの動画が消えたら理由の分かるエラーになる(fake_edit, tmp_path):
    source = Video.model_validate(create_and_wait({"script": SCRIPT})["video"])
    (tmp_path / f"{source.id}.mp4").unlink()

    with pytest.raises(VideoGenerationError, match="見つかりません"):
        video_service.edit_video(source, VideoEditRequest(instructions="明るく"))

    assert fake_edit == []
