"""素材（画像・動画・音声）の受け取りと、台本・動画のエージェントへの受け渡しを、AIを呼ばずに確かめる。

素材の加工には、コンテナに入っている本物の ffmpeg を使う。
"""

import base64
import subprocess
import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from langchain_core.runnables import RunnableLambda

from app import llm, media
from app.agents import script_writer, video_maker
from app.config import Settings
from app.main import app
from app.schemas.asset import AssetKind, VideoReference
from app.schemas.script import Script
from app.services import asset as asset_service
from app.services import video as video_service
from app.services import video_job
from tests.script_samples import sample_script

client = TestClient(app)

FAKE_SCRIPT = Script.model_validate(sample_script(5))
SCRIPT = sample_script(8)
JPEG_HEAD = b"\xff\xd8"


@pytest.fixture(scope="module")
def samples(tmp_path_factory):
    """ffmpeg で作った、小さな画像（PNG）と5秒の動画（MP4）と2秒の音声（MP3）の中身。"""
    folder = tmp_path_factory.mktemp("samples")
    image, video, audio = folder / "image.png", folder / "video.mp4", folder / "audio.mp3"
    quiet = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi"]
    subprocess.run([*quiet, "-i", "testsrc=size=320x240", "-frames:v", "1", str(image)], check=True)
    subprocess.run([*quiet, "-i", "testsrc=size=320x240:rate=10", "-t", "5", str(video)], check=True)
    subprocess.run([*quiet, "-i", "sine=frequency=440", "-t", "2", str(audio)], check=True)
    return SimpleNamespace(image=image.read_bytes(), video=video.read_bytes(), audio=audio.read_bytes())


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """素材と動画の保存先を一時フォルダーにし、ジョブの記録を空にする。"""
    settings = Settings(_env_file=None, asset_dir=tmp_path / "assets", video_dir=tmp_path / "videos")
    monkeypatch.setattr(asset_service, "get_settings", lambda: settings)
    monkeypatch.setattr(video_service, "get_settings", lambda: settings)
    video_job.runner.clear()
    yield settings
    video_job.runner.clear()


def upload(name: str, content: bytes, content_type: str = "application/octet-stream") -> dict:
    response = client.post("/api/assets", files={"file": (name, content, content_type)})
    assert response.status_code == 201, response.text
    return response.json()


def test_画像を受け取って保存し取得できる(samples):
    asset = upload("photo.png", samples.image, "image/png")

    assert asset == {
        "id": asset["id"],
        "kind": "image",
        "mime_type": "image/png",
        "url": f"/api/assets/{asset['id']}/file",
        "created_at": asset["created_at"],
        # YouTube から取り込んだ動画でなければ、もとの動画のタイトル・チャンネル名は空
        "title": "",
        "artist": "",
        # アップロードしたときのファイル名は残す
        "filename": "photo.png",
    }
    file_response = client.get(asset["url"])
    assert file_response.headers["content-type"] == "image/png"
    assert file_response.content == samples.image
    assert client.get(f"/api/assets/{asset['id']}").json() == asset


def test_動画を受け取る(samples):
    asset = upload("clip.MP4", samples.video)

    assert (asset["kind"], asset["mime_type"]) == ("video", "video/mp4")


def test_音声を受け取る(samples):
    asset = upload("beat.mp3", samples.audio)

    assert (asset["kind"], asset["mime_type"], asset["filename"]) == ("audio", "audio/mpeg", "beat.mp3")
    assert [a["id"] for a in client.get("/api/assets").json()] == [asset["id"]]


def test_拡張子が無くても送られてきた種類で受け取る(samples):
    assert upload("blob", samples.image, "image/png")["kind"] == "image"


@pytest.mark.parametrize(
    ("name", "content", "message"),
    [
        ("memo.txt", b"hello", "使えるのは"),
        ("empty.png", b"", "空です"),
        ("broken.png", b"not an image", "読み込めませんでした"),
        ("broken.mp4", b"not a video", "読み込めませんでした"),
        ("broken.mp3", b"not a sound", "読み込めませんでした"),
    ],
)
def test_使えないファイルは400で理由を返し保存しない(storage, name, content, message):
    response = client.post("/api/assets", files={"file": (name, content, "application/octet-stream")})

    assert response.status_code == 400
    assert message in response.json()["detail"]
    assert not storage.asset_dir.exists() or list(storage.asset_dir.iterdir()) == []


def test_大きすぎるファイルは400(samples, monkeypatch):
    monkeypatch.setitem(asset_service.MAX_BYTES, AssetKind.IMAGE, 10)

    response = client.post("/api/assets", files={"file": ("photo.png", samples.image, "image/png")})

    assert response.status_code == 400
    assert "までです" in response.json()["detail"]


def test_存在しない素材は404():
    assert client.get(f"/api/assets/{'0' * 32}/file").status_code == 404
    assert client.get("/api/assets/..%2Fsecret/file").status_code == 404


# ---- 名前


def rename(asset_id: str, title: str):
    return client.patch(f"/api/assets/{asset_id}", json={"title": title})


