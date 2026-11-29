"""YouTube からの取り込みを、YouTube に接続せずに確かめる。

yt-dlp を呼ぶ部分（app.youtube の fetch_info と download_section）は差し替える。
変換には、コンテナに入っている本物の ffmpeg を使う。
"""

import json
import subprocess
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from yt_dlp.utils import DownloadError, ExtractorError, GeoRestrictedError

from app import media, youtube
from app.config import Settings
from app.main import app
from app.services import asset as asset_service
from app.services import video_job, youtube_import
from app.youtube import VideoInfo, YoutubeError

client = TestClient(app)

VIDEO_ID = "aqz-KE-bpKQ"
URL = f"https://www.youtube.com/watch?v={VIDEO_ID}"
INFO = VideoInfo(
    video_id=VIDEO_ID,
    title="Big Buck Bunny",
    channel="Blender",
    duration_seconds=120.0,
    thumbnail_url="https://i.ytimg.com/vi/aqz-KE-bpKQ/maxresdefault.jpg",
)


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """素材の保存先を一時フォルダーにし、ジョブの記録を空にする。"""
    settings = Settings(_env_file=None, asset_dir=tmp_path / "assets")
    monkeypatch.setattr(asset_service, "get_settings", lambda: settings)
    youtube_import.runner.clear()
    video_job.runner.clear()
    yield settings
    youtube_import.runner.clear()
    video_job.runner.clear()


@pytest.fixture
def fake_youtube(monkeypatch):
    """YouTube の代わり。情報は INFO を返し、ダウンロードは ffmpeg で作った VP9 の動画（YouTube の形式に近い）を置く。"""
    calls = []

    def fetch_info(video_id):
        calls.append(("info", video_id))
        return INFO

    def download_section(video_id, start_seconds, end_seconds, work_dir: Path, **kwargs):
        calls.append(("download", video_id, start_seconds, end_seconds))
        path = work_dir / "source.webm"
        make_source(path, end_seconds - start_seconds)
        return path, 0.0

    monkeypatch.setattr(youtube, "fetch_info", fetch_info)
    monkeypatch.setattr(youtube, "download_section", download_section)
    return calls


def make_source(path: Path, seconds: float, *, video_delay: float = 0) -> None:
    """YouTube から取れる形式に近い、VP9・Opus の動画を作る。video_delay だけ映像を遅らせて始められる。"""
    delay = ["-itsoffset", f"{video_delay:g}"] if video_delay else []
    codecs = ["-c:v", "libx264", "-c:a", "aac"] if path.suffix == ".mp4" else ["-c:v", "libvpx-vp9", "-c:a", "libopus"]
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", *delay, "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10"]
        + ["-f", "lavfi", "-i", "sine=frequency=440", "-t", f"{seconds:g}", *codecs, str(path)],
        check=True,
    )


def import_and_wait(body: dict) -> dict:
    """取り込みを依頼し、裏の処理が終わるまで待って、終わったジョブを返す。"""
    response = client.post("/api/assets/youtube", json=body)
    assert response.status_code == 202, response.text
    job = response.json()
    deadline = time.monotonic() + 30
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.05)
        job = client.get(f"/api/assets/youtube/jobs/{job['id']}").json()
    return job


def probe(path: Path) -> dict:
    output = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,codec_type:format=duration", "-of", "json"]
        + [str(path)],
        capture_output=True,
        check=True,
    ).stdout
    return json.loads(output)


# --- URL の判定 ---


@pytest.mark.parametrize(
    "url",
    [
        f"https://www.youtube.com/watch?v={VIDEO_ID}",
        f"https://youtube.com/watch?v={VIDEO_ID}&t=30s",
        f"https://m.youtube.com/watch?v={VIDEO_ID}",
        f"https://www.youtube.com/watch?v={VIDEO_ID}&list=PL0123456789",
        f"https://youtu.be/{VIDEO_ID}",
        f"https://youtu.be/{VIDEO_ID}?si=abc",
        f"https://www.youtube.com/shorts/{VIDEO_ID}",
        f"www.youtube.com/watch?v={VIDEO_ID}",
        f"  https://youtu.be/{VIDEO_ID}  ",
    ],
)
def test_動画のURLからIDを取り出す(url):
    assert youtube.parse_video_id(url) == VIDEO_ID


