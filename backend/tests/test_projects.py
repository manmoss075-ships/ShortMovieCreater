"""作品の保存と、作品から作った動画とのつながりを確かめる。動画を作るのには本物の ffmpeg を使う。"""

import json
import os
import threading
import time
import uuid

import pytest
from fastapi.testclient import TestClient

from app import media
from app.config import Settings
from app.main import app
from app.services import movie
from app.services import project as project_service
from app.services import video as video_service
from tests.test_video_library import make_mp4

client = TestClient(app)


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """作品・動画・ごみ箱を一時フォルダーにし、ジョブの記録を空にする。"""
    settings = Settings(
        _env_file=None,
        project_dir=tmp_path / "projects",
        video_dir=tmp_path / "videos",
        trash_dir=tmp_path / "trash",
    )
    for module in (project_service, video_service):
        monkeypatch.setattr(module, "get_settings", lambda: settings)
    movie.runner.clear()
    yield settings
    movie.runner.clear()


# 画面の MovieEdit の代わり。バックエンドは中を見ないので、知らない項目も入れておく
EDIT = {
    "originalVolume": 0.8,
    "videoClips": [{"key": 1, "source": {"url": "/api/assets/x/file"}, "seconds": 2.5, "framing": None}],
    "subtitles": [{"text": "おはよう☀️\n朝です", "atSeconds": 0}],
    "知らない項目": {"a": [1, 2.25, True, None]},
}


def project(title="朝の歌", **changes):
    return {
        "title": title,
        "orientation": "vertical",
        "seconds": 2.5,
        "cover": {"url": "/api/assets/x/file", "at_seconds": 1.5},
        "edit": EDIT,
        **changes,
    }


def create(**changes) -> dict:
    response = client.post("/api/projects", json=project(**changes))
    assert response.status_code == 201, response.text
    return response.json()


def put(saved: dict, **changes):
    """読んだ作品（saved）の一部を変えて、上書きを頼む。"""
    fields = {key: saved[key] for key in ("title", "orientation", "seconds", "cover", "edit")}
    return client.put(
        f"/api/projects/{saved['id']}", json={**fields, "base_updated_at": saved["updated_at"], **changes}
    )


# --- 作る・読む ---


def test_保存先のフォルダーが無ければ一覧は空():
    assert client.get("/api/projects").json() == []


def test_作った作品を_一覧と1件で返す(storage):
    saved = create()

    assert (saved["title"], saved["orientation"], saved["seconds"]) == ("朝の歌", "vertical", 2.5)
    assert saved["cover"] == {"url": "/api/assets/x/file", "at_seconds": 1.5}
    assert saved["edit"] == EDIT
    assert saved["created_at"] == saved["updated_at"] == saved["edited_at"]
    assert (storage.project_dir / f"{saved['id']}.json").is_file()
    assert client.get(f"/api/projects/{saved['id']}").json() == saved
    # 一覧には編集の中身と、AIの台本・待っているものを入れない
    hidden = {"edit", "ai_script", "ai_waits"}
    assert client.get("/api/projects").json() == [{key: value for key, value in saved.items() if key not in hidden}]


def test_名前と絵は無くてもよい():
    response = client.post("/api/projects", json={"orientation": "horizontal", "seconds": 0, "edit": {}})

    assert response.status_code == 201
    assert (response.json()["title"], response.json()["cover"], response.json()["edit"]) == ("", None, {})


def test_一覧は最後に保存した順():
    first, second = create(title="1つ目"), create(title="2つ目")
    assert [item["id"] for item in client.get("/api/projects").json()] == [second["id"], first["id"]]

    assert put(first, seconds=3).status_code == 200

    assert [item["id"] for item in client.get("/api/projects").json()] == [first["id"], second["id"]]


@pytest.mark.parametrize("content", ["", "{壊れた", "[]", "{}", '{"id": "x", "title": "足りない"}'])
def test_壊れた作品は一覧に出さない(storage, content):
    saved = create()
    broken = "0" * 32
    (storage.project_dir / f"{broken}.json").write_text(content, encoding="utf-8")

    assert [item["id"] for item in client.get("/api/projects").json()] == [saved["id"]]
    assert client.get(f"/api/projects/{broken}").status_code == 404


# --- 断るもの ---


@pytest.mark.parametrize(
    "changes",
    [
        {"title": "あ" * 201},
        {"orientation": "square"},
        {"seconds": -1},
        {"edit": None},
        {"edit": []},
        {"cover": {"url": "https://example.com/a.jpg", "at_seconds": 0}},
        {"cover": {"url": "/api/projects/x", "at_seconds": 0}},
        {"cover": {"url": "x/api/assets/x/file", "at_seconds": 0}},
        {"cover": {"url": "/api/assets/x/file", "at_seconds": -1}},
    ],
)
def test_形の合わない作品は422(storage, changes):
    assert client.post("/api/projects", json=project(**changes)).status_code == 422
    assert not storage.project_dir.exists()


