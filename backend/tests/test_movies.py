"""Movie の画面のタイムラインから、1本の動画を作る機能を確かめる。AIは使わない機能なので、差し替えるものは無い。

作るのには本物の ffmpeg を使う。
"""

import subprocess
import time
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image, ImageChops

from app import layout, media
from app.config import Settings
from app.main import app
from app.schemas.layout import LayoutRequest
from app.schemas.movie import MovieRequest
from app.services import asset as asset_service
from app.services import layout_styles, layout_video, movie
from app.services import video as video_service
from tests.test_layout import compose_and_wait, frame, loudness, near, rotated_video

client = TestClient(app)

RED, GREEN, BLUE = "#FF0000", "#00FF00", "#0000FF"
# 無音とみなす大きさ（dB）と、鳴っているとみなす大きさ
SILENT_DB = -60
SOUNDING_DB = -40


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """動画と素材の置き場を一時フォルダーにし、ジョブの記録を空にする。"""
    settings = Settings(
        _env_file=None,
        asset_dir=tmp_path / "assets",
        video_dir=tmp_path / "videos",
        # ずっと出す文字は、配っている layout.toml の見た目で確かめる
        layout_file=Path(layout.__file__).parents[1] / "layout.toml",
        layout_styles_file=tmp_path / "layout_styles.json",
    )
    for module in (asset_service, video_service, layout_styles, layout_video):
        monkeypatch.setattr(module, "get_settings", lambda: settings)
    movie.runner.clear()
    layout_video.runner.clear()
    yield settings
    movie.runner.clear()
    layout_video.runner.clear()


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


def output_path(settings: Settings, job: dict) -> Path:
    return settings.video_dir / f"{job['video']['id']}.mp4"


def red_then_blue_video(settings: Settings) -> str:
    """はじめの1秒が赤、次の1秒が青の、音の無い横長の動画を、作ってある動画として置く。動画のIDを返す。"""
    video_id = uuid.uuid4().hex
    settings.video_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-filter_complex"]
        + [
            f"color=c={RED}:size=192x108:rate=10:d=1[r];color=c={BLUE}:size=192x108:rate=10:d=1[b];[r][b]concat=n=2:v=1[v]",
            "-map",
            "[v]",
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            str(settings.video_dir / f"{video_id}.mp4"),
        ],
        check=True,
    )
    return video_id


def make_and_wait(body: dict) -> dict:
    response = client.post("/api/movies", json=body)
    assert response.status_code == 202, response.text
    job = response.json()
    deadline = time.monotonic() + 60
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.05)
        job = client.get(f"/api/movies/jobs/{job['id']}").json()
    return job


def test_動画は使う範囲だけを切り出し_画像は決めた長さだけ出して_並びの順につなげる(storage):
    video = red_then_blue_video(storage)
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [
                # 動画の1秒目から1秒（青のところ）だけ使う
                {"video_id": video, "start_seconds": 1, "seconds": 1},
                {"asset_id": image, "seconds": 1.5},
            ]
        }
    )

    assert job["status"] == "done", job
    assert job["kind"] == "movie"
    assert job["title"] == "Movie（2本）"
    assert job["video_clip_count"] == 2
    assert job["audio_clip_count"] == 0
    # 向きを指定しなければ横型
    assert job["video"]["orientation"] == "horizontal"
    path = output_path(storage, job)
    assert media.video_size(path) == (1920, 1080)
    assert media.video_seconds(path) == pytest.approx(2.5, abs=0.2)
    assert near(frame(path, 0.5).getpixel((960, 540)), BLUE)
    assert near(frame(path, 1.8).getpixel((960, 540)), GREEN)