@pytest.mark.parametrize(
    ("url", "message"),
    [
        ("https://www.youtube.com/playlist?list=PL0123456789", "再生リストは取り込めません"),
        (f"https://www.youtube.com/live/{VIDEO_ID}", "ライブ配信のURLは取り込めません"),
        ("https://vimeo.com/123456", "YouTubeの動画のURL"),
        ("https://www.youtube.com/watch?v=short", "YouTubeの動画のURL"),
        ("https://www.youtube.com/@channel", "YouTubeの動画のURL"),
        ("YouTubeの動画", "YouTubeの動画のURL"),
    ],
)
def test_受け付けないURLは理由を返す(url, message):
    with pytest.raises(YoutubeError, match=message):
        youtube.parse_video_id(url)


# --- yt-dlp の失敗の見分け ---


def download_error(message: str, original: Exception | None = None) -> DownloadError:
    original = original or ExtractorError(message, expected=True)
    return DownloadError(f"ERROR: [youtube] {VIDEO_ID}: {message}", (type(original), original, None))


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Private video. Sign in if you've been granted access to this video", "非公開の動画"),
        ("Sign in to confirm you’re not a bot. Use --cookies-from-browser", "自動アクセスと判定"),
        ("Sign in to confirm your age. This video may be inappropriate for some users.", "年齢制限"),
        ("Join this channel to get access to members-only content like this video", "メンバー限定"),
        ("The uploader has not made this video available in your country", "この地域では見られない"),
        ("This live event will begin in 3 hours.", "ライブ配信中や配信前"),
        ("Premieres in 2 days", "ライブ配信中や配信前"),
        ("This video is unavailable", "削除されたか、存在しません"),
        ("Video unavailable. This video has been removed by the uploader", "削除されたか、存在しません"),
        ("This video is no longer available due to a copyright claim", "削除されたか、存在しません"),
        ("Requested format is not available. Use --list-formats", "取得できる形式"),
        ("Unable to download webpage: <urlopen error timed out>", "YouTubeにつながりませんでした"),
        ("Unable to download webpage: HTTP Error 503: Service Unavailable", "YouTubeにつながりませんでした"),
        ("Unable to download webpage: HTTP Error 429: Too Many Requests", "アクセスが多すぎる"),
        ("ffmpeg exited with code 1", "切り出せませんでした"),
    ],
)
def test_ytdlpの失敗を利用者向けの文面にする(message, expected):
    assert expected in youtube.explain(download_error(message))


def test_地域制限は例外の種類で見分ける():
    error = download_error("blocked", GeoRestrictedError("blocked"))

    assert youtube.explain(error) == "この地域では見られない動画です"


def test_通信の例外は文面に関係なくつながらないと返す():
    error = download_error("something", TimeoutError("read"))

    assert "つながりませんでした" in youtube.explain(error)


def test_見分けられない失敗はNoneを返す():
    assert youtube.explain(download_error("Something strange happened")) is None


# --- 動画の情報 ---


def test_取り込む前に動画の情報を返す(fake_youtube):
    response = client.get("/api/assets/youtube/info", params={"url": f"https://youtu.be/{VIDEO_ID}"})

    assert response.status_code == 200
    assert response.json() == {
        "video_id": VIDEO_ID,
        "url": URL,
        "title": "Big Buck Bunny",
        "channel": "Blender",
        "duration_seconds": 120.0,
        "thumbnail_url": INFO.thumbnail_url,
    }
    assert fake_youtube == [("info", VIDEO_ID)]


def test_URLの形が違えばYouTubeに問い合わせずに400(fake_youtube):
    response = client.get("/api/assets/youtube/info", params={"url": "https://vimeo.com/123"})

    assert response.status_code == 400
    assert "YouTubeの動画のURL" in response.json()["detail"]
    assert fake_youtube == []


def test_取り込めない動画は理由を400で返す(monkeypatch):
    def fetch_info(video_id):
        raise YoutubeError("非公開の動画は取り込めません")

    monkeypatch.setattr(youtube, "fetch_info", fetch_info)
    response = client.get("/api/assets/youtube/info", params={"url": URL})

    assert response.status_code == 400
    assert response.json() == {"detail": "非公開の動画は取り込めません"}


def test_見分けられない失敗はログを見るよう案内する(monkeypatch, caplog):
    def fetch_info(video_id):
        raise RuntimeError("想定外")

    monkeypatch.setattr(youtube, "fetch_info", fetch_info)
    response = client.get("/api/assets/youtube/info", params={"url": URL})

    assert response.status_code == 400
    assert "docker compose logs backend" in response.json()["detail"]
    assert "想定外" in caplog.text


# --- 取り込み ---