def test_素材に名前を付けて変えて空に戻せる(samples):
    asset = upload("photo.png", samples.image, "image/png")

    # 前後の空白は除く。ファイル名など、ほかの項目は変わらない
    response = rename(asset["id"], "  商品の写真 ")
    assert response.status_code == 200
    assert response.json() == {**asset, "title": "商品の写真"}
    assert client.get("/api/assets").json() == [{**asset, "title": "商品の写真"}]

    assert rename(asset["id"], "表紙").json() == {**asset, "title": "表紙"}

    # 空（空白だけ）なら名前を消し、ファイル名だけに戻す
    assert rename(asset["id"], "  ").json() == asset
    assert client.get(f"/api/assets/{asset['id']}").json() == asset


def test_取り込んだ動画の名前を変えてもチャンネル名は残る(samples, tmp_path):
    source = tmp_path / "import.mp4"
    source.write_bytes(samples.video)
    asset = asset_service.save_video_file(source, title="Big Buck Bunny", artist="Blender")

    renamed = rename(asset.id, "うさぎ").json()
    assert (renamed["title"], renamed["artist"]) == ("うさぎ", "Blender")

    cleared = rename(asset.id, "").json()
    assert (cleared["title"], cleared["artist"]) == ("", "Blender")


def test_情報のファイルが無い素材にも名前を付けられる(samples, tmp_path, storage):
    source = tmp_path / "import.mp4"
    source.write_bytes(samples.video)
    asset = asset_service.save_video_file(source)
    assert not (storage.asset_dir / f"{asset.id}.json").exists()

    assert rename(asset.id, "うさぎ").json()["title"] == "うさぎ"
    assert client.get(f"/api/assets/{asset.id}").json()["title"] == "うさぎ"


def test_無い素材の名前は変えられず404():
    response = rename("0" * 32, "名前")

    assert response.status_code == 404
    assert "素材が見つかりません" in response.json()["detail"]


def test_名前は200文字まで(samples):
    asset = upload("photo.png", samples.image, "image/png")

    assert rename(asset["id"], "あ" * 201).status_code == 422
    assert client.get(f"/api/assets/{asset['id']}").json()["title"] == ""
    # 数えるのは、前後の空白を除いたあと
    assert rename(asset["id"], f" {'あ' * 200} ").json()["title"] == "あ" * 200


# ---- 台本


@pytest.fixture
def fake_model(monkeypatch):
    """get_chat_model の代わり。受け取ったメッセージを記録し、固定の台本を返す。"""
    calls = []

    class FakeChatModel:
        def with_structured_output(self, schema, **kwargs):
            return RunnableLambda(lambda messages: calls.append(messages) or FAKE_SCRIPT)

    monkeypatch.setattr(script_writer, "get_chat_model", lambda provider=None: FakeChatModel())
    return calls


def test_台本を作るAIに素材を番号を付けて見せる(samples, fake_model):
    image, video = upload("photo.png", samples.image), upload("clip.mp4", samples.video)

    response = client.post("/api/scripts", json={"theme": "商品紹介", "asset_ids": [image["id"], video["id"]]})

    assert response.status_code == 200
    content = fake_model[0][1][1]
    kinds = [block["type"] for block in content]
    # 依頼文、参考1の見出しと画像1枚、参考2の見出しと動画から抜き出した4コマ
    assert kinds == ["text", "text", "image_url", "text", *["image_url"] * 4]
    assert "参考素材: この後ろに2点を添付しています（参考1〜参考2）" in content[0]["text"]
    assert content[1]["text"] == "参考1（画像）"
    assert content[3]["text"] == "参考2（動画。再生順に抜き出した4コマ）"
    for block in content:
        if block["type"] == "image_url":
            prefix, data = block["image_url"]["url"].split(",", 1)
            assert prefix == "data:image/jpeg;base64"
            assert base64.b64decode(data).startswith(JPEG_HEAD)


def test_素材が無ければ台本の依頼文は文章だけ(fake_model):
    client.post("/api/scripts", json={"theme": "商品紹介"})

    assert isinstance(fake_model[0][1][1], str)
    assert "参考素材" not in fake_model[0][1][1]


def test_台本に付けた素材が見つからなければ400(fake_model):
    response = client.post("/api/scripts", json={"theme": "商品紹介", "asset_ids": ["0" * 32]})

    assert response.status_code == 400
    assert "参考1の素材が見つかりません" in response.json()["detail"]
    assert fake_model == []


def test_IDの形でない素材は422(fake_model):
    assert client.post("/api/scripts", json={"theme": "t", "asset_ids": ["../x"]}).status_code == 422
    assert client.post("/api/videos", json={"script": SCRIPT, "asset_ids": ["../x"]}).status_code == 422


# ---- 動画


def wait(job: dict) -> dict:
    deadline = time.monotonic() + 20
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.01)
        job = client.get(f"/api/videos/jobs/{job['id']}").json()
    return job


