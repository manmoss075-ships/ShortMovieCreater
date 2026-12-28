"""縦型（9:16）レイアウトの組み立てを確かめる。AIは使わない機能なので、差し替えるものは無い。

文字の描画には本物のフォント（イメージに入っている Noto Sans CJK）、組み立てには本物の ffmpeg を使う。
"""

import io
import json
import os
import re
import subprocess
import time
import tomllib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import layout, media
from app.config import Settings
from app.layout import LayoutError, LayoutSettings, TextStyle
from app.main import app
from app.services import asset as asset_service
from app.services import layout_styles, layout_video
from app.services import video as video_service

client = TestClient(app)

# 見分けやすい色。上部・中央の余り・下部の背景にそれぞれ使う
RED, GREEN, BLUE = "#FF0000", "#00FF00", "#0000FF"


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """素材・動画・レイアウトの設定ファイルを一時フォルダーにし、ジョブの記録を空にする。"""
    settings = Settings(
        _env_file=None,
        asset_dir=tmp_path / "assets",
        video_dir=tmp_path / "videos",
        layout_file=tmp_path / "layout.toml",
        layout_styles_file=tmp_path / "layout_styles.json",
    )
    for module in (asset_service, video_service, layout_video, layout_styles):
        monkeypatch.setattr(module, "get_settings", lambda: settings)
    layout_video.runner.clear()
    yield settings
    layout_video.runner.clear()


def make_video(folder: Path, size: str, seconds: float = 2) -> bytes:
    """ffmpeg で、音声付きの小さな動画を作る。"""
    path = folder / f"sample_{size}.mp4"
    quiet = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi"]
    subprocess.run(
        [*quiet, "-i", f"color=c=white:size={size}:rate=10", "-f", "lavfi", "-i", "sine=frequency=440"]
        + ["-t", f"{seconds:g}", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-c:a", "aac", str(path)],
        check=True,
    )
    return path.read_bytes()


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


def upload(content: bytes, name: str = "clip.mp4") -> str:
    response = client.post("/api/assets", files={"file": (name, content, "application/octet-stream")})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def compose_and_wait(body: dict) -> dict:
    response = client.post("/api/videos/layouts", json=body)
    assert response.status_code == 202, response.text
    job = response.json()
    deadline = time.monotonic() + 60
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.05)
        job = client.get(f"/api/videos/layouts/jobs/{job['id']}").json()
    return job


def frame(path: Path, at: float = 1) -> Image.Image:
    """動画の at 秒目のコマを取り出す。"""
    image = subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", f"{at}", "-i", str(path), "-frames:v", "1", "-f", "image2", "-c:v", "png", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return Image.open(io.BytesIO(image)).convert("RGB")


def near(pixel: tuple[int, int, int], color: str, tolerance: int = 40) -> bool:
    expected = tuple(int(color[i : i + 2], 16) for i in (1, 3, 5))
    return all(abs(a - b) <= tolerance for a, b in zip(pixel, expected, strict=True))


def rotated_video(path: Path, rotation: int) -> None:
    """回転の情報（rotation 度）が付いた1秒の動画を path に作る。スマートフォンで撮った動画と同じ形。

    見える向きは 180×320 の縦で、上半分が赤・下半分が青。中のコマは、回すとその向きになるように置いてある。
    """
    turn = {90: "transpose=clock", -90: "transpose=cclock", 270: "transpose=cclock", 180: "hflip,vflip"}[rotation]
    graph = (
        f"color=c={RED}:size=180x160:rate=10[top];color=c={BLUE}:size=180x160:rate=10[bottom];"
        f"[top][bottom]vstack,{turn}"
    )
    plain = path.with_name(f"plain-{path.name}")
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", graph, "-t", "1", "-pix_fmt", "yuv420p"]
        + ["-c:v", "libx264", str(plain)],
        check=True,
    )
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-display_rotation", str(rotation), "-i", str(plain), "-c", "copy", str(path)],
        check=True,
    )
    plain.unlink()

    # 回転の情報が本当に付いたことを確かめる（付いていなければ、回転のテストにならない）
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries"]
        + ["stream=width,height:stream_side_data=rotation", "-of", "json", str(path)],
        capture_output=True,
        check=True,
    ).stdout
    stream = json.loads(probe)["streams"][0]
    assert [round(data["rotation"] - rotation) % 360 for data in stream["side_data_list"] if "rotation" in data] == [0]
    assert (stream["width"], stream["height"]) == ((180, 320) if rotation == 180 else (320, 180))
    # ffmpeg が読むと、見える向きに回る
    picture = frame(path, 0)
    assert picture.size == (180, 320)
    assert near(picture.getpixel((90, 20)), RED) and near(picture.getpixel((90, 300)), BLUE)


def write_settings(path: Path, text: str) -> None:
    path.write_text(text, encoding="utf-8")


COLORED = f"""
[top]
height = 500
background = "{RED}"
[center]
background = "{GREEN}"
[bottom]
background = "{BLUE}"
"""


# --- 設定ファイル ---


def test_設定ファイルが無ければ既定値(tmp_path):
    settings = layout.load_settings(tmp_path / "none.toml")

    assert settings == LayoutSettings()
    assert (settings.video_y, settings.bottom_y, settings.bottom_height) == (652, 1260, 660)