def test_範囲を切り出してmp4にし素材として保存する(fake_youtube, storage):
    job = import_and_wait({"url": f"https://youtu.be/{VIDEO_ID}", "start_seconds": 10, "end_seconds": 13.5})

    assert job["status"] == "done", job["error"]
    assert job["kind"] == "youtube_import"
    assert job["title"] == "Big Buck Bunny"
    assert job["channel"] == "Blender"
    assert job["url"] == URL
    assert (job["start_seconds"], job["end_seconds"]) == (10, 13.5)
    assert job["error"] is None
    asset = job["asset"]
    assert asset == {
        "id": asset["id"],
        "kind": "video",
        "mime_type": "video/mp4",
        "url": f"/api/assets/{asset['id']}/file",
        "created_at": asset["created_at"],
        "title": "Big Buck Bunny",
        "artist": "Blender",
        "filename": "",
    }
    assert fake_youtube == [("info", VIDEO_ID), ("download", VIDEO_ID, 10, 13.5)]

    # ブラウザーでもAIでも扱える H.264・AAC になっている
    saved = storage.asset_dir / f"{asset['id']}.mp4"
    streams = {stream["codec_type"]: stream["codec_name"] for stream in probe(saved)["streams"]}
    assert streams == {"video": "h264", "audio": "aac"}
    assert float(probe(saved)["format"]["duration"]) == pytest.approx(3.5, abs=0.2)

    # 取り込んだ素材は、アップロードした素材と同じように取得できる
    assert client.get(asset["url"]).headers["content-type"] == "video/mp4"
    # 一覧でも、もとの動画のタイトルとチャンネル名が分かる（取り込み済みの一覧で見分けるため）
    listed = next(item for item in client.get("/api/assets").json() if item["id"] == asset["id"])
    assert (listed["title"], listed["artist"]) == ("Big Buck Bunny", "Blender")


def test_範囲が動画の長さを超えていたら失敗にする(fake_youtube, storage):
    job = import_and_wait({"url": URL, "start_seconds": 100, "end_seconds": 130})

    assert job["status"] == "failed"
    assert job["error"] == "指定した範囲（1:40〜2:10）が、動画の長さ（2:00）を超えています"
    assert job["asset"] is None
    assert ("download", VIDEO_ID, 100, 130) not in fake_youtube


def test_ダウンロードの失敗は理由をジョブに残す(fake_youtube, monkeypatch):
    def download_section(*args, **kwargs):
        raise YoutubeError("YouTubeにつながりませんでした。ネットワークを確認して、もう一度試してください")

    monkeypatch.setattr(youtube, "download_section", download_section)
    job = import_and_wait({"url": URL, "start_seconds": 0, "end_seconds": 5})

    assert job["status"] == "failed"
    assert job["error"].startswith("YouTubeにつながりませんでした")


def test_想定外の失敗は文面を見せずログに残す(fake_youtube, monkeypatch, caplog):
    def download_section(*args, **kwargs):
        raise RuntimeError("内部の詳細")

    monkeypatch.setattr(youtube, "download_section", download_section)
    job = import_and_wait({"url": URL, "start_seconds": 0, "end_seconds": 5})

    assert job["status"] == "failed"
    assert "内部の詳細" not in job["error"]
    assert "docker compose logs backend" in job["error"]
    assert "YouTube取り込みのジョブで想定外のエラー" in caplog.text
    assert "内部の詳細" in caplog.text


def test_変換できなければ失敗にする(fake_youtube, monkeypatch):
    def download_section(video_id, start_seconds, end_seconds, work_dir: Path, **kwargs):
        path = work_dir / "source.webm"
        path.write_bytes(b"not a video")
        return path, 0.0

    monkeypatch.setattr(youtube, "download_section", download_section)
    job = import_and_wait({"url": URL, "start_seconds": 0, "end_seconds": 5})

    assert job["status"] == "failed"
    assert job["error"] == "動画を mp4 に変換できませんでした。もう一度試してください"


def test_ジョブの開始と終了をログに出す(fake_youtube, caplog):
    caplog.set_level("INFO", logger="app")
    job = import_and_wait({"url": URL, "start_seconds": 0, "end_seconds": 2})

    assert f"YouTube取り込みのジョブを開始: ジョブID={job['id']}" in caplog.text
    assert f"YouTube取り込みのジョブが終了: ジョブID={job['id']} 状態=done" in caplog.text


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"url": URL, "start_seconds": 0, "end_seconds": 91}, "90秒まで"),
        ({"url": URL, "start_seconds": 10, "end_seconds": 10.5}, "1秒以上あと"),
        ({"url": URL, "start_seconds": 10, "end_seconds": 5}, "1秒以上あと"),
        ({"url": URL, "start_seconds": -1, "end_seconds": 5}, "greater than or equal to 0"),
    ],
)
def test_範囲の誤りはジョブにせず422(fake_youtube, body, message):
    response = client.post("/api/assets/youtube", json=body)

    assert response.status_code == 422
    assert message in response.text
    assert client.get("/api/jobs").json() == []