@pytest.fixture
def fake_generate(monkeypatch):
    """generate_video の代わり。受け取った素材を、ファイルが消される前にその場で調べて記録する。"""
    calls = []

    def generate_video(prompt, *, aspect_ratio, duration_seconds, references=None):
        seen = [
            {
                "number": r.number,
                "kind": r.kind.value,
                "mime_type": r.mime_type,
                "jpeg": r.path.read_bytes().startswith(JPEG_HEAD),
                "seconds": round(media.video_seconds(r.path)) if r.kind is AssetKind.VIDEO else None,
            }
            for r in references or []
        ]
        calls.append({"prompt": prompt, "references": seen, "passed": references is not None})
        return b"mp4"

    monkeypatch.setattr(video_maker, "generate_video", generate_video)
    return calls


def test_動画を作るAIに同じ並びの素材を渡す(samples, fake_generate):
    image, video = upload("photo.png", samples.image), upload("clip.mp4", samples.video)

    response = client.post("/api/videos", json={"script": SCRIPT, "asset_ids": [image["id"], video["id"]]})

    assert response.status_code == 202
    assert wait(response.json())["status"] == "done"
    assert fake_generate[0]["references"] == [
        {"number": 1, "kind": "image", "mime_type": "image/jpeg", "jpeg": True, "seconds": None},
        # 5秒の動画は、モデルが参考にできる3秒に切って渡す
        {"number": 2, "kind": "video", "mime_type": "video/mp4", "jpeg": False, "seconds": 3},
    ]
    prompt = fake_generate[0]["prompt"]
    assert "# Reference material" in prompt
    assert "- Reference 1 (参考1): image\n- Reference 2 (参考2): video clip" in prompt


def test_素材が無ければ動画の依頼は今までどおり(fake_generate):
    assert wait(client.post("/api/videos", json={"script": SCRIPT}).json())["status"] == "done"

    assert fake_generate[0]["passed"] is False
    assert "Reference material" not in fake_generate[0]["prompt"]


def test_参考にできる数を超えていたらジョブを始めずに400(samples, fake_generate):
    videos = [upload("clip.mp4", samples.video)["id"] for _ in range(2)]
    long_script = sample_script(12)

    response = client.post("/api/videos", json={"script": long_script, "asset_ids": videos})

    assert response.status_code == 400
    assert "参考にできる動画は1本まで" in response.json()["detail"]
    assert client.get("/api/videos/jobs").json() == []

    images = [upload("photo.png", samples.image)["id"] for _ in range(7)]
    response = client.post("/api/videos", json={"script": SCRIPT, "asset_ids": images})
    assert response.status_code == 400
    assert "画像は6枚まで" in response.json()["detail"]


def test_音声は台本にも動画にも参考にできない(samples, fake_model, fake_generate):
    audio = upload("beat.mp3", samples.audio)["id"]

    for path, body in [("/api/scripts", {"theme": "t"}), ("/api/videos", {"script": SCRIPT})]:
        response = client.post(path, json={**body, "asset_ids": [audio]})
        assert response.status_code == 400
        assert "参考1は音声なので" in response.json()["detail"]
    assert fake_model == []
    assert fake_generate == []


def test_動画に付けた素材が見つからなければ400(fake_generate):
    response = client.post("/api/videos", json={"script": SCRIPT, "asset_ids": ["0" * 32]})

    assert response.status_code == 400
    assert fake_generate == []


# ---- 動画生成モデルの呼び出し方


def test_動画生成モデルには画像をそのまま動画はアップロードして渡し終わったら消す(monkeypatch, tmp_path):
    calls, deleted = [], []
    image, clip = tmp_path / "reference1.jpg", tmp_path / "reference2.mp4"
    image.write_bytes(b"jpg")
    clip.write_bytes(b"mp4")

    def create(**kwargs):
        calls.append(kwargs)
        return SimpleNamespace(status="completed", output_video=SimpleNamespace(data=base64.b64encode(b"new").decode()))

    fake = SimpleNamespace(
        interactions=SimpleNamespace(create=create),
        files=SimpleNamespace(
            upload=lambda file, config: SimpleNamespace(name="files/abc", uri="https://example/abc", state="ACTIVE"),
            delete=lambda name: deleted.append(name),
        ),
    )
    monkeypatch.setattr(llm.genai, "Client", lambda api_key, http_options: fake)
    monkeypatch.setattr(llm, "get_api_key", lambda provider: "dummy")
    monkeypatch.setattr(llm, "get_settings", lambda: Settings(_env_file=None))

    video = llm.generate_video(
        "prompt",
        aspect_ratio="9:16",
        duration_seconds=8,
        # 番号順でなく渡しても、番号順に並べる
        references=[
            VideoReference(number=2, kind=AssetKind.VIDEO, path=clip, mime_type="video/mp4"),
            VideoReference(number=1, kind=AssetKind.IMAGE, path=image, mime_type="image/jpeg"),
        ],
    )

    assert video == b"new"
    assert calls[0]["input"] == [
        {"type": "image", "data": base64.b64encode(b"jpg").decode(), "mime_type": "image/jpeg"},
        {"type": "video", "uri": "https://example/abc", "mime_type": "video/mp4"},
        {"type": "text", "text": "prompt"},
    ]
    assert calls[0]["response_format"]["duration"] == "8s"
    assert deleted == ["files/abc"]