def test_書いた項目だけ既定値を上書きする(tmp_path):
    path = tmp_path / "layout.toml"
    write_settings(path, '[top]\nheight = 400\n[top.title]\nsize = 80\ncolor = "#123456"\n')

    settings = layout.load_settings(path)

    assert settings.top.height == 400
    assert settings.top.title.size == 80
    assert settings.top.title.color == "#123456"
    assert settings.top.background == "#111111"
    assert (settings.bottom_y, settings.bottom_height) == (1008, 912)


def test_同梱の設定ファイルは読めて_すべての項目を書いてある():
    path = Path(__file__).parent.parent / "layout.toml"

    layout.load_settings(path)

    def keys(data: dict, prefix: str = "") -> set[str]:
        return {
            name
            for key, value in data.items()
            for name in ({f"{prefix}{key}"} | (keys(value, f"{prefix}{key}.") if isinstance(value, dict) else set()))
        }

    # 書ける項目が設定ファイルの説明から漏れていない（コードの既定値に頼っている項目が無い）
    assert keys(tomllib.loads(path.read_text(encoding="utf-8"))) == keys(LayoutSettings().model_dump())


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ('[top]\nbackground = "あお"\n', "top.background（色として読めません"),
        ("[top]\nheight = 2000\n", "top.height"),
        ("[top]\nhieght = 600\n", "top.hieght"),
        ("[top\n", "書き方が正しくありません"),
    ],
)
def test_設定の誤りは分かる文面にする(tmp_path, text, message):
    path = tmp_path / "layout.toml"
    write_settings(path, text)

    with pytest.raises(LayoutError, match=re.escape(message)):
        layout.load_settings(path)


# --- 文字の折り返しと描画 ---

STYLE = TextStyle(size=40, color="#FFFFFF", max_lines=10)


def test_日本語は幅に収まるよう1文字単位で折り返す():
    lines = layout._wrap("あ" * 30, STYLE, 400, "文字")

    assert len(lines) == 3
    assert "".join(lines) == "あ" * 30
    assert all(layout._font(STYLE).getlength(line) <= 400 for line in lines)


def test_英語は単語の途中で切らない():
    lines = layout._wrap("Official Blender Foundation Short Film", STYLE, 400, "文字")

    assert " ".join(lines) == "Official Blender Foundation Short Film"
    assert all(not line.startswith(" ") and not line.endswith(" ") for line in lines)


def test_改行と途中の空行は保ち前後の空行は詰める():
    assert layout._wrap("\n\n一行目\n\n三行目\n\n", STYLE, 1000, "文字") == ["一行目", "", "三行目"]


def test_行数が多すぎれば分かる文面にする():
    with pytest.raises(LayoutError, match=r"下部の文字が長すぎます（折り返して3行、2行まで）"):
        layout._wrap("1\n2\n3", STYLE.model_copy(update={"max_lines": 2}), 1000, "下部の文字")


def test_レイヤーは決まった大きさの絵になる():
    settings = LayoutSettings()

    top = layout.render_top(settings.top, "タイトル", "アーティスト")
    bottom = layout.render_bottom(settings, "歌詞")

    assert top.size == (1080, 652)
    assert bottom.size == (1080, 660)


def test_高さに収まらなければ分かる文面にする():
    settings = LayoutSettings.model_validate({"top": {"height": 60}})

    with pytest.raises(LayoutError, match="上部に文字が収まりません"):
        layout.render_top(settings.top, "タイトル", "アーティスト")


# --- 組み立て ---


def test_16対9の動画を縦型に組み立てる(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360"))

    job = compose_and_wait({"asset_id": asset_id, "title": "朝の歌", "artist": "歌手", "bottom_text": "歌詞"})

    assert job["status"] == "done", job["error"]
    assert job["kind"] == "layout"
    assert job["title"] == "朝の歌"
    assert job["source_asset_id"] == asset_id
    video = job["video"]
    assert {key: video[key] for key in ("orientation", "aspect_ratio", "width", "height", "duration_seconds")} == {
        "orientation": "vertical",
        "aspect_ratio": "9:16",
        "width": 1080,
        "height": 1920,
        "duration_seconds": 2,
    }

    saved = storage.video_dir / f"{video['id']}.mp4"
    streams = json.loads(
        subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height", "-of", "json"]
            + [str(saved)],
            capture_output=True,
            check=True,
        ).stdout
    )["streams"]
    assert {(s["codec_type"], s["codec_name"]) for s in streams} == {("video", "h264"), ("audio", "aac")}

    # 上部は赤、中央（500〜1108）は白い動画、下部（1108〜）は青。文字の無い左端で確かめる
    image = frame(saved)
    assert image.size == (1080, 1920)
    assert near(image.getpixel((10, 250)), RED)
    assert near(image.getpixel((10, 800)), "#FFFFFF")
    assert near(image.getpixel((10, 1500)), BLUE)
    assert client.get(video["url"]).headers["content-type"] == "video/mp4"


def test_16対9でない動画は縦横比を保って収め余りを塗る(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "360x640"))

    job = compose_and_wait({"asset_id": asset_id, "title": "ショート"})

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4")
    # 中央の枠の左端は余り（緑）、真ん中は動画（白）
    assert near(image.getpixel((10, 800)), GREEN)
    assert near(image.getpixel((540, 800)), "#FFFFFF")


def test_画面いっぱいなら縦の動画を全体に広げ文字は背景なしで重ねる(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "360x640"))

    job = compose_and_wait({
            "asset_id": asset_id,
            "title": "縦",
            "full_screen": True,
            "styles": {"title": {"highlight": RED, "color": BLUE}},
        })

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4")
    # 上部（赤）・中央の余り（緑）・下部（青）の背景は塗らず、どこも動画（白）が見える
    for y in (100, 800, 1500, 1900):
        assert near(image.getpixel((10, y)), "#FFFFFF"), y
    # タイトルの帯（赤）は動画の上に重なる
    assert has_color(image, RED, 0, 500)