def test_URLの形が違えばジョブにせず400(fake_youtube):
    response = client.post("/api/assets/youtube", json={"url": "https://vimeo.com/1", "start_seconds": 0, "end_seconds": 5})

    assert response.status_code == 400
    assert client.get("/api/jobs").json() == []


def test_存在しないジョブは404():
    assert client.get("/api/assets/youtube/jobs/nothing").status_code == 404


# --- タスクの一覧 ---


def test_タスクの一覧に動画と取り込みのジョブが新しい順に並ぶ(fake_youtube, monkeypatch):
    from app.agents import video_maker
    from app.services import video as video_service

    monkeypatch.setattr(video_maker, "generate_video", lambda prompt, **kwargs: b"mp4")
    monkeypatch.setattr(video_service, "get_settings", lambda: Settings(_env_file=None, video_dir=Path("/tmp/videos")))
    script = {"title": "台本", "scenes": [{"narration": "a", "visual": "b", "seconds": 5}]}

    first = import_and_wait({"url": URL, "start_seconds": 0, "end_seconds": 2})
    second = client.post("/api/videos", json={"script": script}).json()

    jobs = client.get("/api/jobs").json()
    assert [(job["id"], job["kind"]) for job in jobs] == [(second["id"], "video"), (first["id"], "youtube_import")]



# --- 映像の始まりのずれ（最初が止まって見える問題） ---


def test_前に余分に取ったぶんを変換のときに正確に切り落とす(fake_youtube, monkeypatch, storage):
    received = {}

    def download_section(video_id, start_seconds, end_seconds, work_dir: Path, **kwargs):
        received.update(kwargs)
        # 開始位置の5秒前から取れた、という形にする
        path = work_dir / "source.webm"
        make_source(path, 5 + end_seconds - start_seconds)
        return path, 5.0

    monkeypatch.setattr(youtube, "download_section", download_section)
    job = import_and_wait({"url": URL, "start_seconds": 20, "end_seconds": 23})

    assert job["status"] == "done", job["error"]
    assert received["preroll_seconds"] == 15
    assert received["force_keyframes"] is False
    saved = storage.asset_dir / f"{job['asset']['id']}.mp4"
    assert float(probe(saved)["format"]["duration"]) == pytest.approx(3, abs=0.2)
    assert media.stream_starts(saved)["video"] == pytest.approx(0, abs=0.05)


def test_映像が遅れて始まったら切れ目で作り直して取り直す(fake_youtube, monkeypatch, storage, caplog):
    forced = []

    def download_section(video_id, start_seconds, end_seconds, work_dir: Path, **kwargs):
        forced.append(kwargs["force_keyframes"])
        path = work_dir / "source.mp4"
        # 1回目は、映像が音声より2秒遅れて始まる（区切りのコマが開始位置より後にあった）
        make_source(path, end_seconds - start_seconds, video_delay=0 if kwargs["force_keyframes"] else 2)
        return path, 0.0

    monkeypatch.setattr(youtube, "download_section", download_section)
    job = import_and_wait({"url": URL, "start_seconds": 0, "end_seconds": 4})

    assert job["status"] == "done", job["error"]
    assert forced == [False, True]
    assert "映像が遅れて始まるので、切れ目で作り直して取り直します" in caplog.text
    saved = storage.asset_dir / f"{job['asset']['id']}.mp4"
    assert media.stream_starts(saved)["video"] == pytest.approx(0, abs=0.05)


def test_取り直しても映像が遅れていれば失敗にする(fake_youtube, monkeypatch):
    def download_section(video_id, start_seconds, end_seconds, work_dir: Path, **kwargs):
        path = work_dir / "source.mp4"
        make_source(path, end_seconds - start_seconds, video_delay=2)
        return path, 0.0

    monkeypatch.setattr(youtube, "download_section", download_section)
    job = import_and_wait({"url": URL, "start_seconds": 0, "end_seconds": 4})

    assert job["status"] == "failed"
    assert job["error"] == "映像の始まりを正しく取り出せませんでした。開始の位置を少しずらして試してください"
