"""作ってある動画を1本につなげる機能を確かめる。AIは使わない機能なので、差し替えるものは無い。

つなげるのには本物の ffmpeg を使う。
"""

import subprocess
import time
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import media
from app.config import Settings
from app.main import app
from app.services import concat_video
from app.services import video as video_service
from tests.test_layout import frame, near

client = TestClient(app)

RED, BLUE = "#FF0000", "#0000FF"


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """動画の置き場を一時フォルダーにし、ジョブの記録を空にする。"""
    settings = Settings(_env_file=None, asset_dir=tmp_path / "assets", video_dir=tmp_path / "videos")
    monkeypatch.setattr(video_service, "get_settings", lambda: settings)
    concat_video.runner.clear()
    yield settings
    concat_video.runner.clear()


def saved_video(settings: Settings, size: str, color: str, seconds: float = 1, *, audio: bool = True) -> str:
    """ffmpeg で単色の動画を作り、作ってある動画として置く。動画のIDを返す。"""
    video_id = uuid.uuid4().hex
    settings.video_dir.mkdir(parents=True, exist_ok=True)
    sound = ["-f", "lavfi", "-i", "sine=frequency=440", "-c:a", "aac"] if audio else []
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={color}:size={size}:rate=10", *sound]
        + ["-t", f"{seconds:g}", "-pix_fmt", "yuv420p", "-c:v", "libx264", str(settings.video_dir / f"{video_id}.mp4")],
        check=True,
    )
    return video_id


def concat_and_wait(body: dict) -> dict:
    response = client.post("/api/videos/concat", json=body)
    assert response.status_code == 202, response.text
    job = response.json()
    deadline = time.monotonic() + 60
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.05)
        job = client.get(f"/api/videos/concat/jobs/{job['id']}").json()
    return job


def output_path(settings: Settings, job: dict) -> Path:
    return settings.video_dir / f"{job['video']['id']}.mp4"


def test_並べた順に1本につなげ_1本目の向きの大きさにする(storage):
    first = saved_video(storage, "108x192", RED, 1)
    second = saved_video(storage, "108x192", BLUE, 2)

    job = concat_and_wait({"video_ids": [first, second]})

    assert job["status"] == "done", job
    assert job["kind"] == "concat"
    assert job["source_video_ids"] == [first, second]
    assert job["title"] == "つなげた動画（2本）"
    assert job["video"]["orientation"] == "vertical"
    path = output_path(storage, job)
    assert media.video_size(path) == (1080, 1920)
    assert media.video_seconds(path) == pytest.approx(3, abs=0.2)
    # 1本目の赤のあとに、2本目の青が来る
    assert near(frame(path, 0.5).getpixel((540, 960)), RED)
    assert near(frame(path, 2).getpixel((540, 960)), BLUE)
    # もとの動画は残る
    assert (storage.video_dir / f"{first}.mp4").is_file()


def test_向きの違う動画は縦横比を保って収め_余りを黒で埋める(storage):
    vertical = saved_video(storage, "108x192", RED, 1)
    horizontal = saved_video(storage, "192x108", BLUE, 1)

    job = concat_and_wait({"video_ids": [vertical, horizontal], "title": "まとめ"})

    assert job["status"] == "done", job
    assert job["title"] == "まとめ"
    image = frame(output_path(storage, job), 1.5)
    assert image.size == (1080, 1920)
    # 横長の動画は幅いっぱいで真ん中に置かれ、上下は黒
    assert near(image.getpixel((540, 960)), BLUE)
    assert near(image.getpixel((540, 100)), "#000000")
    assert near(image.getpixel((540, 1820)), "#000000")


def test_1本目が横長なら横型にする(storage):
    horizontal = saved_video(storage, "192x108", BLUE, 1)
    vertical = saved_video(storage, "108x192", RED, 1)

    job = concat_and_wait({"video_ids": [horizontal, vertical]})

    assert job["video"]["orientation"] == "horizontal"
    assert media.video_size(output_path(storage, job)) == (1920, 1080)


def test_音声の無い動画は無音にして_音声と映像の長さをそろえる(storage):
    silent = saved_video(storage, "108x192", RED, 1, audio=False)
    with_sound = saved_video(storage, "108x192", BLUE, 1)

    job = concat_and_wait({"video_ids": [silent, with_sound]})

    assert job["status"] == "done", job
    path = output_path(storage, job)
    starts = media.stream_starts(path)
    assert set(starts) == {"video", "audio"}
    audio_seconds = float(
        subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration", "-of", "csv=p=0"]
            + [str(path)],
            capture_output=True,
            check=True,
        ).stdout.decode()
    )
    assert audio_seconds == pytest.approx(media.video_seconds(path), abs=0.2)


