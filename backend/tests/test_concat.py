"""作ってある動画や素材の画像・動画を1本につなげ、音声を重ねる機能を確かめる。AIは使わない機能なので、差し替えるものは無い。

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
from app.services import asset as asset_service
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
    monkeypatch.setattr(asset_service, "get_settings", lambda: settings)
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


def saved_asset(settings: Settings, name: str, *args: str) -> str:
    """ffmpeg で作ったファイルを、素材として置く（拡張子で種類が決まる）。素材のIDを返す。"""
    asset_id = uuid.uuid4().hex
    settings.asset_dir.mkdir(parents=True, exist_ok=True)
    path = settings.asset_dir / f"{asset_id}{Path(name).suffix}"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", *args, str(path)], check=True)
    return asset_id


def image_asset(settings: Settings, size: str, color: str) -> str:
    return saved_asset(settings, "x.png", "-i", f"color=c={color}:size={size}", "-frames:v", "1")


def audio_asset(settings: Settings, seconds: float, frequency: int = 440) -> str:
    return saved_asset(settings, "x.mp3", "-i", f"sine=frequency={frequency}", "-t", f"{seconds:g}")


def loudness(path: Path, start: float, seconds: float) -> float:
    """動画の音の、start 秒目から seconds 秒間の大きさ（dB）。無音なら -91 くらい。"""
    output = subprocess.run(
        ["ffmpeg", "-v", "info", "-ss", f"{start}", "-t", f"{seconds}", "-i", str(path), "-vn"]
        + ["-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        check=True,
    ).stderr.decode()
    line = next(line for line in output.splitlines() if "mean_volume" in line)
    return float(line.split("mean_volume:")[1].split()[0])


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
    assert job["clip_count"] == 2
    assert job["audio_asset_id"] is None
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


@pytest.mark.parametrize("count", [0, 21])
def test_つなげる本数は1から20本まで(storage, count):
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

    def slow_concat(clips, destination, *, canvas, transition, audio, cancel):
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


# ---- 素材の画像・動画と、重ねる音声


def test_画像は指定した秒数だけ出し_素材の動画ともつなげられる(storage):
    image = image_asset(storage, "120x200", RED)
    clip = saved_asset(storage, "x.mp4", "-i", "color=c=#0000FF:size=108x192:rate=10", "-t", "1", "-pix_fmt", "yuv420p")
    video = saved_video(storage, "108x192", "#00FF00", 1)

    job = concat_and_wait(
        {"clips": [{"asset_id": image, "image_seconds": 2}, {"asset_id": clip}, {"video_id": video}]}
    )

    assert job["status"] == "done", job
    assert job["clip_count"] == 3
    # 作ってある動画のIDだけを残す
    assert job["source_video_ids"] == [video]
    path = output_path(storage, job)
    assert media.video_size(path) == (1080, 1920)
    assert media.video_seconds(path) == pytest.approx(4, abs=0.2)
    assert near(frame(path, 1).getpixel((540, 960)), RED)
    assert near(frame(path, 2.5).getpixel((540, 960)), BLUE)
    assert near(frame(path, 3.5).getpixel((540, 960)), "#00FF00")
    # 画像には音が無いので、無音で埋める
    assert set(media.stream_starts(path)) == {"video", "audio"}


def test_画像1枚と音声だけでも動画にできる(storage):
    image = image_asset(storage, "200x120", BLUE)
    audio = audio_asset(storage, 5)

    job = concat_and_wait({"clips": [{"asset_id": image, "image_seconds": 3}], "audio": {"asset_id": audio}})

    assert job["status"] == "done", job
    assert job["audio_asset_id"] == audio
    path = output_path(storage, job)
    # 横長の画像なら横型。長さは画像の秒数に合わせ、音声は切る
    assert media.video_size(path) == (1920, 1080)
    assert media.video_seconds(path) == pytest.approx(3, abs=0.2)
    assert media.audio_seconds(path) == pytest.approx(3, abs=0.2)
    assert loudness(path, 0.5, 1) > -40


def test_音声を重ねると_もとの音を残すか消すかを選べる(storage):
    silent = saved_video(storage, "108x192", RED, 2, audio=False)
    audio = audio_asset(storage, 5)

    mixed = output_path(storage, concat_and_wait({"video_ids": [silent], "audio": {"asset_id": audio}}))
    muted = output_path(
        storage, concat_and_wait({"video_ids": [silent], "audio": {"asset_id": audio, "volume": 0}})
    )

    # もとの動画は無音なので、聞こえるのは重ねた音声
    assert loudness(mixed, 0.2, 1) > -40
    # 音量を 0 にすれば無音
    assert loudness(muted, 0.2, 1) < -80

    sound = saved_video(storage, "108x192", RED, 2)
    replaced = output_path(
        storage,
        concat_and_wait({"video_ids": [sound], "audio": {"asset_id": audio, "volume": 0, "keep_original": False}}),
    )
    # もとの音を消して、音量 0 の音声だけにしたので無音
    assert loudness(replaced, 0.2, 1) < -80


def test_短い音声は繰り返すこともできる(storage):
    video = saved_video(storage, "108x192", RED, 4, audio=False)
    audio = audio_asset(storage, 1)

    once = output_path(storage, concat_and_wait({"video_ids": [video], "audio": {"asset_id": audio}}))
    looped = output_path(storage, concat_and_wait({"video_ids": [video], "audio": {"asset_id": audio, "loop": True}}))

    # 繰り返さなければ、音声が終わったあとは無音
    assert loudness(once, 2, 1) < -80
    assert loudness(looped, 2, 1) > -40
    assert media.audio_seconds(looped) == pytest.approx(4, abs=0.2)


def test_つなぎ目の効果と音声を一緒に使える(storage):
    first = image_asset(storage, "108x192", RED)
    second = image_asset(storage, "108x192", BLUE)
    audio = audio_asset(storage, 10)

    job = concat_and_wait(
        {
            "clips": [{"asset_id": first, "image_seconds": 2}, {"asset_id": second, "image_seconds": 2}],
            "transition": "fade",
            "audio": {"asset_id": audio},
        }
    )

    path = output_path(storage, job)
    assert media.video_seconds(path) == pytest.approx(3.5, abs=0.2)
    assert media.audio_seconds(path) == pytest.approx(3.5, abs=0.2)


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"clips": [{"asset_id": "0" * 32}]}, "1本目の素材が見つかりません"),
        ({"clips": [{"asset_id": "AUDIO"}]}, "1本目は音声なので"),
        ({"clips": [{"asset_id": "IMAGE"}], "audio": {"asset_id": "0" * 32}}, "重ねる音声が見つかりません"),
        ({"clips": [{"asset_id": "IMAGE"}], "audio": {"asset_id": "IMAGE"}}, "重ねる音声を読み込めませんでした"),
    ],
)
def test_使えない素材なら_ジョブにせず理由を返す(storage, body, message):
    ids = {"AUDIO": audio_asset(storage, 1), "IMAGE": image_asset(storage, "108x192", RED)}

    def fill(value):
        if isinstance(value, dict):
            return {key: fill(item) for key, item in value.items()}
        if isinstance(value, list):
            return [fill(item) for item in value]
        return ids.get(value, value) if isinstance(value, str) else value

    response = client.post("/api/videos/concat", json=fill(body))

    assert response.status_code == 400
    assert response.json()["detail"].startswith(message)
    assert client.get("/api/jobs").json() == []


@pytest.mark.parametrize(
    "clip",
    [{}, {"video_id": "0" * 32, "asset_id": "0" * 32}, {"asset_id": "0" * 32, "image_seconds": 0.1}],
)
def test_並びの1本の指定が正しくなければ422(storage, clip):
    assert client.post("/api/videos/concat", json={"clips": [clip]}).status_code == 422


def test_clipsとvideo_idsは一緒に使えない(storage):
    video = saved_video(storage, "108x192", RED, 1)

    response = client.post("/api/videos/concat", json={"clips": [{"video_id": video}], "video_ids": [video]})

    assert response.status_code == 422