def test_画面いっぱいなら縦横比が違う分ははみ出して切る(tmp_path, storage):
    asset_id = upload_image(tmp_path, (640, 360), "#FFFFFF")

    job = compose_and_wait({"asset_id": asset_id, "title": "t", "image_seconds": 1, "full_screen": True})

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4", 0.5)
    assert image.size == (1080, 1920)
    assert near(image.getpixel((10, 1900)), "#FFFFFF")


def upload_half_red(folder: Path) -> str:
    """左半分が赤、右半分が白の横長の画像を素材にする。"""
    image = Image.new("RGB", (1280, 720), "#FFFFFF")
    image.paste(Image.new("RGB", (640, 720), RED), (0, 0))
    path = folder / "half.png"
    image.save(path)
    return upload(path.read_bytes(), "half.png")


@pytest.mark.parametrize(("x", "color"), [(0, RED), (1, "#FFFFFF")])
def test_画面いっぱいで映す位置を左右に動かせる(tmp_path, storage, x, color):
    asset_id = upload_half_red(tmp_path)
    body = {
        "asset_id": asset_id,
        "title": "t",
        "image_seconds": 1,
        "full_screen": True,
        "framing": {"zoom": 1, "x": x, "y": 0.5},
    }

    job = compose_and_wait(body)

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4", 0.5)
    assert near(image.getpixel((540, 1000)), color)
    # プレビューも同じ
    assert near(preview({**body, "at_seconds": 0.5}).getpixel((540, 1000)), color)