def test_つなぎ目ごとに効果を選べ_効果のつなぎ目だけ重ねた分短くなる(storage):
    red = image_asset(storage, "192x108", RED)
    blue = image_asset(storage, "192x108", BLUE)
    green = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [
                {"asset_id": red, "seconds": 2},
                # 赤→青はフェード（0.5秒重ねる）、青→緑はカット、緑→赤はグリッチ（0.3秒重ねる）
                {"asset_id": blue, "seconds": 2, "transition": "fade"},
                {"asset_id": green, "seconds": 2},
                {"asset_id": red, "seconds": 2, "transition": "glitch"},
            ]
        }
    )

    assert job["status"] == "done", job
    assert job["transitions"] == ["fade", "none", "glitch"]
    path = output_path(storage, job)
    assert media.video_seconds(path) == pytest.approx(8 - 0.5 - 0.3, abs=0.2)
    assert near(frame(path, 0.5).getpixel((960, 540)), RED)
    assert near(frame(path, 2.5).getpixel((960, 540)), BLUE)
    # カットのつなぎ目（3.5秒）の直後から緑
    assert near(frame(path, 3.7).getpixel((960, 540)), GREEN)
    assert near(frame(path, 7.0).getpixel((960, 540)), RED)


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
def test_どの効果も重ねた分だけ短くなり_前後の映像は残る(storage, transition, overlap):
    red = saved_video(storage, "108x192", RED, 2)
    blue = saved_video(storage, "108x192", BLUE, 2, audio=False)

    job = make_and_wait(
        {
            "orientation": "vertical",
            "video_clips": [{"video_id": red, "seconds": 2}, {"video_id": blue, "seconds": 2, "transition": transition}],
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert media.video_seconds(path) == pytest.approx(4 - overlap, abs=0.2)
    assert near(frame(path, 0.5).getpixel((540, 960)), RED)
    assert near(frame(path, 4 - overlap - 0.3).getpixel((540, 960)), BLUE)


def test_フェードではつなぎ目で前後の映像が混ざる(storage):
    red = image_asset(storage, "192x108", RED)
    blue = image_asset(storage, "192x108", BLUE)

    job = make_and_wait(
        {"video_clips": [{"asset_id": red, "seconds": 2}, {"asset_id": blue, "seconds": 2, "transition": "fade"}]}
    )

    # 切り替えの真ん中（1.5〜2.0秒の間）では、赤と青が半々に混ざる
    red_value, _, blue_value = frame(output_path(storage, job), 1.75).getpixel((960, 540))[:3]
    assert 60 < red_value < 200 and 60 < blue_value < 200


def test_つなぎ目の効果を選ばなければカット(storage):
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait({"video_clips": [{"asset_id": image, "seconds": 1}, {"asset_id": image, "seconds": 1}]})

    assert job["transitions"] == ["none"]
    assert media.video_seconds(output_path(storage, job)) == pytest.approx(2, abs=0.2)


def test_切り替えの長さを指定すると_その分だけ重ねる(storage):
    red = image_asset(storage, "192x108", RED)
    blue = image_asset(storage, "192x108", BLUE)

    job = make_and_wait(
        {
            "video_clips": [
                {"asset_id": red, "seconds": 4},
                {"asset_id": blue, "seconds": 4, "transition": "fade", "transition_seconds": 2},
            ]
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert media.video_seconds(path) == pytest.approx(6, abs=0.2)
    # 切り替えの真ん中（2〜4秒の間）では、赤と青が混ざる
    red_value, _, blue_value = frame(path, 3).getpixel((960, 540))[:3]
    assert 60 < red_value < 200 and 60 < blue_value < 200


def test_切り替えの長さは_前後の映像の短いほうの半分までに縮める(storage):
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [
                {"asset_id": image, "seconds": 2},
                {"asset_id": image, "seconds": 6, "transition": "fade", "transition_seconds": 5},
            ]
        }
    )

    assert job["status"] == "done", job
    # 重ねるのは2秒の半分の1秒だけ
    assert media.video_seconds(output_path(storage, job)) == pytest.approx(7, abs=0.2)


@pytest.mark.parametrize("seconds", [0, 5.5])
def test_切り替えの長さが範囲の外なら422を返す(seconds):
    response = client.post(
        "/api/movies",
        json={
            "video_clips": [
                {"asset_id": "a" * 32, "seconds": 1},
                {"asset_id": "a" * 32, "seconds": 1, "transition": "fade", "transition_seconds": seconds},
            ]
        },
    )

    assert response.status_code == 422


def test_知らないつなぎ目の効果は422を返す():
    response = client.post(
        "/api/movies",
        json={"video_clips": [{"asset_id": "a" * 32, "seconds": 1}, {"asset_id": "a" * 32, "seconds": 1, "transition": "spin"}]},
    )

    assert response.status_code == 422


def test_縦を選ぶと縦型にする(storage):
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait({"orientation": "vertical", "video_clips": [{"asset_id": image, "seconds": 1}], "title": "縦"})

    assert job["status"] == "done", job
    assert job["title"] == "縦"
    assert media.video_size(output_path(storage, job)) == (1080, 1920)


def test_音声は置いた位置から決めた長さだけ鳴らす(storage):
    silent = saved_video(storage, "192x108", RED, 3, audio=False)
    sound = audio_asset(storage, 5)

    job = make_and_wait(
        {
            "video_clips": [{"video_id": silent, "seconds": 3}],
            "audio_clips": [{"asset_id": sound, "at_seconds": 1, "start_seconds": 2, "seconds": 1}],
        }
    )

    assert job["status"] == "done", job
    assert job["audio_clip_count"] == 1
    path = output_path(storage, job)
    assert media.video_seconds(path) == pytest.approx(3, abs=0.2)
    assert loudness(path, 0.1, 0.7) < SILENT_DB
    assert loudness(path, 1.2, 0.6) > SOUNDING_DB
    assert loudness(path, 2.2, 0.6) < SILENT_DB


def test_音声は1回分を決めた回数だけ続けて繰り返す(storage):
    silent = saved_video(storage, "192x108", RED, 5, audio=False)
    sound = audio_asset(storage, 1)

    job = make_and_wait(
        {
            "video_clips": [{"video_id": silent, "seconds": 5}],
            # 1秒の音声の頭から0.5秒を、1秒目から3回（1〜2.5秒）鳴らす
            "audio_clips": [{"asset_id": sound, "at_seconds": 1, "seconds": 0.5, "repeat": 3}],
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert loudness(path, 0.2, 0.6) < SILENT_DB
    assert loudness(path, 1.1, 0.3) > SOUNDING_DB
    assert loudness(path, 1.6, 0.3) > SOUNDING_DB
    assert loudness(path, 2.1, 0.3) > SOUNDING_DB
    assert loudness(path, 2.8, 1.5) < SILENT_DB


def test_1回分が音声の長さを超えると400を返す(storage):
    silent = saved_video(storage, "192x108", RED, 3, audio=False)
    sound = audio_asset(storage, 1)

    response = client.post(
        "/api/movies",
        json={
            "video_clips": [{"video_id": silent, "seconds": 3}],
            "audio_clips": [{"asset_id": sound, "at_seconds": 0, "seconds": 2, "repeat": 1}],
        },
    )

    assert response.status_code == 400
    assert "音声の1つ目は" in response.json()["detail"]


def test_全体より後ろにはみ出す音声は切る(storage):
    silent = saved_video(storage, "192x108", RED, 2, audio=False)
    sound = audio_asset(storage, 5)

    job = make_and_wait(
        {
            "video_clips": [{"video_id": silent, "seconds": 2}],
            "audio_clips": [
                {"asset_id": sound, "at_seconds": 1, "seconds": 4},
                # 全体（2秒）より後ろから鳴らす音声は入れない
                {"asset_id": sound, "at_seconds": 3, "seconds": 1},
            ],
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert media.video_seconds(path) == pytest.approx(2, abs=0.2)
    assert loudness(path, 1.2, 0.6) > SOUNDING_DB


def test_もとの音の音量を0にすると_動画の音を消す(storage):
    with_sound = saved_video(storage, "192x108", RED, 2)

    job = make_and_wait({"video_clips": [{"video_id": with_sound, "seconds": 2}], "original_volume": 0})

    assert job["status"] == "done", job
    assert loudness(output_path(storage, job), 0.2, 1.5) < SILENT_DB


def test_使う範囲が動画の長さを超えると_ジョブにせず400を返す(storage):
    video = saved_video(storage, "192x108", RED, 1)

    response = client.post("/api/movies", json={"video_clips": [{"video_id": video, "start_seconds": 0.5, "seconds": 2}]})

    assert response.status_code == 400
    assert "映像の1本目の動画は" in response.json()["detail"]
    assert movie.list_movie_jobs() == []


def test_音声を映像のトラックに置くと400を返す(storage):
    sound = audio_asset(storage, 1)

    response = client.post("/api/movies", json={"video_clips": [{"asset_id": sound, "seconds": 1}]})

    assert response.status_code == 400
    assert "音声なので" in response.json()["detail"]


def test_画像を音声のトラックに置くと400を返す(storage):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post(
        "/api/movies",
        json={"video_clips": [{"asset_id": image, "seconds": 1}], "audio_clips": [{"asset_id": image, "at_seconds": 0, "seconds": 1}]},
    )

    assert response.status_code == 400
    assert "音声ではない" in response.json()["detail"]


def test_見つからない動画は400を返す(storage):
    response = client.post("/api/movies", json={"video_clips": [{"video_id": uuid.uuid4().hex, "seconds": 1}]})

    assert response.status_code == 400
    assert "見つかりません" in response.json()["detail"]


def test_長さの合計が上限を超えると422を返す(storage):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post("/api/movies", json={"video_clips": [{"asset_id": image, "seconds": 400}] * 2})

    assert response.status_code == 422


def test_もとの音の音量は100パーセントまで():
    response = client.post(
        "/api/movies", json={"video_clips": [{"asset_id": "a" * 32, "seconds": 1}], "original_volume": 1.5}
    )

    assert response.status_code == 422


def test_映像のトラックが空なら422を返す():
    response = client.post("/api/movies", json={"video_clips": []})

    assert response.status_code == 422


def test_タスクの一覧に出て_消せる(storage):
    image = image_asset(storage, "192x108", GREEN)
    job = make_and_wait({"video_clips": [{"asset_id": image, "seconds": 1}]})

    jobs = client.get("/api/jobs").json()
    assert [item["kind"] for item in jobs if item["id"] == job["id"]] == ["movie"]

    assert client.delete(f"/api/jobs/{job['id']}").status_code == 204
    assert movie.list_movie_jobs() == []


def red_blue_image(settings: Settings) -> str:
    """左半分が赤・右半分が青の、横に長い画像（400×100）の素材。"""
    graph = "color=c=red:size=200x100[l];color=c=blue:size=200x100[r];[l][r]hstack"
    return saved_asset(settings, "x.png", "-i", graph, "-frames:v", "1")


def test_画像の映す範囲を決めると_画面いっぱいに広げて決めたところを映す(storage):
    image = red_blue_image(storage)

    left = make_and_wait({"video_clips": [{"asset_id": image, "seconds": 1, "framing": {"zoom": 1, "x": 0, "y": 0.5}}]})
    right = make_and_wait({"video_clips": [{"asset_id": image, "seconds": 1, "framing": {"zoom": 1, "x": 1, "y": 0.5}}]})

    assert left["status"] == right["status"] == "done"
    # 400×100 を 1920×1080 を覆うよう 4320×1080 に広げる。左端なら赤だけ、右端なら青だけが映り、黒い余白は無い
    left_frame = frame(output_path(storage, left), 0.5)
    right_frame = frame(output_path(storage, right), 0.5)
    for point in ((10, 10), (960, 540), (1900, 1070)):
        assert near(left_frame.getpixel(point), RED), point
        assert near(right_frame.getpixel(point), BLUE), point


def test_画像の映す範囲を決めなければ_全体を収めて余りを黒で埋める(storage):
    image = red_blue_image(storage)

    job = make_and_wait({"video_clips": [{"asset_id": image, "seconds": 1}]})

    picture = frame(output_path(storage, job), 0.5)
    # 1920×480 に収まり、上下は黒
    assert near(picture.getpixel((960, 100)), "#000000")
    assert near(picture.getpixel((400, 540)), RED)
    assert near(picture.getpixel((1500, 540)), BLUE)


def red_blue_video(folder: Path) -> str:
    """はじめの1秒は緑、そのあとの2秒は左半分が赤・右半分が青の、横に長い動画（400×100）を置く。動画のIDを返す。"""
    video_id = uuid.uuid4().hex
    folder.mkdir(parents=True, exist_ok=True)
    graph = (
        f"color=c={GREEN}:size=400x100:rate=10:d=1[g];"
        f"color=c={RED}:size=200x100:rate=10:d=2[l];color=c={BLUE}:size=200x100:rate=10:d=2[r];"
        "[l][r]hstack[lr];[g][lr]concat=n=2:v=1[v]"
    )
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-filter_complex", graph, "-map", "[v]"]
        + ["-pix_fmt", "yuv420p", "-c:v", "libx264", str(folder / f"{video_id}.mp4")],
        check=True,
    )
    return video_id


@pytest.mark.parametrize("source", ["video_id", "asset_id"])
def test_動画の映す範囲を決めると_画面いっぱいに広げて決めたところを映す(storage, source):
    video = red_blue_video(storage.video_dir if source == "video_id" else storage.asset_dir)
    clip = {source: video, "start_seconds": 1.5, "seconds": 1}

    left = make_and_wait({"orientation": "vertical", "video_clips": [{**clip, "framing": {"zoom": 1, "x": 0, "y": 0.5}}]})
    right = make_and_wait({"orientation": "vertical", "video_clips": [{**clip, "framing": {"zoom": 2, "x": 1, "y": 0.5}}]})

    assert left["status"] == right["status"] == "done", (left, right)
    # 縦の画面でも、左端なら赤だけ、右端なら青だけが映り、黒い余白は無い
    left_frame = frame(output_path(storage, left), 0.5)
    right_frame = frame(output_path(storage, right), 0.5)
    assert left_frame.size == right_frame.size == (1080, 1920)
    for point in ((10, 10), (540, 960), (1070, 1910)):
        assert near(left_frame.getpixel(point), RED), point
        assert near(right_frame.getpixel(point), BLUE), point


def test_動画の映す範囲は_使う範囲や切り替えの効果と一緒に使える(storage):
    video = red_blue_video(storage.video_dir)
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [
                # 緑の1秒を飛ばして、左端（赤）を映す
                {"video_id": video, "start_seconds": 1, "seconds": 2, "framing": {"zoom": 1, "x": 0, "y": 0.5}},
                # 同じ動画の右端（青）へ、0.5秒重ねて切り替える
                {
                    "video_id": video,
                    "start_seconds": 1,
                    "seconds": 2,
                    "transition": "fade",
                    "framing": {"zoom": 1.5, "x": 1, "y": 0},
                },
                {"asset_id": image, "seconds": 1},
            ]
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert media.video_seconds(path) == pytest.approx(4.5, abs=0.2)
    for at, color in ((0.2, RED), (1.2, RED), (2.4, BLUE), (3.2, BLUE), (4.0, GREEN)):
        picture = frame(path, at)
        for point in ((10, 10), (960, 540), (1910, 1070)):
            assert near(picture.getpixel(point), color), (at, point)


def test_動画の映す範囲を決めなければ_全体を収めて余りを黒で埋める(storage):
    video = red_blue_video(storage.video_dir)

    job = make_and_wait({"video_clips": [{"video_id": video, "start_seconds": 1.5, "seconds": 1}]})

    assert job["status"] == "done", job
    picture = frame(output_path(storage, job), 0.5)
    assert near(picture.getpixel((960, 100)), "#000000")
    assert near(picture.getpixel((400, 540)), RED)
    assert near(picture.getpixel((1500, 540)), BLUE)


@pytest.mark.parametrize("rotation", [90, -90, 180, 270])
def test_回転の情報を持つ動画も_見える向きのまま決めたところを映す(storage, rotation):
    asset_id = uuid.uuid4().hex
    storage.asset_dir.mkdir(parents=True, exist_ok=True)
    rotated_video(storage.asset_dir / f"{asset_id}.mp4", rotation)
    clip = {"asset_id": asset_id, "seconds": 1}

    top = make_and_wait({"video_clips": [{**clip, "framing": {"zoom": 1, "x": 0.5, "y": 0}}]})
    bottom = make_and_wait({"video_clips": [{**clip, "framing": {"zoom": 1, "x": 0.5, "y": 1}}]})

    assert top["status"] == bottom["status"] == "done", (top, bottom)
    # 見える向き（180×320）を 1920×1080 を覆うよう 1920×3413 に広げる。上端なら赤だけ、下端なら青だけが映る。
    # 幅と高さを取り違えると、全体がつぶれて収まり、赤と青の両方が映る
    top_frame = frame(output_path(storage, top), 0.5)
    bottom_frame = frame(output_path(storage, bottom), 0.5)
    for point in ((10, 10), (960, 540), (1910, 1070)):
        assert near(top_frame.getpixel(point), RED), point
        assert near(bottom_frame.getpixel(point), BLUE), point


@pytest.mark.parametrize("framing", [{"zoom": 0.5}, {"zoom": 5}, {"x": -0.1}, {"y": 1.1}])
def test_映す範囲の値がおかしければ422を返す(storage, framing):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post("/api/movies", json={"video_clips": [{"asset_id": image, "seconds": 1, "framing": framing}]})

    assert response.status_code == 422


@pytest.mark.parametrize(
    ("image", "canvas", "framing", "expected"),
    [
        # 横に長い画像を横の画面に。高さで合わせ、はみ出した横の真ん中を映す
        ((400, 100), (1920, 1080), media.Framing(), (4320, 1080, 1200, 0)),
        # 2倍にして、右下を映す
        ((400, 100), (1920, 1080), media.Framing(2, 1, 1), (8640, 2160, 6720, 1080)),
        # 縦に長い画像を縦の画面に。幅で合わせ、上端を映す
        ((1000, 3000), (1080, 1920), media.Framing(1, 0.5, 0), (1080, 3240, 0, 0)),
    ],
)
def test_画像を広げる大きさと切り抜く位置(image, canvas, framing, expected):
    assert media.framed_image_box(image, canvas, framing) == expected


@pytest.mark.parametrize("rotation", [90, -90, 180, 270])
def test_動画の大きさは_回転の情報を見て見える向きで返す(tmp_path, rotation):
    path = tmp_path / "rotated.mp4"
    rotated_video(path, rotation)

    assert media.video_size(path) == (180, 320)


# 横の字幕の帯の真ん中あたり（1行のとき）。画面の下端から margin_bottom 上に、1行の高さの半分だけ上
CAPTION_POINT = (960, 1080 - 80 - 39)


def test_字幕は決めた時間だけ画面の下寄りに出る(storage):
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [{"asset_id": image, "seconds": 3}],
            "subtitles": [{"text": "こんにちは", "at_seconds": 1, "seconds": 1}],
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert near(frame(path, 0.5).getpixel(CAPTION_POINT), GREEN)
    assert not near(frame(path, 1.5).getpixel(CAPTION_POINT), GREEN)
    assert near(frame(path, 2.5).getpixel(CAPTION_POINT), GREEN)
    # 字幕の外は映像のまま
    assert near(frame(path, 1.5).getpixel((960, 300)), GREEN)


def test_つなぎ目を重ねて短くなった分だけ_字幕も前にずらす(storage):
    green = image_asset(storage, "192x108", GREEN)
    blue = image_asset(storage, "192x108", BLUE)

    job = make_and_wait(
        {
            "video_clips": [
                {"asset_id": green, "seconds": 2},
                {"asset_id": blue, "seconds": 2, "transition": "fade", "transition_seconds": 1},
            ],
            # 青の映像の頭から1.5秒。重ねた1秒だけ前にずれ、できあがる動画では1〜2.5秒目に出る
            "subtitles": [{"text": "青", "at_seconds": 2, "seconds": 1.5}],
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert media.video_seconds(path) == pytest.approx(3, abs=0.2)
    assert not near(frame(path, 2.2).getpixel(CAPTION_POINT), BLUE)
    # ずらさなければ 3.5 秒目まで出ている
    assert near(frame(path, 2.7).getpixel(CAPTION_POINT), BLUE)


def test_縦の字幕は縦の画面に合わせて出す(storage):
    image = image_asset(storage, "108x192", GREEN)

    job = make_and_wait(
        {
            "orientation": "vertical",
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "subtitles": [{"text": "縦の字幕", "at_seconds": 0, "seconds": 1}],
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert not near(frame(path, 0.5).getpixel((540, 1920 - 380 - 36)), GREEN)
    assert near(frame(path, 0.5).getpixel((540, 960)), GREEN)


def test_全体より後ろの字幕は出さずに作る(storage):
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "subtitles": [{"text": "後ろ", "at_seconds": 5, "seconds": 1}],
        }
    )

    assert job["status"] == "done", job


def test_字幕の時間が重なると422を返す(storage):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post(
        "/api/movies",
        json={
            "video_clips": [{"asset_id": image, "seconds": 3}],
            "subtitles": [
                {"text": "1つ目", "at_seconds": 0, "seconds": 2},
                {"text": "2つ目", "at_seconds": 1.5, "seconds": 1},
            ],
        },
    )

    assert response.status_code == 422
    assert "重なっています" in response.text


def test_違う段の字幕は_同じ時間に重ねて出せる(storage):
    image = image_asset(storage, "192x108", GREEN)
    top, bottom = {"x": 0.5, "y": 0.2}, {"x": 0.5, "y": 0.8}

    job = make_and_wait(
        {
            "video_clips": [{"asset_id": image, "seconds": 3}],
            "subtitles": [
                {"text": "■■", "at_seconds": 0, "seconds": 3, "track": 0, "position": top, "style": {"color": RED}},
                {"text": "■■", "at_seconds": 1, "seconds": 1, "track": 1, "position": bottom, "style": {"color": BLUE}},
            ],
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)

    def colors(at: float, y: int) -> list[tuple[int, int, int]]:
        shot = frame(path, at)
        return [shot.getpixel((x, y)) for x in range(900, 1020, 4)]

    # 両方が出ている時間と、上だけの時間
    assert any(near(color, RED) for color in colors(1.5, 216))
    assert any(near(color, BLUE) for color in colors(1.5, 864))
    assert any(near(color, RED) for color in colors(0.5, 216))
    assert not any(near(color, BLUE) for color in colors(0.5, 864))


def test_字幕の段の番号が範囲の外なら422を返す(storage):
    image = image_asset(storage, "192x108", GREEN)
    subtitle = {"text": "字幕", "at_seconds": 0, "seconds": 1, "track": 5}

    response = client.post(
        "/api/movies", json={"video_clips": [{"asset_id": image, "seconds": 1}], "subtitles": [subtitle]}
    )

    assert response.status_code == 422


@pytest.mark.parametrize("text", ["", "   "])
def test_字幕の文字が空なら422を返す(storage, text):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post(
        "/api/movies",
        json={"video_clips": [{"asset_id": image, "seconds": 1}], "subtitles": [{"text": text, "at_seconds": 0, "seconds": 1}]},
    )

    assert response.status_code == 422


def test_字幕が長すぎて収まらなければ_ジョブにせず400を返す(storage):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post(
        "/api/movies",
        json={
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "subtitles": [{"text": "あ" * 150, "at_seconds": 0, "seconds": 1}],
        },
    )

    assert response.status_code == 400
    assert "字幕の1つ目が長すぎます" in response.json()["detail"]
    assert movie.list_movie_jobs() == []


def test_字幕の場所を決めると_そこを真ん中にして出す(storage):
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "subtitles": [{"text": "上", "at_seconds": 0, "seconds": 1, "position": {"x": 0.5, "y": 0.2}}],
        }
    )

    assert job["status"] == "done", job
    picture = frame(output_path(storage, job), 0.5)
    assert not near(picture.getpixel((960, 216)), GREEN)
    # 決めなければ出す下寄りのところには出さない
    assert near(picture.getpixel(CAPTION_POINT), GREEN)


def test_字幕を画面の端に寄せても_はみ出さずに内側に収める(storage):
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "subtitles": [{"text": "右下の字幕", "at_seconds": 0, "seconds": 1, "position": {"x": 1, "y": 1}}],
        }
    )

    assert job["status"] == "done", job
    picture = frame(output_path(storage, job), 0.5)
    # 右下の隅のすぐ内側に帯がかかる
    assert not near(picture.getpixel((1900, 1060)), GREEN)
    assert near(picture.getpixel((960, 540)), GREEN)


@pytest.mark.parametrize("position", [{"x": -0.1, "y": 0.5}, {"x": 0.5, "y": 1.5}])
def test_字幕の場所が範囲の外なら422を返す(storage, position):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post(
        "/api/movies",
        json={
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "subtitles": [{"text": "字幕", "at_seconds": 0, "seconds": 1, "position": position}],
        },
    )

    assert response.status_code == 422


# --- 字幕の見た目 ---

HORIZONTAL, HORIZONTAL_CAPTION = (1920, 1080), movie.CAPTIONS[movie.VideoOrientation.HORIZONTAL]


def caption_image(text: str, center: tuple[float, float] | None = None, **look):
    """横の画面の字幕1つを描く。look は字幕の見た目（CaptionStyle）の項目。"""
    return layout.render_caption(HORIZONTAL, HORIZONTAL_CAPTION, text, "字幕", center, layout.CaptionStyle(**look))


def test_字幕の見た目を指定しなければ_白い文字に黒の半透明の帯にする():
    image = caption_image("こんにちは")

    assert image.tobytes() == layout.render_caption(HORIZONTAL, HORIZONTAL_CAPTION, "こんにちは", "字幕").tobytes()
    left, *_ = image.getbbox()
    # 帯の左の余白（文字の無いところ）
    assert image.getpixel((left + 5, CAPTION_POINT[1])) == (0, 0, 0, 0xB3)
    assert (255, 255, 255, 255) in set(image.getdata())


def test_字幕の大きさを変えると_帯ごと同じ割合で大きくなる():
    left, _, right, _ = caption_image("こんにちは").getbbox()
    big_left, _, big_right, _ = caption_image("こんにちは", size=120).getbbox()

    assert big_right - big_left == pytest.approx((right - left) * 2, abs=6)


def test_字幕の帯をなしにすると_文字だけを描く():
    image = caption_image("こんにちは", color=RED, band=None)

    banded_left, *_ = caption_image("こんにちは").getbbox()
    assert image.getbbox()[0] > banded_left
    assert (255, 0, 0, 255) in set(image.getdata())
    assert not any(alpha == 0xB3 and red == 0 for red, _, _, alpha in image.getdata())


def test_帯のない字幕は_場所を決めても行の真ん中がずれない():
    # 「。」は右側が余白なので、描いたところの端だけで真ん中を決めると右にずれる
    default = caption_image("です。", band=None).getbbox()
    placed = caption_image("です。", (0.5, 0.5), band=None).getbbox()

    assert (placed[0], placed[2]) == (default[0], default[2])


def test_字幕の見た目を指定して動画を作る(storage):
    image = image_asset(storage, "192x108", GREEN)

    job = make_and_wait(
        {
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "subtitles": [{"text": "こんにちは", "at_seconds": 0, "seconds": 1}],
            "caption_style": {"size": 120, "color": RED, "band": BLUE},
        }
    )

    assert job["status"] == "done", job
    picture = frame(output_path(storage, job), 0.5)
    # 帯の左の余白。既定の大きさなら帯がかからない高さで見る。緑の映像に青を 70% で重ねた色になる
    assert near(picture.getpixel((633, 892)), "#004CB2")
    assert any(near(pixel, RED) for pixel in picture.crop((660, 860, 1260, 980)).getdata())


def test_文字を大きくして字幕が収まらなくなったら_小さくするよう伝えて400を返す(storage):
    image = image_asset(storage, "192x108", GREEN)
    body = {
        "video_clips": [{"asset_id": image, "seconds": 1}],
        # 既定の大きさなら2行、いちばん大きくすると4行になる
        "subtitles": [{"text": "あ" * 45, "at_seconds": 0, "seconds": 1}],
        "caption_style": {"size": layout.MAX_CAPTION_SIZE},
    }

    response = client.post("/api/movies", json=body)

    assert response.status_code == 400
    assert "文字の大きさを小さくしてください" in response.json()["detail"]
    assert movie.list_movie_jobs() == []


@pytest.mark.parametrize("orientation", list(movie.CAPTIONS))
@pytest.mark.parametrize("center", [None, (0.5, 0.5), (1, 1)])
def test_いちばん大きい字幕も_3行まで描ける(orientation, center):
    look = layout.CaptionStyle(size=layout.MAX_CAPTION_SIZE)
    canvas = (orientation.width, orientation.height)

    image = layout.render_caption(canvas, movie.CAPTIONS[orientation], "一行目\n二行目\n三行目", "字幕", center, look)

    assert image.size == canvas
    assert image.getbbox() is not None


@pytest.mark.parametrize(
    "style",
    [
        {"color": "あか"},
        {"color": "#GGGGGG"},
        {"band": "#12"},
        {"band": ""},
        {"size": layout.MIN_CAPTION_SIZE - 1},
        {"size": layout.MAX_CAPTION_SIZE + 1},
    ],
)
def test_字幕の見た目がおかしければ422を返す(storage, style):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post(
        "/api/movies",
        json={
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "subtitles": [{"text": "字幕", "at_seconds": 0, "seconds": 1}],
            "caption_style": style,
        },
    )

    assert response.status_code == 422


# --- 字幕の見た目を、ほかの文字と同じ形（TextStyle）でも描く ---


def old_render_caption(canvas, caption, text, name, center=None, look=layout.CaptionStyle()):
    """TextStyle でも描けるように広げる前（17b8a1d）の layout.render_caption の写し。絵が変わっていないことを見比べる。"""
    width, height = canvas
    style = layout.TextStyle(
        size=look.size or caption.size,
        color=look.color,
        bold=True,
        highlight=look.highlight(),
        max_lines=caption.max_lines,
    )
    lines = layout._wrap(text, style, layout._text_width(width - caption.padding_x * 2, style), name)
    blocks = [(lines, style)] if lines else []
    if center is None or not lines:
        return layout._render(
            width, height, None, blocks, caption.line_spacing, 0, name, padding_y=caption.margin_bottom, align="bottom"
        )
    total = round(style.size * caption.line_spacing) * len(lines)
    pad = layout._band_padding(style)[1] * 2
    block = layout._render(width, total + pad * 2, None, blocks, caption.line_spacing, 0, name)
    left, _, right, _ = block.getbbox() or (0, 0, width, 0)
    if not style.highlight:
        half = max(width // 2 - left, right - width // 2)
        left, right = max(width // 2 - half, 0), min(width // 2 + half, width)
    block = block.crop((left, 0, right, block.height))
    x = min(max(round(center[0] * width - block.width / 2), 0), width - block.width)
    y = min(max(round(center[1] * height - total / 2), 0), height - total)
    image = Image.new("RGBA", canvas, (0, 0, 0, 0))
    image.paste(block, (x, y - pad))
    return image


@pytest.mark.parametrize("orientation", list(movie.CAPTIONS))
@pytest.mark.parametrize("center", [None, (0.5, 0.5), (0.2, 0.8), (1, 1)])
@pytest.mark.parametrize("look", [{}, {"size": 100, "color": RED, "band": BLUE}, {"band": None}])
@pytest.mark.parametrize("text", ["字幕です。", "折り返して2行より長くなる字幕を描いて確かめる"])
def test_今までの字幕の絵は1ピクセルも変わらない(orientation, center, look, text):
    canvas, caption = (orientation.width, orientation.height), movie.CAPTIONS[orientation]
    style = layout.CaptionStyle(**look)

    before = old_render_caption(canvas, caption, text, "字幕", center, style)

    assert layout.render_caption(canvas, caption, text, "字幕", center, style).tobytes() == before.tobytes()
    # 同じ見た目を TextStyle で渡しても、同じ絵になる
    as_text = layout.caption_text_style(caption, style)
    assert layout.render_caption(canvas, caption, text, "字幕", center, as_text).tobytes() == before.tobytes()


def test_TextStyleの書体と太字で描ける():
    def draw(**style):
        look = layout.TextStyle(size=60, color="#FFFFFF", **style)
        return layout.render_caption(HORIZONTAL, HORIZONTAL_CAPTION, "書体", "字幕", None, look).tobytes()

    assert len({draw(), draw(bold=True), draw(family="mincho"), draw(family="mincho", bold=True)}) == 4


def test_画面の高さに収まらない文字は_切らずにLayoutErrorにする():
    look = layout.TextStyle(size=300, color="#FFFFFF", max_lines=3)

    # 1行が390px なので、3行（1170px）は横の画面に入らない
    with pytest.raises(layout.LayoutError, match="収まりません"):
        layout.render_caption(HORIZONTAL, HORIZONTAL_CAPTION, "一\n二\n三", "字幕", (0.5, 0.5), look)


# --- ずっと出す文字 ---

LONG_TITLE = "長いタイトルは、画面の幅で折り返して2行になります"


def fixed_images(orientation: str, *texts: dict) -> list:
    """ずっと出す文字を描いたもの（絵と、重ねる位置の y）。"""
    clip = {"asset_id": "0" * 32, "seconds": 1}
    return movie._fixed_texts(MovieRequest(orientation=orientation, video_clips=[clip], fixed_texts=list(texts)))


def text_box(orientation: str, *texts: dict) -> tuple[int, int, int, int]:
    """ずっと出す文字の、いちばん上に描いた絵の、描いてあるところ（画面の左上からのピクセル）。"""
    fixed = fixed_images(orientation, *texts)[-1]
    left, top, right, bottom = fixed.image.getbbox()
    return left, top + fixed.y, right, bottom + fixed.y


# 保存した見た目が無いときと、あるとき
SAVED_STYLES = layout.TextStyles(
    title=layout.TextStyleOverride(size=80, color="#FFFFFF", family="mincho", highlight="#0000FF"),
    artist=layout.TextStyleOverride(size=50, bold=True),
    bottom=layout.TextStyleOverride(size=60, highlight="#000000"),
    bottom_shift_y=-100,
)


@pytest.mark.parametrize("saved", [None, SAVED_STYLES])
@pytest.mark.parametrize("artist", ["", "アーティスト"])
@pytest.mark.parametrize("title", ["短いタイトル", LONG_TITLE])
def test_縦のずっと出す文字は_Shortsと同じ絵を同じ場所に重ねる(storage, saved, artist, title):
    if saved:
        layout_styles.save_styles(saved)
    source = saved_asset(storage, "x.mp4", "-i", f"color=c={GREEN}:size=108x192:rate=10", "-t", "1")
    shorts = layout_video._prepare(
        LayoutRequest(asset_id=source, title=title, artist=artist, bottom_text="曲名\n歌詞", full_screen=True)
    )

    texts = [{"role": "title", "text": title}, {"role": "bottom", "text": "曲名\n歌詞"}]
    heading, bottom = fixed_images("vertical", *texts, *([{"role": "artist", "text": artist}] if artist else []))

    assert (heading.y, heading.image.size, heading.image.tobytes()) == (0, shorts.top.size, shorts.top.tobytes())
    assert (bottom.y, bottom.image.size) == (shorts.settings.bottom_y, shorts.bottom.size)
    assert bottom.image.tobytes() == shorts.bottom.tobytes()


def test_縦の動画の1コマが_Shortsで作ったものとそろう(storage, tmp_path):
    """見比べる画像（左が Shorts、右が Movie）を tmp_path の shorts-and-movie.png に残す。"""
    source = saved_asset(storage, "x.mp4", "-i", f"color=c={GREEN}:size=1080x1920:rate=10", "-t", "1", "-pix_fmt", "yuv420p")
    shorts_job = compose_and_wait(
        {"asset_id": source, "title": LONG_TITLE, "artist": "アーティスト", "bottom_text": "曲名", "full_screen": True}
    )
    movie_job = make_and_wait(
        {
            "orientation": "vertical",
            "video_clips": [{"asset_id": source, "seconds": 1}],
            "fixed_texts": [
                {"role": "title", "text": LONG_TITLE},
                {"role": "artist", "text": "アーティスト"},
                {"role": "bottom", "text": "曲名"},
            ],
        }
    )

    assert shorts_job["status"] == movie_job["status"] == "done", (shorts_job, movie_job)
    shorts, made = (frame(output_path(storage, job), 0.5) for job in (shorts_job, movie_job))
    pair = Image.new("RGB", (shorts.width + made.width + 40, shorts.height), "white")
    pair.paste(shorts, (0, 0))
    pair.paste(made, (shorts.width + 40, 0))
    pair.save(tmp_path / "shorts-and-movie.png")

    def text_mask(picture: Image.Image) -> Image.Image:
        """緑の映像の上の、文字と帯のところ。"""
        apart = ImageChops.difference(picture, Image.new("RGB", picture.size, picture.getpixel((5, 5)))).convert("L")
        return apart.point(lambda value: 255 if value > 60 else 0)

    assert shorts.size == made.size == (1080, 1920)
    assert text_mask(made).getbbox() == pytest.approx(text_mask(shorts).getbbox(), abs=2)
    # 圧縮のにじみを除いて、色の違うところが無い
    differing = ImageChops.difference(shorts, made).convert("L").point(lambda value: 1 if value > 60 else 0)
    assert sum(differing.getdata()) < 200


def test_横のずっと出す文字は_タイトルを上から8パーセント_下の文字を字幕の上に置く():
    title_left, title_top, title_right, _ = text_box("horizontal", {"role": "title", "text": "タイトル"})
    _, bottom_top, _, bottom_end = text_box("horizontal", {"role": "bottom", "text": "下の文字"})

    # 行の高さの中で字形が上下にずれる分と、帯のはみ出しは許す
    assert title_top == pytest.approx(1080 * 0.08, abs=20)
    assert (title_left + title_right) / 2 == pytest.approx(960, abs=8)
    # 既定の大きさの字幕が2行になっても重ならない
    subtitle = layout.render_caption(HORIZONTAL, HORIZONTAL_CAPTION, "一行目\n二行目", "字幕")
    assert bottom_end <= subtitle.getbbox()[1]
    assert bottom_top > 540


@pytest.mark.parametrize("orientation", ["horizontal", "vertical"])
def test_タイトルが2行になっても_アーティスト名と重ならない(orientation):
    def rows(title: str) -> tuple[int, int]:
        """タイトルの下端と、アーティスト名の上端（どちらも動かしていない）。"""
        settings = layout_styles.default_layout().top
        canvas, top = ((1080, 1920), None) if orientation == "vertical" else (HORIZONTAL, movie.HORIZONTAL_HEADING_TOP)
        only_title = layout.render_heading(canvas, settings, title, "アーティスト", top=top, show_artist=False)
        only_artist = layout.render_heading(canvas, settings, title, "アーティスト", top=top, show_title=False)
        return only_title.getbbox()[3], only_artist.getbbox()[1]

    one_line, two_lines = rows("タイトル"), rows("タイトル\n2行目")

    assert one_line[0] < one_line[1]
    assert two_lines[0] < two_lines[1]
    assert two_lines[1] > one_line[1]


def test_ずっと出す文字は_最後まで出て_字幕はその上に重なる(storage):
    image = image_asset(storage, "192x108", GREEN)
    middle = {"x": 0.5, "y": 0.5}

    job = make_and_wait(
        {
            "video_clips": [{"asset_id": image, "seconds": 2}],
            "fixed_texts": [
                {"role": "title", "text": "■■■■", "position": middle, "style": {"color": RED, "highlight": RED}}
            ],
            "subtitles": [{"text": "■■", "at_seconds": 1, "seconds": 0.5, "position": middle}],
            "caption_style": {"color": BLUE, "band": None},
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    # ■ は字形の中がすべて塗られる。画面の真ん中は2文字の間なので、左の文字の真ん中を見る
    point = (930, 540)
    for at, color in ((0.1, RED), (1.2, BLUE), (1.9, RED)):
        assert near(frame(path, at).getpixel(point), color), at


def test_場所を決めた文字だけが動き_残った文字は動かない():
    title, artist = {"role": "title", "text": "タイトル"}, {"role": "artist", "text": "アーティスト"}
    settings = layout_styles.default_layout()
    kept = layout.render_heading((1080, 1920), settings.top, "タイトル", "アーティスト", show_title=False)

    heading, moved = fixed_images("vertical", {**title, "position": {"x": 0.5, "y": 0.75}}, artist)

    assert heading.image.tobytes() == kept.tobytes()
    _, top, _, bottom = moved.image.getbbox()
    assert (top + bottom) / 2 == pytest.approx(1920 * 0.75, abs=15)


def test_ずっと出す文字ごとに_見た目の一部だけを変えられる():
    text = {"role": "title", "text": "タイトル"}
    (default,), (red,) = fixed_images("vertical", text), fixed_images("vertical", {**text, "style": {"color": RED}})

    # 書いていない項目（大きさ・帯）は決まった見た目のまま
    assert red.image.getbbox() == default.image.getbbox()
    assert (255, 0, 0, 255) in set(red.image.getdata())
    assert (255, 0, 0, 255) not in set(default.image.getdata())


@pytest.mark.parametrize("orientation", ["horizontal", "vertical"])
@pytest.mark.parametrize(
    ("text", "name"),
    [
        ({"role": "title", "text": "あ" * 200}, "タイトル"),
        ({"role": "artist", "text": "あ" * 200}, "アーティスト名"),
        ({"role": "bottom", "text": "行\n" * 13}, "下の文字"),
        ({"role": "title", "text": "一\n二\n三", "style": {"size": 300}}, "タイトル"),
    ],
)
def test_ずっと出す文字が収まらなければ_ジョブにせず400を返す(storage, orientation, text, name):
    image = image_asset(storage, "192x108", GREEN)

    response = client.post(
        "/api/movies",
        json={"orientation": orientation, "video_clips": [{"asset_id": image, "seconds": 1}], "fixed_texts": [text]},
    )

    assert response.status_code == 400
    assert response.json()["detail"].startswith(f"{name}が収まりません")
    assert movie.list_movie_jobs() == []


@pytest.mark.parametrize(
    "texts",
    [
        [{"role": "title", "text": "  "}],
        [{"role": "title", "text": "あ" * 201}],
        [{"role": "title", "text": "1"}, {"role": "title", "text": "2"}],
        [{"role": "footer", "text": "1"}],
        [{"role": "title", "text": "1", "style": {"color": "あか"}}],
        [{"role": "title", "text": "1", "position": {"x": 2, "y": 0}}],
    ],
)
def test_ずっと出す文字の形がおかしければ422を返す(texts):
    body = {"video_clips": [{"asset_id": "0" * 32, "seconds": 1}], "fixed_texts": texts}

    assert client.post("/api/movies", json=body).status_code == 422


def test_新しい項目の無い依頼では_重ねるものも音も今までと同じ(storage, monkeypatch):
    image, sound = image_asset(storage, "192x108", GREEN), audio_asset(storage, 1)
    calls = []
    concat = media.concat_videos

    def record(*args, **kwargs):
        calls.append(kwargs)
        return concat(*args, **kwargs)

    monkeypatch.setattr(media, "concat_videos", record)
    job = make_and_wait(
        {
            "video_clips": [{"asset_id": image, "seconds": 1}],
            "audio_clips": [{"asset_id": sound, "at_seconds": 0, "seconds": 0.5}],
            "subtitles": [{"text": "字幕", "at_seconds": 0, "seconds": 0.5}],
        }
    )

    assert job["status"] == "done", job
    (call,) = calls
    # 重ねるのは字幕だけで、時間を指定してある
    assert [(overlay.y, overlay.start, overlay.end) for overlay in call["overlays"]] == [(0, 0, 0.5)]
    # 音声のフィルターは、fade_out を足す前と同じ文字列
    assert media._placed_audio_filters("[joineda]", 1, call["placed_audio"], 1) == [
        "[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=1.000,"
        "atrim=duration=0.500,asetpts=PTS-STARTPTS,afade=t=in:d=0.02,afade=t=out:st=0.480:d=0.02,adelay=0:all=1[pa0]",
        "[joineda][pa0]amix=inputs=2:duration=first:normalize=0[placeda]",
    ]


# --- 字幕ごとの見た目 ---


def caption_images(*subtitles: dict, **body) -> list[Image.Image]:
    """1秒ずつ続けて出す字幕を描いたもの。"""
    placed = [{"at_seconds": at, "seconds": 1, **subtitle} for at, subtitle in enumerate(subtitles)]
    clip = {"asset_id": "0" * 32, "seconds": len(subtitles)}
    request = MovieRequest(video_clips=[clip], subtitles=placed, **body)
    return [caption.image for caption in movie._captions(request, [])]


def test_見た目を決めた字幕だけが変わり_ほかはすべての字幕の見た目のまま():
    common = {"size": 80, "color": "#00FFFF", "band": BLUE}

    plain, styled = caption_images(
        {"text": "字幕"}, {"text": "字幕", "style": {"color": RED, "highlight": "#FFFF00"}}, caption_style=common
    )

    assert plain.tobytes() == caption_image("字幕", **common).tobytes()
    colors = set(styled.getdata())
    assert (255, 0, 0, 255) in colors
    assert (255, 255, 0, 255) in colors
    # 書いていない項目（大きさ・太字）は、すべての字幕の見た目を引き継ぐ
    assert styled.getbbox() == plain.getbbox()


def test_字幕ごとに_大きさと書体と帯なしを選べる():
    plain, big, mincho, bare = caption_images(
        {"text": "字幕"},
        {"text": "字幕", "style": {"size": 120}},
        {"text": "字幕", "style": {"family": "mincho"}},
        {"text": "字幕", "style": {"highlight": ""}},
    )

    def width(image: Image.Image) -> int:
        left, _, right, _ = image.getbbox()
        return right - left

    assert width(big) == pytest.approx(width(plain) * 2, abs=6)
    assert mincho.tobytes() != plain.tobytes()
    assert bare.tobytes() == caption_image("字幕", band=None).tobytes()


def test_見た目を決めた字幕が収まらなければ_ジョブにせず400を返す(storage):
    image = image_asset(storage, "192x108", GREEN)
    # 既定の大きさなら2行、いちばん大きくすると4行になる
    subtitle = {"text": "あ" * 45, "at_seconds": 0, "seconds": 1, "style": {"size": layout.MAX_CAPTION_SIZE}}

    response = client.post(
        "/api/movies", json={"video_clips": [{"asset_id": image, "seconds": 1}], "subtitles": [subtitle]}
    )

    assert response.status_code == 400
    assert "字幕の1つ目が長すぎます" in response.json()["detail"]
    assert movie.list_movie_jobs() == []


@pytest.mark.parametrize(
    "style",
    [{"size": layout.MIN_CAPTION_SIZE - 1}, {"size": layout.MAX_CAPTION_SIZE + 1}, {"color": "あか"}, {"family": "x"}],
)
def test_字幕ごとの見た目がおかしければ422を返す(style):
    body = {
        "video_clips": [{"asset_id": "0" * 32, "seconds": 1}],
        "subtitles": [{"text": "字幕", "at_seconds": 0, "seconds": 1, "style": style}],
    }

    assert client.post("/api/movies", json=body).status_code == 422


# --- 文字の影 ---


def alpha_box(image: Image.Image, floor: int) -> tuple[int, int, int, int]:
    """不透明度が floor より濃いところの範囲。"""
    return image.getchannel("A").point(lambda value: 255 if value > floor else 0).getbbox()


def same_letters(plain: Image.Image, shadowed: Image.Image) -> bool:
    """文字の濃いところ（縁を除く）が、同じ場所に同じ色で残っているか。"""
    solid = plain.getchannel("A").point(lambda value: 255 if value == 255 else 0)
    empty = Image.new("RGBA", plain.size)
    return solid.getbbox() is not None and (
        Image.composite(plain, empty, solid).tobytes() == Image.composite(shadowed, empty, solid).tobytes()
    )


@pytest.mark.parametrize("center", [None, (0.5, 0.5), (0, 0), (1, 1)])
def test_影は文字の後ろに黒く付き_文字の位置は変えない(center):
    def draw(**style) -> Image.Image:
        look = layout.TextStyle(size=100, color="#FFFFFF", bold=True, **style)
        return layout.render_caption(HORIZONTAL, HORIZONTAL_CAPTION, "影の字", "字幕", center, look)

    plain, shadowed = draw(), draw(shadow=True)

    # 書かないことと、付けないことは同じ絵
    assert plain.tobytes() == draw(shadow=False).tobytes()
    assert same_letters(plain, shadowed)
    # 文字の外には、黒い影がある
    left, top, right, bottom = alpha_box(plain, 0)
    around = shadowed.copy()
    around.paste((0, 0, 0, 0), (left, top, right, bottom))
    assert around.getchannel("A").getextrema()[1] > 40
    assert all(high == 0 for _, high in around.convert("RGB").getextrema())


def test_影の付いた字幕は_影の無い字幕と同じところに出る():
    """場所を決めない（下寄り）ときも、決めたときも、影で文字がずれない。"""
    style = {"highlight": "", "color": RED}
    for position in ({}, {"position": {"x": 0.3, "y": 0.4}}):
        plain, shadowed = caption_images(
            {"text": "字幕", "style": style, **position}, {"text": "字幕", "style": {**style, "shadow": True}, **position}
        )
        assert same_letters(plain, shadowed)
        assert plain.tobytes() != shadowed.tobytes()


def test_影は帯と一緒にも_ずっと出す文字にも付けられる():
    plain, shadowed = (
        fixed_images("vertical", {"role": "title", "text": "題", "style": {"highlight": GREEN, "shadow": shadow}})[0].image
        for shadow in (False, True)
    )

    assert plain.tobytes() != shadowed.tobytes()
    assert (0, 255, 0, 255) in {color for _, color in shadowed.getcolors(maxcolors=1 << 20)}


# --- 映像の1本ごとの音量 ---


def test_もとの音の音量を_1本ごとに決められる(storage):
    video = saved_video(storage, "192x108", RED, 2)
    clip = {"video_id": video, "seconds": 2}

    job = make_and_wait({"video_clips": [clip, {**clip, "volume": 0}, {**clip, "volume": 1}], "original_volume": 0.1})

    assert job["status"] == "done", job
    path = output_path(storage, job)
    # 決めていない1本目は全体の音量（0.1 = -20dB）、2本目は無音、3本目はそのまま
    whole, silent, own = (loudness(path, at + 0.3, 1.4) for at in (0, 2, 4))
    assert silent < SILENT_DB
    assert own - whole == pytest.approx(20, abs=1)


def test_1本ごとの音量を決めなければ_つなぐ仕組みは今までと同じ(monkeypatch, storage):
    video = storage.video_dir / f"{saved_video(storage, '192x108', RED, 1)}.mp4"
    commands = []
    monkeypatch.setattr(media, "_run", lambda command, **_: commands.append(command))
    monkeypatch.setattr(media, "stream_starts", lambda path: {"audio": 0.0})

    media.concat_videos([media.Clip(video, seconds=1)] * 2, Path("x.mp4"), canvas=(192, 108), original_volume=0.5)

    graph = commands[0][commands[0].index("-filter_complex") + 1]
    assert graph.count("volume=") == 1
    assert "[joineda]volume=0.500[origa]" in graph


@pytest.mark.parametrize("volume", [-0.1, 1.1])
def test_1本ごとの音量は0から100パーセントまで(volume):
    body = {"video_clips": [{"asset_id": "0" * 32, "seconds": 1, "volume": volume}]}

    assert client.post("/api/movies", json=body).status_code == 422


# --- 音楽の終わり ---


def movie_with_sound(storage: Settings, seconds: float, sound_seconds: float, **clip) -> Path:
    """音の無い映像 seconds 秒に、長さ sound_seconds 秒の音声を置いた動画を作る。"""
    silent = saved_video(storage, "192x108", RED, seconds, audio=False)
    sound = audio_asset(storage, sound_seconds)
    job = make_and_wait(
        {
            "video_clips": [{"video_id": silent, "seconds": seconds}],
            "audio_clips": [{"asset_id": sound, "at_seconds": 0, "seconds": sound_seconds, **clip}],
        }
    )
    assert job["status"] == "done", job
    return output_path(storage, job)


def test_終わりを消していく音声は_鳴り終わりの1秒で小さくなる(storage):
    plain = movie_with_sound(storage, 4, 3)
    faded = movie_with_sound(storage, 4, 3, fade_out=True)

    # 消し始める前は同じ大きさ
    assert loudness(faded, 1, 0.8) == pytest.approx(loudness(plain, 1, 0.8), abs=1)
    assert loudness(plain, 2.8, 0.15) == pytest.approx(loudness(plain, 1, 0.8), abs=2)
    assert loudness(faded, 2.8, 0.15) < loudness(plain, 2.8, 0.15) - 10


def test_動画より長い音声は_動画の終わりで消していく(storage):
    path = movie_with_sound(storage, 3, 6, fade_out=True)

    assert loudness(path, 2.8, 0.15) < loudness(path, 1, 0.8) - 10


def test_つなぎ目を重ねて短くなった動画でも_動画の終わりで消していく(storage):
    red, blue = image_asset(storage, "192x108", RED), image_asset(storage, "192x108", BLUE)
    sound = audio_asset(storage, 6)

    job = make_and_wait(
        {
            # 4秒から、重ねた1秒だけ短い3秒になる
            "video_clips": [
                {"asset_id": red, "seconds": 2},
                {"asset_id": blue, "seconds": 2, "transition": "fade", "transition_seconds": 1},
            ],
            "audio_clips": [{"asset_id": sound, "at_seconds": 0, "seconds": 6, "fade_out": True}],
        }
    )

    assert job["status"] == "done", job
    path = output_path(storage, job)
    assert loudness(path, 2.8, 0.15) < loudness(path, 1, 0.8) - 10


def test_繰り返す音声は_最後の回だけ消していく(storage):
    path = movie_with_sound(storage, 6, 1.5, repeat=3, fade_out=True)

    usual = loudness(path, 0.2, 0.8)
    # 1回目と2回目の終わりは、そのままの大きさ
    assert loudness(path, 1.3, 0.15) == pytest.approx(usual, abs=2)
    assert loudness(path, 2.8, 0.15) == pytest.approx(usual, abs=2)
    # 3回目の終わり（4.5秒）で消えていく
    assert loudness(path, 4.3, 0.15) < usual - 10
    assert loudness(path, 4.7, 1) < SILENT_DB


def test_1秒より短い音声は_鳴っている間ずっとかけて消す():
    def fade(at: float, seconds: float, repeat: int = 1) -> str:
        return media._ending_fade(media.PlacedAudio(Path("x.mp3"), at, 0, seconds, repeat=repeat, fade_out=True), 10)

    assert fade(0, 0.4) == "afade=t=out:st=0.000:d=0.400,"
    assert fade(2, 3) == "afade=t=out:st=2.000:d=1.000,"
    assert fade(2, 3, repeat=5) == "afade=t=out:st=7.000:d=1.000,"
    # つなぎ目を重ねて短くなり、鳴り始める前に終わる動画では、かけない
    assert fade(11, 3) == ""