def test_動画の絵と_200文字の名前は受け付ける():
    saved = create(title="あ" * 200, cover={"url": "/api/videos/x/file", "at_seconds": 0})

    assert len(saved["title"]) == 200


def test_大きすぎる編集の中身は_作るのも上書きも400で断る(storage):
    saved = create()
    # 日本語はバイト数で数える（1文字3バイト）
    too_big = {"text": "あ" * (1024 * 1024 // 3)}

    created, updated = client.post("/api/projects", json=project(edit=too_big)), put(saved, edit=too_big)

    assert (created.status_code, updated.status_code) == (400, 400)
    assert "大きすぎて保存できません" in created.json()["detail"]
    assert client.get(f"/api/projects/{saved['id']}").json() == saved
    assert len(list(storage.project_dir.iterdir())) == 1


def test_上限ちょうどの編集の中身は受け付ける():
    edit = {"text": "a" * (1024 * 1024 - len('{"text":""}'))}

    assert create(edit=edit)["edit"] == edit


def test_途中で切れた絵文字は400で断る():
    body = json.dumps(project(edit={"text": "\ud83d"}))

    response = client.post("/api/projects", content=body, headers={"Content-Type": "application/json"})

    assert response.status_code == 400
    assert "保存できない文字" in response.json()["detail"]


# --- 上書き ---


def test_上書きすると_作った日時を残して_保存と編集の日時を進める():
    saved = create()

    response = put(saved, title="夜の歌", orientation="horizontal", seconds=4, cover=None, edit={"videoClips": []})

    assert response.status_code == 200
    updated = response.json()
    assert (updated["title"], updated["orientation"], updated["seconds"]) == ("夜の歌", "horizontal", 4)
    assert (updated["cover"], updated["edit"]) == (None, {"videoClips": []})
    assert (updated["id"], updated["created_at"]) == (saved["id"], saved["created_at"])
    assert updated["updated_at"] == updated["edited_at"] != saved["updated_at"]
    assert client.get(f"/api/projects/{saved['id']}").json() == updated


def test_名前だけの変更では_編集の日時を進めない():
    saved = create()

    updated = put(saved, title="夜の歌").json()

    assert updated["title"] == "夜の歌"
    assert updated["updated_at"] != saved["updated_at"]
    assert updated["edited_at"] == saved["edited_at"]


def test_読んだあとに変わっていれば409で_書き換えない():
    saved = create()
    latest = put(saved, title="別のタブ").json()

    response = put(saved, title="古いタブ")

    assert response.status_code == 409
    assert "別の画面で変更されています" in response.json()["detail"]
    assert client.get(f"/api/projects/{saved['id']}").json() == latest
    # 読み込み直せば、また保存できる
    assert put(latest, title="読み直した").status_code == 200


def test_もとの日時を付けない上書きは422():
    saved = create()

    assert client.put(f"/api/projects/{saved['id']}", json=project()).status_code == 422


def test_同時に上書きしても_通るのは1つだけ(monkeypatch):
    saved = create()
    # 照合と書き込みの間に時間がかかっても、ほかの依頼が割り込まないことを確かめる
    original = project_service._write

    def slow_write(content):
        threading.Event().wait(0.05)
        original(content)

    monkeypatch.setattr(project_service, "_write", slow_write)
    statuses = []
    threads = [
        threading.Thread(target=lambda title=title: statuses.append(put(saved, title=title).status_code))
        for title in ("ア", "イ", "ウ")
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(10)

    assert sorted(statuses) == [200, 409, 409]


# --- 複製 ---


def test_複製すると_中身が同じ別の作品になる():
    saved = create()

    response = client.post(f"/api/projects/{saved['id']}/copy")

    assert response.status_code == 201
    copied = response.json()
    assert copied["title"] == "朝の歌 のコピー"
    assert copied["id"] != saved["id"]
    for key in ("orientation", "seconds", "cover", "edit"):
        assert copied[key] == saved[key]
    # 片方を直しても、もう片方は変わらない
    put(copied, edit={})
    assert client.get(f"/api/projects/{saved['id']}").json() == saved


@pytest.mark.parametrize(("title", "copied"), [("", ""), ("あ" * 200, "あ" * 195 + " のコピー")])
def test_名前の無い作品と長い名前の作品も複製できる(title, copied):
    saved = create(title=title)

    assert client.post(f"/api/projects/{saved['id']}/copy").json()["title"] == copied


# --- 削除 ---


def test_削除するとごみ箱へ移る(storage):
    saved = create()

    assert client.delete(f"/api/projects/{saved['id']}").status_code == 204

    assert client.get("/api/projects").json() == []
    assert put(saved).status_code == 404
    assert (storage.trash_dir / "projects" / f"{saved['id']}.json").is_file()


@pytest.mark.parametrize("project_id", ["0" * 32, "A" * 32, "memo"])
def test_無い作品は404(storage, project_id):
    storage.project_dir.mkdir()
    (storage.project_dir / "memo.json").write_text("{}")
    url = f"/api/projects/{project_id}"

    assert client.get(url).status_code == 404
    assert client.put(url, json={**project(), "base_updated_at": "2026-12-01T00:00:00Z"}).status_code == 404
    assert client.post(f"{url}/copy").status_code == 404
    assert client.delete(url).status_code == 404
    assert (storage.project_dir / "memo.json").is_file()


# --- 動画とのつながり ---


@pytest.fixture
def source(storage) -> str:
    """書き出しの材料にする、作ってある動画。情報のファイルは無い（作品が無かったころの動画と同じ）。"""
    video_id = uuid.uuid4().hex
    make_mp4(storage.video_dir / f"{video_id}.mp4", seconds=1)
    return video_id


def export(source: str, project_id: str | None) -> dict:
    """作品を書き出し、できた動画を返す。"""
    body = {"video_clips": [{"video_id": source, "seconds": 0.5}], "project_id": project_id}
    response = client.post("/api/movies", json=body)
    assert response.status_code == 202, response.text
    job = response.json()
    deadline = time.monotonic() + 60
    while job["status"] == "running":
        assert time.monotonic() < deadline, "ジョブが終わらない"
        time.sleep(0.02)
        job = client.get(f"/api/movies/jobs/{job['id']}").json()
    assert job["status"] == "done", job["error"]
    return job["video"]


def export_state(project_id: str) -> tuple[list[str], bool]:
    """一覧に出る書き出しの状態。1件で読んでも同じことも確かめる。"""
    [listed] = [item for item in client.get("/api/projects").json() if item["id"] == project_id]
    detail = client.get(f"/api/projects/{project_id}").json()
    assert (detail["exports"], detail["changed"]) == (listed["exports"], listed["changed"])
    return listed["exports"], listed["changed"]


def test_書き出すと_動画に作品と依頼の時点の日時が残る(source):
    saved = create()
    assert export_state(saved["id"]) == ([], False)

    video = export(source, saved["id"])

    assert (video["project_id"], video["project_edited_at"]) == (saved["id"], saved["edited_at"])
    assert export_state(saved["id"]) == ([video["id"]], False)
    # 動画の名前を変えても、つながりは残る
    client.patch(f"/api/videos/{video['id']}", json={"title": "完成"})
    assert export_state(saved["id"]) == ([video["id"]], False)


def test_書き出しのジョブから_どの作品のものか分かる(source):
    saved = create()
    export(source, saved["id"])
    export(source, None)

    jobs = [job for job in client.get("/api/jobs").json() if job["kind"] == "movie"]

    assert [job["project_id"] for job in jobs[:2]] == [None, saved["id"]]


def test_書き出したあとに_中身を直すと変更あり_名前だけなら変更なし(source):
    saved = create()
    first = export(source, saved["id"])

    renamed = put(saved, title="夜の歌").json()
    assert (renamed["exports"], renamed["changed"]) == ([first["id"]], False)
    edited = put(renamed, edit={"videoClips": []}).json()
    assert (edited["exports"], edited["changed"]) == ([first["id"]], True)
    assert export_state(saved["id"]) == ([first["id"]], True)

    second = export(source, saved["id"])
    assert export_state(saved["id"]) == ([second["id"], first["id"]], False)


def test_書き出している間に直したら変更あり(source, monkeypatch):
    saved = create()
    original = media.concat_videos

    def concat_videos(*args, **kwargs):
        # 動画を作っている途中で、画面が作品を保存した、という形にする
        assert put(saved, edit={"videoClips": []}).status_code == 200
        return original(*args, **kwargs)

    monkeypatch.setattr(media, "concat_videos", concat_videos)

    video = export(source, saved["id"])

    assert video["project_edited_at"] == saved["edited_at"]
    assert export_state(saved["id"]) == ([video["id"]], True)


def test_書き出した動画は新しい順で_ほかの作品の動画と削除した動画は入らない(storage, source):
    saved, other = create(), create(title="ほか")
    videos = [export(source, project_id)["id"] for project_id in (saved["id"], saved["id"], other["id"])]
    for video_id, timestamp in zip(videos, (2000, 1000, 3000), strict=True):
        os.utime(storage.video_dir / f"{video_id}.mp4", (timestamp, timestamp))
    assert export_state(saved["id"])[0] == [videos[0], videos[1]]

    client.delete(f"/api/videos/{videos[0]}")

    assert export_state(saved["id"])[0] == [videos[1]]
    assert export_state(other["id"])[0] == [videos[2]]


def test_複製した作品には_もとの作品の動画を引き継がない(source):
    saved = create()
    export(source, saved["id"])

    copied = client.post(f"/api/projects/{saved['id']}/copy").json()

    assert (copied["exports"], copied["changed"]) == ([], False)


def test_作品を消しても動画は残り_戻すとまたつながる(source):
    saved = create()
    video = export(source, saved["id"])

    client.delete(f"/api/projects/{saved['id']}")

    assert video in client.get("/api/videos").json()
    assert client.get(video["url"]).status_code == 200
    restored = client.post(f"/api/projects/{saved['id']}/restore").json()
    assert (restored["exports"], restored["changed"]) == ([video["id"]], False)


@pytest.mark.parametrize(("project_id", "status"), [("0" * 32, 400), ("../secret", 422)])
def test_無い作品の書き出しは_始める前に断る(source, project_id, status):
    body = {"video_clips": [{"video_id": source, "seconds": 0.5}], "project_id": project_id}

    response = client.post("/api/movies", json=body)

    assert response.status_code == status
    if status == 400:
        assert "作品が見つかりません" in response.json()["detail"]
    assert movie.list_movie_jobs() == []


def test_作品でない動画と_項目の無い前の動画も読める(storage, source):
    made = export(source, None)
    assert (made["project_id"], made["project_edited_at"]) == (None, None)
    # 作品が無かったころに残した情報
    old = {"title": "前の動画", "kind": "movie", "orientation": "vertical", "duration_seconds": 1}
    info = storage.video_dir / f"{source}.json"
    info.write_text(json.dumps(old), encoding="utf-8")

    videos = {video["id"]: video for video in client.get("/api/videos").json()}

    assert (videos[source]["title"], videos[source]["kind"]) == ("前の動画", "movie")
    assert (videos[source]["project_id"], videos[source]["project_edited_at"]) == (None, None)
    # 読むだけでは、前のファイルを書き換えない
    assert json.loads(info.read_text(encoding="utf-8")) == old


def test_作品を読んでも_情報の無い前の動画のファイルは調べない(source, monkeypatch):
    calls = []
    monkeypatch.setattr(media, "video_size", lambda path: calls.append(path))

    saved = create()
    put(saved, title="夜の歌")
    client.get("/api/projects")

    assert calls == []


# --- AIの台本と、待っているもの ---

SCRIPT = {"theme": "朝の歌", "script": None}
WAITS = [{"ticket": "a" * 32, "kind": "scene", "scene": {"index": 0}}]


def test_AIの台本と待っているものを残し_編集が変わったことにはしない():
    saved = create()
    assert (saved["ai_script"], saved["ai_waits"]) == (None, [])

    added = put(saved, ai_script=SCRIPT, ai_waits=WAITS).json()

    assert (added["ai_script"], added["ai_waits"]) == (SCRIPT, WAITS)
    assert added["edited_at"] == saved["edited_at"]
    assert added["updated_at"] > saved["updated_at"]
    assert client.get(f"/api/projects/{saved['id']}").json() == added


def test_知らない画面が上書きしても_待っているものは残る():
    saved = put(create(), ai_script=SCRIPT, ai_waits=WAITS).json()

    changed = put(saved, edit={"clips": []}).json()

    assert (changed["edit"], changed["ai_script"], changed["ai_waits"]) == ({"clips": []}, SCRIPT, WAITS)


def test_台本と待っているものは_空を送れば消える():
    saved = put(create(), ai_script=SCRIPT, ai_waits=WAITS).json()

    cleared = put(saved, ai_script=None, ai_waits=[]).json()

    assert (cleared["ai_script"], cleared["ai_waits"]) == (None, [])


def test_前に保存した作品は_項目が無くても読める(storage):
    saved = create()
    path = storage.project_dir / f"{saved['id']}.json"
    old = {key: value for key, value in json.loads(path.read_text(encoding="utf-8")).items() if not key.startswith("ai_")}
    path.write_text(json.dumps(old), encoding="utf-8")

    assert client.get(f"/api/projects/{saved['id']}").json() == saved


def test_複製には_台本だけを引き継ぐ():
    saved = put(create(), ai_script=SCRIPT, ai_waits=WAITS).json()

    copied = client.post(f"/api/projects/{saved['id']}/copy").json()

    # 待っているものまで引き継ぐと、同じ結果が両方の作品に入る
    assert (copied["ai_script"], copied["ai_waits"]) == (SCRIPT, [])


def test_大きすぎる台本は400で断る():
    saved = create()

    assert put(saved, ai_script={"text": "あ" * (1024 * 1024 // 3)}).status_code == 400