def test_同じ動画を2回つなげてもよい(storage):
    video = saved_video(storage, "108x192", RED, 1)

    job = concat_and_wait({"video_ids": [video, video]})

    assert job["status"] == "done", job
    assert media.video_seconds(output_path(storage, job)) == pytest.approx(2, abs=0.2)


@pytest.mark.parametrize(
    ("transition", "overlap"),
    [
        ("fade", 0.5),
        ("fade_black", 0.6),
        ("fade_white", 0.6),
        ("slide_left", 0.4),
        ("slide_right", 0.4),
        ("slide_up", 0.4),
        ("slide_down", 0.4),
        ("whip_pan", 0.3),
        ("glitch", 0.3),
    ],
)
def test_つなぎ目の効果を選ぶと_重ねた分だけ短くなり_前後の動画は残る(storage, transition, overlap):
    first = saved_video(storage, "108x192", RED, 2)
    second = saved_video(storage, "108x192", BLUE, 2)
    third = saved_video(storage, "108x192", RED, 2, audio=False)

    job = concat_and_wait({"video_ids": [first, second, third], "transition": transition})

    assert job["status"] == "done", job
    assert job["transition"] == transition
    path = output_path(storage, job)
    # つなぎ目2か所で overlap 秒ずつ重なる
    assert media.video_seconds(path) == pytest.approx(6 - overlap * 2, abs=0.2)
    assert near(frame(path, 0.5).getpixel((540, 960)), RED)
    assert near(frame(path, 3 - overlap).getpixel((540, 960)), BLUE)
    assert near(frame(path, 6 - overlap * 2 - 0.3).getpixel((540, 960)), RED)


def test_フェードではつなぎ目で前後の動画が混ざる(storage):
    first = saved_video(storage, "108x192", RED, 2)
    second = saved_video(storage, "108x192", BLUE, 2)

    job = concat_and_wait({"video_ids": [first, second], "transition": "fade"})

    # 切り替えの真ん中（1.5〜2.0秒の間）では、赤と青が半々に混ざる
    red, _, blue = frame(output_path(storage, job), 1.75).getpixel((540, 960))[:3]
    assert 60 < red < 200 and 60 < blue < 200


def test_効果を指定しなければカットでつなぐ(storage):
    first = saved_video(storage, "108x192", RED, 1)
    second = saved_video(storage, "108x192", BLUE, 1)

    job = concat_and_wait({"video_ids": [first, second]})

    assert job["transition"] == "none"
    assert media.video_seconds(output_path(storage, job)) == pytest.approx(2, abs=0.2)


def test_知らない効果は受け付けない(storage):
    video = saved_video(storage, "108x192", RED, 1)

    response = client.post("/api/videos/concat", json={"video_ids": [video, video], "transition": "spin"})

    assert response.status_code == 422


def test_見つからない動画があれば_ジョブにせず理由を返す(storage):
    video = saved_video(storage, "108x192", RED, 1)

    response = client.post("/api/videos/concat", json={"video_ids": [video, uuid.uuid4().hex]})

    assert response.status_code == 400
    assert response.json()["detail"].startswith("2本目の動画が見つかりません")
    assert client.get("/api/jobs").json() == []


@pytest.mark.parametrize("count", [0, 1, 21])
def test_つなげる本数は2から20本まで(storage, count):
    video = saved_video(storage, "108x192", RED, 1)

    response = client.post("/api/videos/concat", json={"video_ids": [video] * count})

    assert response.status_code == 422


def test_タスクの一覧に出て_削除できる(storage):
    first = saved_video(storage, "108x192", RED, 1)
    second = saved_video(storage, "108x192", BLUE, 1)
    job = concat_and_wait({"video_ids": [first, second]})

    jobs = client.get("/api/jobs").json()
    assert [(j["id"], j["kind"]) for j in jobs] == [(job["id"], "concat")]

    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204
    assert client.get("/api/jobs").json() == []
    # できた動画のファイルは残る
    assert output_path(storage, job).is_file()


def test_実行中に取り消すと止まり_動画を保存しない(monkeypatch, storage):
    first = saved_video(storage, "108x192", RED, 1)
    second = saved_video(storage, "108x192", BLUE, 1)
    started = []

    def slow_concat(sources, destination, *, canvas, transition, cancel):
        started.append(True)
        assert cancel.wait(10), "取り消しの合図が来ない"
        raise media.MediaError("ffmpeg を取り消しました")

    monkeypatch.setattr(media, "concat_videos", slow_concat)
    job = client.post("/api/videos/concat", json={"video_ids": [first, second]}).json()
    deadline = time.monotonic() + 10
    while not started:
        assert time.monotonic() < deadline
        time.sleep(0.02)

    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204

    time.sleep(0.3)
    assert client.get("/api/jobs").json() == []
    assert sorted(path.stem for path in storage.video_dir.iterdir()) == sorted([first, second])