def test_中央の枠でも拡大して映す位置を決められる(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload_half_red(tmp_path)
    # 枠（1080×608）を覆って2倍にし、左端を映すと、枠いっぱいに赤
    body = {"asset_id": asset_id, "title": "t", "image_seconds": 1, "framing": {"zoom": 2, "x": 0, "y": 0.5}}

    job = compose_and_wait(body)

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4", 0.5)
    assert near(image.getpixel((1070, 800)), RED)  # 枠の右端まで赤
    assert near(image.getpixel((10, 1500)), BLUE)  # 下部はそのまま
    assert near(preview({**body, "at_seconds": 0.5}).getpixel((1070, 800)), RED)


@pytest.mark.parametrize(("y", "color"), [(0, RED), (1, BLUE)])
def test_回転の情報を持つ動画も_見える向きのまま決めたところを映す(tmp_path, storage, y, color):
    write_settings(storage.layout_file, COLORED)
    path = tmp_path / "rotated.mp4"
    rotated_video(path, 90)
    # 見える向き（180×320）を枠（1080×608）を覆うよう 1080×1920 に広げ、上端か下端を映す
    body = {"asset_id": upload(path.read_bytes()), "title": "t", "framing": {"zoom": 1, "x": 0.5, "y": y}}

    job = compose_and_wait(body)

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4", 0.5)
    # 枠（上端 500）の上の方も下の方も同じ色
    for point in ((540, 520), (540, 1090)):
        assert near(image.getpixel(point), color), point
        assert near(preview({**body, "at_seconds": 0.5}).getpixel(point), color), point


def test_文字が収まらなければジョブにせず400(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post(
        "/api/videos/layouts", json={"asset_id": asset_id, "title": "t", "bottom_text": "\n".join(["行"] * 20)}
    )

    assert response.status_code == 400
    assert "下部の文字が長すぎます" in response.json()["detail"]
    assert client.get("/api/jobs").json() == []


def test_設定の誤りはジョブにせず400(tmp_path, storage):
    write_settings(storage.layout_file, '[bottom]\nbackground = "nope"\n')
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post("/api/videos/layouts", json={"asset_id": asset_id, "title": "t"})

    assert response.status_code == 400
    assert "layout.toml の設定が正しくありません" in response.json()["detail"]


def test_素材が無ければ400():
    response = client.post("/api/videos/layouts", json={"asset_id": "0" * 32, "title": "t"})

    assert response.status_code == 400
    assert response.json() == {"detail": "中央に置く動画の素材が見つかりません"}


def upload_image(folder: Path, size: tuple[int, int] = (640, 360), color: str = "#FFFFFF") -> str:
    image = folder / "image.png"
    Image.new("RGB", size, color).save(image)
    return upload(image.read_bytes(), "image.png")


def test_画像を指定した長さの縦型の動画にする(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload_image(tmp_path, (641, 361))  # 奇数の大きさでも作れる

    job = compose_and_wait(
        {
            "asset_id": asset_id,
            "title": "写真",
            "image_seconds": 3,
            "subtitles": [{"start_seconds": 2, "end_seconds": 3, "text": "テロップ"}],
            "styles": RED_BAND,
        }
    )

    assert job["status"] == "done", job["error"]
    video = job["video"]
    assert (video["width"], video["height"], video["duration_seconds"]) == (1080, 1920, 3)
    saved = storage.video_dir / f"{video['id']}.mp4"
    assert near(frame(saved, 1).getpixel((10, 250)), RED)  # 上部
    assert near(frame(saved, 1).getpixel((10, 800)), "#FFFFFF")  # 中央の画像
    # 字幕は指定した時間だけ出る
    assert not has_color(frame(saved, 1), RED, 980, 1108)
    assert has_color(frame(saved, 2.5), RED, 980, 1108)


def test_画像に音声を重ねられる(tmp_path, storage):
    asset_id = upload_image(tmp_path)
    audio_id = upload(make_video(tmp_path, "64x64", seconds=4), "song.mp4")
    audio_path = asset_service.find_asset_file(audio_id)
    mp3 = tmp_path / "song.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(audio_path), "-vn", str(mp3)], check=True)
    song_id = upload(mp3.read_bytes(), "song.mp3")

    job = compose_and_wait({"asset_id": asset_id, "title": "t", "image_seconds": 2, "audio": {"asset_id": song_id}})

    assert job["status"] == "done", job["error"]
    saved = storage.video_dir / f"{job['video']['id']}.mp4"
    assert loudness(saved, 0.5, 1) > -40


def test_画像は長さが無ければ400(tmp_path):
    asset_id = upload_image(tmp_path)

    response = client.post("/api/videos/layouts", json={"asset_id": asset_id, "title": "t"})

    assert response.status_code == 400
    assert response.json() == {"detail": "中央に画像を置くときは、動画の長さ（秒）を指定してください"}


def test_画像の字幕は指定した長さを超えられない(tmp_path):
    asset_id = upload_image(tmp_path)

    response = client.post(
        "/api/videos/layouts",
        json={
            "asset_id": asset_id,
            "title": "t",
            "image_seconds": 2,
            "subtitles": [{"start_seconds": 1, "end_seconds": 5, "text": "a"}],
        },
    )

    assert response.status_code == 400
    assert "動画の長さ（2.0秒）を超えています" in response.json()["detail"]


def test_音声の素材は中央に置けない(tmp_path):
    audio_id = upload(make_video(tmp_path, "64x64"), "clip.mp4")
    mp3 = tmp_path / "a.mp3"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(asset_service.find_asset_file(audio_id)), "-vn", str(mp3)], check=True
    )
    asset_id = upload(mp3.read_bytes(), "a.mp3")

    response = client.post("/api/videos/layouts", json={"asset_id": asset_id, "title": "t"})

    assert response.status_code == 400
    assert response.json() == {"detail": "中央に置けるのは動画か画像の素材だけです"}


def test_タイトルが空なら422(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post("/api/videos/layouts", json={"asset_id": asset_id, "title": "  "})

    assert response.status_code == 422
    assert "タイトルを入力してください" in response.text


def test_組み立ての失敗はジョブに理由を残す(tmp_path, monkeypatch):
    from app import media

    asset_id = upload(make_video(tmp_path, "640x360"))

    def compose_layers(*args, **kwargs):
        raise media.MediaError("ffmpeg が失敗しました")

    monkeypatch.setattr(media, "compose_layers", compose_layers)
    job = compose_and_wait({"asset_id": asset_id, "title": "t"})

    assert job["status"] == "failed"
    assert job["error"] == "動画を組み立てられませんでした。もとの動画が壊れていないか確認してください"


def test_タスクの一覧に縦型レイアウトのジョブが並ぶ(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))
    job = compose_and_wait({"asset_id": asset_id, "title": "t"})

    assert [(j["id"], j["kind"]) for j in client.get("/api/jobs").json()] == [(job["id"], "layout")]


# --- 素材の一覧 ---


def test_素材の一覧を新しい順に返す(tmp_path, storage):
    first = upload(make_video(tmp_path, "640x360"))
    second = upload(make_video(tmp_path, "320x180"))
    # ファイルの更新日時で並べるので、確実に差を付ける
    old = storage.asset_dir / f"{first}.mp4"
    os.utime(old, (old.stat().st_atime - 10, old.stat().st_mtime - 10))

    assets = client.get("/api/assets").json()

    assert [asset["id"] for asset in assets] == [second, first]
    assert assets[0] == {
        "id": second,
        "kind": "video",
        "mime_type": "video/mp4",
        "url": f"/api/assets/{second}/file",
        "created_at": assets[0]["created_at"],
        "title": "",
        "artist": "",
        "filename": "clip.mp4",
    }
    # 保存した日時は、並べ替えに使った更新日時と同じ
    assert assets[1]["created_at"] < assets[0]["created_at"]


def test_素材が無ければ空の一覧():
    assert client.get("/api/assets").json() == []


# --- 文字の見た目の上書き（字幕を細かく設定） ---


def test_今の設定の文字の見た目を返す(storage):
    write_settings(storage.layout_file, '[bottom.text]\nsize = 50\nhighlight = "#000000"\n')

    info = client.get("/api/videos/layouts/styles").json()
    styles = info["styles"]

    assert info["saved"] is False
    assert info["file_styles"] == styles
    # 画面のプレビューが書き出す動画と同じ位置に文字を置けるよう、レイヤーの寸法も返す
    assert info["layout"]["top"]["height"] == LayoutSettings().top.height
    assert info["layout"]["subtitle"]["margin"] == LayoutSettings().subtitle.margin
    plain = {"color": "#FFFFFF", "family": "gothic", "shadow": False}
    assert styles["bottom"] == {**plain, "size": 50, "bold": False, "highlight": "#000000"}
    assert styles["title"] == {**plain, "size": 64, "bold": True, "highlight": ""}


def test_上書きは書いた項目だけ変える():
    styles = layout.TextStyles(bottom=layout.TextStyleOverride(size=60, highlight="#FF0000"))

    settings = layout.with_styles(LayoutSettings(), styles)

    assert settings.bottom.text.size == 60
    assert settings.bottom.text.highlight == "#FF0000"
    assert settings.bottom.text.color == "#FFFFFF"
    assert settings.bottom.text.max_lines == 12
    assert settings.top == LayoutSettings().top


def test_上書きが無ければ設定のまま():
    assert layout.with_styles(LayoutSettings(), None) == LayoutSettings()


@pytest.mark.parametrize(
    ("family", "bold", "name"),
    [
        ("gothic", False, ("Noto Sans CJK JP", "Regular")),
        ("gothic", True, ("Noto Sans CJK JP", "Bold")),
        ("mincho", False, ("Noto Serif CJK JP", "Regular")),
        ("mincho", True, ("Noto Serif CJK JP", "Bold")),
    ],
)
def test_書体と太さでフォントを選ぶ(family, bold, name):
    assert layout._font(TextStyle(size=40, color="#FFFFFF", family=family, bold=bold)).getname() == name


def test_帯を敷くと文字の後ろだけ帯の色になる():
    settings = layout.with_styles(
        LayoutSettings(), layout.TextStyles(bottom=layout.TextStyleOverride(highlight=RED, color=BLUE))
    )

    image = layout.render_bottom(settings, "歌詞").convert("RGB")

    # 文字は真ん中。帯は文字の左にはみ出すので、文字の少し左は帯の色、左端は背景の色のまま
    center_y = image.height // 2
    row = [image.getpixel((x, center_y)) for x in range(image.width)]
    first_band = next(x for x, pixel in enumerate(row) if near(pixel, RED))
    assert 300 < first_band < 540
    assert near(row[10], "#111111")
    assert any(near(pixel, BLUE) for pixel in row)


def test_帯を敷くと折り返す幅がその分狭くなる():
    plain = TextStyle(size=40, color="#FFFFFF", max_lines=10)
    banded = plain.model_copy(update={"highlight": RED})

    assert layout._text_width(960, plain) == 960
    assert layout._text_width(960, banded) == 960 - layout._band_padding(banded)[0] * 2


def test_上書きの色が読めなければ422(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post(
        "/api/videos/layouts",
        json={"asset_id": asset_id, "title": "t", "styles": {"bottom": {"color": "あか"}}},
    )

    assert response.status_code == 422
    assert "色として読めません" in response.text


def test_知らない書体は422(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post(
        "/api/videos/layouts", json={"asset_id": asset_id, "title": "t", "styles": {"title": {"family": "comic"}}}
    )

    assert response.status_code == 422


def test_上書きした見た目で組み立てる(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360"))

    job = compose_and_wait(
        {
            "asset_id": asset_id,
            "title": "t",
            "bottom_text": "歌詞",
            "styles": {"bottom": {"size": 80, "color": "#FFFFFF", "highlight": "#FFFF00"}},
        }
    )

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4")
    # 下部（1108〜1920）の真ん中の行に、黄色い帯がある。左端は下部の背景（青）のまま
    center_y = 1108 + (1920 - 1108) // 2
    row = [image.getpixel((x, center_y)) for x in range(0, 1080, 4)]
    assert any(near(pixel, "#FFFF00", tolerance=60) for pixel in row)
    assert near(image.getpixel((10, center_y)), BLUE)


def test_上書きで大きくして収まらなければ400(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post(
        "/api/videos/layouts",
        json={"asset_id": asset_id, "title": "t", "bottom_text": "一\n二\n三\n四\n五", "styles": {"bottom": {"size": 200}}},
    )

    assert response.status_code == 400
    assert "下部に文字が収まりません" in response.json()["detail"]
    assert "字幕の細かい設定" in response.json()["detail"]


def test_文字の見た目は1項目だけ書いてもよい(tmp_path):
    path = tmp_path / "layout.toml"
    write_settings(path, "[bottom.text]\nsize = 50\n")

    settings = layout.load_settings(path)

    assert settings.bottom.text.size == 50
    assert settings.bottom.text.color == "#FFFFFF"
    assert settings.bottom.text.max_lines == 12


def test_句読点は行の頭に置かずに前の行の末尾にぶら下げる():
    font_width = layout._font(STYLE).getlength("あ")
    # 「あ」がちょうど5文字入る幅。6文字目の「。」は次の行に送らない
    lines = layout._wrap("あああああ。いい", STYLE, int(font_width * 5), "文字")

    assert lines == ["あああああ。", "いい"]


def test_行の頭に置けない文字が先頭でも空の行は作らない():
    font_width = layout._font(STYLE).getlength("あ")

    assert layout._wrap("。。", STYLE, int(font_width * 1), "文字") == ["。。"]



# --- 時間指定の字幕 ---

RED_BAND = {"subtitle": {"highlight": RED, "color": BLUE}}


def has_color(image: Image.Image, color: str, top: int, bottom: int) -> bool:
    """y が top〜bottom の範囲に、その色の点があるか（4ピクセルおきに調べる）。"""
    return any(near(image.getpixel((x, y)), color) for y in range(top, bottom, 4) for x in range(0, 1080, 4))


def test_字幕は既定では指定した時間だけ中央の動画の下寄りに出る(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360", seconds=4))

    job = compose_and_wait(
        {
            "asset_id": asset_id,
            "title": "t",
            "subtitles": [{"start_seconds": 1, "end_seconds": 2, "text": "こんにちは"}],
            "styles": RED_BAND,
        }
    )

    assert job["status"] == "done", job["error"]
    video = storage.video_dir / f"{job['video']['id']}.mp4"
    # 中央の動画は 500〜1108。字幕は、その下寄り（下端から40px上に下端）に出る
    shown, hidden = frame(video, 1.5), frame(video, 3)
    assert has_color(shown, RED, 980, 1108)
    assert not has_color(shown, RED, 500, 900)
    assert not has_color(hidden, RED, 500, 1108)


def test_字幕を中央の動画の真ん中に出せる(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360", seconds=3))

    job = compose_and_wait(
        {
            "asset_id": asset_id,
            "title": "t",
            "subtitles": [{"start_seconds": 0, "end_seconds": 2.5, "text": "真ん中"}],
            "styles": {**RED_BAND, "subtitle_position": "center_middle"},
        }
    )

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4", 1)
    # 中央の動画は 500〜1108。真ん中（804）のあたりにだけ帯がある
    assert has_color(image, RED, 760, 850)
    assert not has_color(image, RED, 500, 720)
    assert not has_color(image, RED, 900, 1108)


def test_字幕を下部に出すこともできる(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360", seconds=3))

    job = compose_and_wait(
        {
            "asset_id": asset_id,
            "title": "t",
            "subtitles": [{"start_seconds": 0, "end_seconds": 2.5, "text": "下に出す"}],
            "styles": {**RED_BAND, "subtitle_position": "bottom"},
        }
    )

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4", 1)
    assert has_color(image, RED, 1108, 1920)
    assert not has_color(image, RED, 500, 1108)


def test_字幕の出す場所と見た目の初期値を返す(storage):
    write_settings(storage.layout_file, '[subtitle]\nposition = "bottom"\n[subtitle.text]\nsize = 40\n')

    styles = client.get("/api/videos/layouts/styles").json()["styles"]

    assert styles["subtitle_position"] == "bottom"
    assert styles["subtitle"] == {
        "size": 40, "color": "#FFFFFF", "family": "gothic", "bold": True, "highlight": "#000000", "shadow": False
    }


@pytest.mark.parametrize(
    ("subtitles", "message"),
    [
        ([{"start_seconds": 2, "end_seconds": 2, "text": "a"}], "1行目の字幕は、終了を開始より後にしてください"),
        ([{"start_seconds": 0, "end_seconds": 1, "text": "  "}], "1行目の字幕の文字を入力してください"),
        (
            [
                {"start_seconds": 5, "end_seconds": 7, "text": "a"},
                {"start_seconds": 0, "end_seconds": 1, "text": "b"},
                {"start_seconds": 6, "end_seconds": 8, "text": "c"},
            ],
            "1行目と3行目の字幕の時間が重なっています",
        ),
    ],
)
def test_字幕の誤りはジョブにせず422(tmp_path, subtitles, message):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post("/api/videos/layouts", json={"asset_id": asset_id, "title": "t", "subtitles": subtitles})

    assert response.status_code == 422
    assert message in response.text


def test_続けて出す字幕は重なりにしない(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))
    subtitles = [{"start_seconds": 0, "end_seconds": 1, "text": "a"}, {"start_seconds": 1, "end_seconds": 2, "text": "b"}]

    # 受け付けられること（202）は compose_and_wait が確かめる。裏の処理も終わるまで待つ
    job = compose_and_wait({"asset_id": asset_id, "title": "t", "subtitles": subtitles})

    assert job["status"] == "done", job["error"]


def test_動画の長さを超える字幕はジョブにせず400(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360", seconds=2))

    response = client.post(
        "/api/videos/layouts",
        json={"asset_id": asset_id, "title": "t", "subtitles": [{"start_seconds": 1, "end_seconds": 5, "text": "a"}]},
    )

    assert response.status_code == 400
    assert response.json()["detail"].startswith("1行目の字幕の終了（5秒）が、動画の長さ（2.0秒）を超えています")


def test_字幕を下部に出すときは下部の文字と一緒に使えない(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post(
        "/api/videos/layouts",
        json={
            "asset_id": asset_id,
            "title": "t",
            "bottom_text": "固定の文字",
            "subtitles": [{"start_seconds": 0, "end_seconds": 1, "text": "a"}],
            "styles": {"subtitle_position": "bottom"},
        },
    )

    assert response.status_code == 400
    assert "下部の文字は使えません" in response.json()["detail"]


def test_字幕を中央に出すなら下部の文字と一緒に使える(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    job = compose_and_wait(
        {
            "asset_id": asset_id,
            "title": "t",
            "bottom_text": "固定の文字",
            "subtitles": [{"start_seconds": 0, "end_seconds": 1, "text": "a"}],
        }
    )

    assert job["status"] == "done", job["error"]


def test_長すぎる字幕は何行目かを示す(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post(
        "/api/videos/layouts",
        json={"asset_id": asset_id, "title": "t", "subtitles": [{"start_seconds": 0, "end_seconds": 1, "text": "あ" * 100}]},
    )

    assert response.status_code == 400
    assert response.json()["detail"].startswith("1行目の字幕が長すぎます")


# --- 下部の文字の上下の位置 ---


def text_rows(image: Image.Image, color: str = "#FFFFFF") -> list[int]:
    """その色の文字がある行（y）の一覧。"""
    rgb = image.convert("RGB")
    return [y for y in range(rgb.height) if any(near(rgb.getpixel((x, y)), color) for x in range(0, rgb.width, 3))]


def test_下部の文字は既定で上下の真ん中に置く():
    settings = LayoutSettings()

    rows = text_rows(layout.render_bottom(settings, "歌詞"))

    middle = (rows[0] + rows[-1]) / 2
    assert middle == pytest.approx(settings.bottom_height / 2, abs=15)


def test_下部の文字をマイナスで上にずらせる():
    settings = layout.with_styles(LayoutSettings(), layout.TextStyles(bottom_shift_y=-200))

    rows = text_rows(layout.render_bottom(settings, "歌詞"))

    middle = (rows[0] + rows[-1]) / 2
    assert middle == pytest.approx(settings.bottom_height / 2 - 200, abs=15)


def test_layout_tomlでも下部の文字の位置を変えられる(tmp_path):
    path = tmp_path / "layout.toml"
    write_settings(path, "[bottom]\nshift_y = -150\n")

    settings = layout.load_settings(path)

    assert settings.bottom.shift_y == -150
    assert layout.current_styles(settings).bottom_shift_y == -150


def test_ずらしてはみ出すなら理由を出す():
    settings = layout.with_styles(LayoutSettings(), layout.TextStyles(bottom_shift_y=-400))

    with pytest.raises(LayoutError, match="下部の文字が上にはみ出します（上下の位置の調整: -400px）"):
        layout.render_bottom(settings, "歌詞")


def test_文字が無ければずらしてもエラーにしない():
    settings = layout.with_styles(LayoutSettings(), layout.TextStyles(bottom_shift_y=-1000))

    assert layout.render_bottom(settings, "").size == (1080, settings.bottom_height)


def test_画面から位置を変えて組み立てる(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360"))

    job = compose_and_wait(
        {
            "asset_id": asset_id,
            "title": "t",
            "bottom_text": "歌詞",
            "styles": {"bottom": {"highlight": RED}, "bottom_shift_y": -300},
        }
    )

    assert job["status"] == "done", job["error"]
    image = frame(storage.video_dir / f"{job['video']['id']}.mp4")
    # 下部は 1108〜1920（真ん中は 1514）。300 上げると、帯は 1214 のあたりに来る
    assert has_color(image, RED, 1170, 1260)
    assert not has_color(image, RED, 1400, 1920)


# --- 仕上がりのプレビュー ---


def preview(body: dict) -> Image.Image:
    response = client.post("/api/videos/layouts/preview", json=body)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "image/jpeg"
    return Image.open(io.BytesIO(response.content)).convert("RGB")


def test_プレビューは本番と同じ位置に重ねた1枚を返す(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360", seconds=4))
    body = {
        "asset_id": asset_id,
        "title": "t",
        "subtitles": [{"start_seconds": 1, "end_seconds": 2, "text": "字幕"}],
        "styles": RED_BAND,
    }

    shown = preview({**body, "at_seconds": 1.5})

    assert shown.size == (1080, 1920)
    assert near(shown.getpixel((10, 250)), RED)  # 上部
    assert near(shown.getpixel((10, 800)), "#FFFFFF")  # 中央の動画（白）
    assert near(shown.getpixel((10, 1500)), BLUE)  # 下部
    assert has_color(shown, RED, 980, 1108)  # 字幕の帯
    # 字幕の時間の外では、字幕は出ない
    assert not has_color(preview({**body, "at_seconds": 3}), RED, 500, 1108)


def test_画像のプレビューは画像を中央に置く(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload_image(tmp_path)

    shown = preview({"asset_id": asset_id, "title": "t", "image_seconds": 3, "at_seconds": 1})

    assert near(shown.getpixel((10, 800)), "#FFFFFF")


def test_画面いっぱいのプレビューは本番と同じく全体に広げる(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "360x640"))

    shown = preview({"asset_id": asset_id, "title": "t", "full_screen": True, "at_seconds": 1})

    for y in (100, 800, 1500, 1900):
        assert near(shown.getpixel((10, y)), "#FFFFFF"), y


def test_プレビューは本番と同じ誤りを返す(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post(
        "/api/videos/layouts/preview",
        json={"asset_id": asset_id, "title": "t", "bottom_text": "\n".join(["行"] * 20)},
    )

    assert response.status_code == 400
    assert "下部の文字が長すぎます" in response.json()["detail"]


def test_動画より後の時刻を指定しても最後のコマで見せる(tmp_path):
    asset_id = upload(make_video(tmp_path, "640x360", seconds=2))

    assert preview({"asset_id": asset_id, "title": "t", "at_seconds": 99}).size == (1080, 1920)


def test_プレビューではジョブも動画も作らない(tmp_path, storage):
    asset_id = upload(make_video(tmp_path, "640x360"))

    preview({"asset_id": asset_id, "title": "t"})

    assert client.get("/api/jobs").json() == []
    assert list(storage.video_dir.glob("*.mp4")) == []


# --- 画面で保存した文字の見た目 ---


def test_見た目を保存すると次からの既定になる(storage):
    current = client.get("/api/videos/layouts/styles").json()["styles"]
    changed = {**current, "title": {**current["title"], "size": 54, "highlight": "#FFF837"}, "bottom_shift_y": -260}

    response = client.put("/api/videos/layouts/styles", json=changed)

    assert response.status_code == 200, response.text
    info = client.get("/api/videos/layouts/styles").json()
    assert info["saved"] is True
    assert info["styles"] == changed
    # layout.toml の見た目は変わらない
    assert info["file_styles"] == current
    assert storage.layout_styles_file.is_file()


def test_保存した見た目を消すと_layout_tomlの見た目に戻る(storage):
    current = client.get("/api/videos/layouts/styles").json()["styles"]
    client.put("/api/videos/layouts/styles", json={**current, "bottom_shift_y": -100})

    info = client.delete("/api/videos/layouts/styles").json()

    assert info["saved"] is False
    assert info["styles"] == current
    assert not storage.layout_styles_file.exists()


def test_保存する見た目が正しくなければ422(storage):
    response = client.put("/api/videos/layouts/styles", json={"title": {"color": "あか"}})

    assert response.status_code == 422
    assert not storage.layout_styles_file.exists()


def test_細かく設定しなければ_保存した見た目で作る(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360", seconds=4))
    body = {"asset_id": asset_id, "title": "t", "subtitles": [{"start_seconds": 1, "end_seconds": 2, "text": "字幕"}]}
    # 保存する前は、字幕の帯は layout.toml のまま（赤ではない）
    assert not has_color(preview({**body, "at_seconds": 1.5}), RED, 500, 1108)

    client.put("/api/videos/layouts/styles", json=RED_BAND)

    assert has_color(preview({**body, "at_seconds": 1.5}), RED, 980, 1108)
    job = compose_and_wait(body)
    assert has_color(frame(storage.video_dir / f"{job['video']['id']}.mp4", 1.5), RED, 980, 1108)


def test_動画ごとに細かく設定したら_保存した見た目より優先する(tmp_path, storage):
    write_settings(storage.layout_file, COLORED)
    asset_id = upload(make_video(tmp_path, "640x360", seconds=4))
    client.put("/api/videos/layouts/styles", json=RED_BAND)
    body = {
        "asset_id": asset_id,
        "title": "t",
        "subtitles": [{"start_seconds": 1, "end_seconds": 2, "text": "字幕"}],
        "styles": {"subtitle": {"highlight": GREEN}},
    }

    shown = preview({**body, "at_seconds": 1.5})

    assert has_color(shown, GREEN, 980, 1108)
    assert not has_color(shown, RED, 500, 1108)


def test_保存したファイルが壊れていても_layout_tomlの見た目で動く(storage):
    storage.layout_styles_file.write_text("{壊れた", encoding="utf-8")

    info = client.get("/api/videos/layouts/styles").json()

    assert info["saved"] is False
    assert info["styles"] == info["file_styles"]


# ---- 重ねる音声


def make_audio(folder: Path, seconds: float, name: str = "beat.mp3") -> bytes:
    """ffmpeg で、seconds 秒の音声を作る。"""
    path = folder / name
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=880", "-t", f"{seconds:g}", str(path)],
        check=True,
    )
    return path.read_bytes()


def make_silent_video(folder: Path, seconds: float) -> bytes:
    path = folder / "silent.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=white:size=640x360:rate=10"]
        + ["-t", f"{seconds:g}", "-pix_fmt", "yuv420p", "-c:v", "libx264", str(path)],
        check=True,
    )
    return path.read_bytes()


def output_of(job: dict, storage: Settings) -> Path:
    return storage.video_dir / f"{job['video']['id']}.mp4"


def test_音声を重ねて縦型にでき_長さは動画に合わせる(tmp_path, storage):
    asset_id = upload(make_silent_video(tmp_path, 2))
    audio_id = upload(make_audio(tmp_path, 5), "beat.mp3")

    job = compose_and_wait({"asset_id": asset_id, "title": "t", "audio": {"asset_id": audio_id}})

    assert job["status"] == "done", job
    assert job["audio_asset_id"] == audio_id
    path = output_of(job, storage)
    # もとの動画は無音でも、重ねた音声が入る。長さは動画に合わせて切る
    assert media.audio_seconds(path) == pytest.approx(2, abs=0.2)
    assert loudness(path, 0.2, 1) > -40


def test_音声を重ねなければ今までどおりもとの動画の音だけ(tmp_path, storage):
    asset_id = upload(make_silent_video(tmp_path, 2))

    job = compose_and_wait({"asset_id": asset_id, "title": "t"})

    assert job["audio_asset_id"] is None
    assert "audio" not in media.stream_starts(output_of(job, storage))


def test_もとの音を消して_音声の途中から使える(tmp_path, storage):
    asset_id = upload(make_video(tmp_path, "640x360", 2))
    # 前半1秒は無音、後半は音のある音声
    audio = tmp_path / "late.mp3"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=880:duration=3"]
        + ["-af", "adelay=1000:all=1", str(audio)],
        check=True,
    )
    audio_id = upload(audio.read_bytes(), "late.mp3")

    muted = compose_and_wait(
        {"asset_id": asset_id, "title": "t", "audio": {"asset_id": audio_id, "keep_original": False}}
    )
    skipped = compose_and_wait(
        {
            "asset_id": asset_id,
            "title": "t",
            "audio": {"asset_id": audio_id, "keep_original": False, "start_seconds": 1},
        }
    )

    # もとの動画の音（440Hz）は消え、音声の無音の前半だけが聞こえる
    assert loudness(output_of(muted, storage), 0.1, 0.7) < -80
    # 1秒目から使えば、最初から音がある
    assert loudness(output_of(skipped, storage), 0.1, 0.7) > -40


def test_使えない音声なら_ジョブにせず理由を返す(tmp_path, storage):
    asset_id = upload(make_video(tmp_path, "640x360"))

    response = client.post(
        "/api/videos/layouts", json={"asset_id": asset_id, "title": "t", "audio": {"asset_id": asset_id}}
    )

    assert response.status_code == 400
    assert response.json()["detail"] == "重ねる音声には、音声の素材を選んでください"
    assert client.get("/api/jobs").json() == []
