"""画面の「ビートを作る」の保存（パターンと Timeline）と mp3 への変換を確かめる。mp3 への変換は本物の ffmpeg を使う。"""

import io
import json
import math
import struct
import wave

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.schemas.asset import Asset, AssetKind
from app.services import beat as beat_service

client = TestClient(app)


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """ビートとごみ箱を一時フォルダーにする。"""
    settings = Settings(_env_file=None, beat_dir=tmp_path / "beats", trash_dir=tmp_path / "trash")
    monkeypatch.setattr(beat_service, "get_settings", lambda: settings)
    return settings


# 保存してある素材の代わり。ID → 種類
AUDIO_ID = "1" * 32
VIDEO_ID = "2" * 32


@pytest.fixture(autouse=True)
def assets(monkeypatch):
    """音声の Clip が指す素材を、本物の素材のフォルダーを見ずに返す。"""
    kinds = {AUDIO_ID: AssetKind.AUDIO, VIDEO_ID: AssetKind.VIDEO}

    def fake_get_asset(asset_id):
        if asset_id not in kinds:
            return None
        return Asset(id=asset_id, kind=kinds[asset_id], mime_type="audio/mpeg", url="", created_at=datetime.now(UTC))

    monkeypatch.setattr(beat_service, "get_asset", fake_get_asset)


def rows(bars=1):
    steps = [None] * (32 * bars)
    kick = list(steps)
    kick[0] = {"note": None}
    bass = list(steps)
    bass[0] = {"note": "C2"}
    bass[12] = {"note": "A#1"}
    return [
        {"instrument": "kick", "volume": 0.8, "steps": kick},
        {"instrument": "bass_808", "volume": 0.7, "steps": bass},
    ]


def pattern(id="p1", bars=1, **changes):
    return {"id": id, "name": "Verse", "bars": bars, "rows": rows(bars), **changes}


def clip(id="c1", start_step=0, length_steps=32, **source):
    return {"id": id, "start_step": start_step, "length_steps": length_steps, **(source or {"pattern_id": "p1"})}


def track(id="t1", name="Drums", clips=None, **changes):
    return {"id": id, "name": name, "volume": 1, "muted": False, "solo": False, "clips": [clip()] if clips is None else clips, **changes}


def beat(name="朝のビート", bars=1, **changes):
    return {
        "name": name,
        "bpm": 140,
        "patterns": [pattern(bars=bars)],
        "tracks": [track(clips=[clip(length_steps=32 * bars)])],
        **changes,
    }


def write_raw(storage, beat_id, content):
    storage.beat_dir.mkdir(parents=True, exist_ok=True)
    (storage.beat_dir / f"{beat_id}.json").write_text(json.dumps({**content, "id": beat_id, "updated_at": "2026-11-01T00:00:00Z"}))


def make_wav(seconds=0.5, rate=44100):
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as file:
        file.setnchannels(2)
        file.setsampwidth(2)
        file.setframerate(rate)
        frames = (int(8000 * math.sin(2 * math.pi * 440 * i / rate)) for i in range(int(seconds * rate)))
        file.writeframes(b"".join(struct.pack("<hh", value, value) for value in frames))
    return buffer.getvalue()


def test_保存したビートを一覧と1件で返す(storage):
    created = client.post("/api/beats", json=beat())

    assert created.status_code == 201
    saved = created.json()
    assert saved["name"] == "朝のビート"
    assert saved["patterns"][0]["rows"][1]["steps"][12] == {"note": "A#1"}
    assert saved["tracks"][0]["clips"][0] == {"id": "c1", "start_step": 0, "length_steps": 32, "pattern_id": "p1", "asset_id": None, "offset_seconds": 0}
    assert (storage.beat_dir / f"{saved['id']}.json").is_file()

    listed = client.get("/api/beats").json()
    assert [item["id"] for item in listed] == [saved["id"]]
    assert listed[0]["bpm"] == 140
    assert client.get(f"/api/beats/{saved['id']}").json() == saved


def test_一覧は最後に保存した順(storage):
    first = client.post("/api/beats", json=beat(name="1つ目")).json()
    second = client.post("/api/beats", json=beat(name="2つ目")).json()
    client.put(f"/api/beats/{first['id']}", json=beat(name="1つ目（直した）"))

    names = [item["name"] for item in client.get("/api/beats").json()]

    assert names == ["1つ目（直した）", "2つ目"]
    assert second["id"] != first["id"]


def test_上書き保存する(storage):
    saved = client.post("/api/beats", json=beat()).json()

    response = client.put(f"/api/beats/{saved['id']}", json=beat(name="夜のビート", bars=2, bpm=90))

    assert response.status_code == 200
    assert response.json()["id"] == saved["id"]
    reloaded = client.get(f"/api/beats/{saved['id']}").json()
    assert (reloaded["name"], reloaded["patterns"][0]["bars"], reloaded["bpm"]) == ("夜のビート", 2, 90)
    assert len(reloaded["patterns"][0]["rows"][0]["steps"]) == 64


def test_ジャンルを保存して一覧にも出す(storage):
    saved = client.post("/api/beats", json=beat(genre="drill")).json()

    assert client.get(f"/api/beats/{saved['id']}").json()["genre"] == "drill"
    assert client.get("/api/beats").json()[0]["genre"] == "drill"
    # ジャンルを付けずに保存したビートは null
    plain = client.post("/api/beats", json=beat()).json()
    assert plain["genre"] is None


def test_無いビートは404(storage):
    missing = "0" * 32

    assert client.get(f"/api/beats/{missing}").status_code == 404
    assert client.put(f"/api/beats/{missing}", json=beat()).status_code == 404
    assert client.delete(f"/api/beats/{missing}").status_code == 404
    # ファイル名に使えない形のIDも、探さずに 404
    assert client.get("/api/beats/not-a-beat-id").status_code == 404


def test_削除するとごみ箱へ移す(storage):
    saved = client.post("/api/beats", json=beat()).json()

    assert client.delete(f"/api/beats/{saved['id']}").status_code == 204

    assert client.get("/api/beats").json() == []
    assert (storage.trash_dir / "beats" / f"{saved['id']}.json").is_file()


def test_マスの数が小節と合わなければ422で保存しない(storage):
    content = beat(bars=2)
    content["patterns"][0]["rows"][0]["steps"] = [None] * 16

    response = client.post("/api/beats", json=content)

    assert response.status_code == 422
    assert "パターン「Verse」の1行目のマスの数が 16 です" in json.dumps(response.json(), ensure_ascii=False)
    assert not storage.beat_dir.exists()


@pytest.mark.parametrize(
    "changes",
    [
        {"bpm": 300},
        {"patterns": [pattern(bars=5)]},
        {"name": ""},
        {"genre": "polka"},
        {"patterns": [pattern(rows=[{"instrument": "cowbell", "volume": 0.5, "steps": [None] * 32}])]},
        {"patterns": [pattern(rows=[{"instrument": "bass_808", "volume": 0.5, "steps": [{"note": "H2"}] + [None] * 31}])]},
        {"patterns": [pattern(rows=[{"instrument": "kick", "volume": 1.5, "steps": [None] * 32}])]},
        {"tracks": [track(volume=1.5)]},
        {"tracks": [track(name="")]},
        {"tracks": [track(id="has space")]},
    ],
)
def test_おかしな値は422(storage, changes):
    assert client.post("/api/beats", json=beat(**changes)).status_code == 422


def test_1小節16マスで保存したビートは32マスにして返す(storage):
    old_id = "a" * 32
    kick = [None] * 32
    kick[0] = {"note": None}
    kick[6] = {"note": None}
    write_raw(
        storage,
        old_id,
        {"name": "前のビート", "bpm": 120, "bars": 2, "tracks": [{"instrument": "kick", "volume": 0.8, "steps": kick}]},
    )

    loaded = client.get(f"/api/beats/{old_id}").json()

    steps = loaded["patterns"][0]["rows"][0]["steps"]
    assert len(steps) == 64
    assert [i for i, step in enumerate(steps) if step] == [0, 12]
    assert loaded["tracks"][0]["clips"][0]["length_steps"] == 64
    assert [item["id"] for item in client.get("/api/beats").json()] == [old_id]


def test_パターン1つの形で保存したビートは_パターンとTrackとClipにして返す(storage):
    old_id = "c" * 32
    old_rows = rows(bars=2)
    write_raw(storage, old_id, {"name": "前のビート", "bpm": 90, "bars": 2, "genre": "trap", "tracks": old_rows})

    loaded = client.get(f"/api/beats/{old_id}").json()

    assert loaded["patterns"] == [{"id": "pattern-1", "name": "Pattern 1", "bars": 2, "rows": old_rows}]
    assert loaded["tracks"] == [
        {
            "id": "track-1",
            "name": "Drums",
            "volume": 1,
            "muted": False,
            "solo": False,
            "clips": [{"id": "clip-1", "start_step": 0, "length_steps": 64, "pattern_id": "pattern-1", "asset_id": None, "offset_seconds": 0}],
        }
    ]
    assert "bars" not in loaded
    assert (loaded["name"], loaded["bpm"], loaded["genre"]) == ("前のビート", 90, "trap")
    # 上書き保存すると、新しい形で書かれる
    client.put(f"/api/beats/{old_id}", json={key: loaded[key] for key in ("name", "bpm", "genre", "patterns", "tracks")})
    assert "patterns" in json.loads((storage.beat_dir / f"{old_id}.json").read_text())


def test_壊れたファイルは一覧に出さない(storage, caplog):
    saved = client.post("/api/beats", json=beat()).json()
    (storage.beat_dir / ("f" * 32 + ".json")).write_text("{壊れている")

    assert [item["id"] for item in client.get("/api/beats").json()] == [saved["id"]]
    assert "読めないので、一覧に出しません" in caplog.text


def test_WAVをmp3にする():
    response = client.post("/api/beats/mp3", files={"file": ("beat.wav", make_wav(), "audio/wav")})

    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/mpeg"
    # mp3 は ID3 の見出しか、フレームの同期の印（0xFFE）で始まる
    body = response.content
    assert body[:3] == b"ID3" or (body[0] == 0xFF and body[1] & 0xE0 == 0xE0)


def test_WAVでなければ400():
    response = client.post("/api/beats/mp3", files={"file": ("beat.wav", b"not a wav file", "audio/wav")})

    assert response.status_code == 400
    assert response.json()["detail"] == "WAV のファイルではありません"


def test_One_Dropで保存したビートはReggaeにして返す(storage):
    old_id = "b" * 32
    write_raw(storage, old_id, beat(genre="one_drop"))

    assert client.get(f"/api/beats/{old_id}").json()["genre"] == "reggae"
    assert client.get("/api/beats").json()[0]["genre"] == "reggae"


def test_足した音の行を保存できる(storage):
    piano = [None] * 32
    piano[0] = {"note": "E4"}
    content = beat()
    content["patterns"][0]["rows"] += [
        {"instrument": "piano", "volume": 0.6, "steps": piano},
        {"instrument": "synth", "volume": 0.5, "steps": piano},
        *({"instrument": name, "volume": 0.7, "steps": [None] * 32} for name in ("tom_low", "tom_high", "rimshot", "crash", "kick_punch", "snare_lofi", "hihat_half")),
    ]

    saved = client.post("/api/beats", json=content).json()

    instruments = [row["instrument"] for row in client.get(f"/api/beats/{saved['id']}").json()["patterns"][0]["rows"]]
    assert instruments == [
        "kick",
        "bass_808",
        "piano",
        "synth",
        "tom_low",
        "tom_high",
        "rimshot",
        "crash",
        "kick_punch",
        "snare_lofi",
        "hihat_half",
    ]


def test_TrackとClipを並べたアレンジを保存する(storage):
    content = beat(
        patterns=[pattern("verse"), pattern("hook", bars=2)],
        tracks=[
            track("drums", "Drums", [clip("c1", 0, 64, pattern_id="verse"), clip("c2", 64, 128, pattern_id="hook")]),
            track("bass", "Bass", [clip("c3", 32, 32, pattern_id="verse")], muted=True),
            track("vocal", "Vocal", [clip("c4", 0, 96, asset_id=AUDIO_ID, offset_seconds=12.5)], solo=True, volume=0.6),
        ],
    )

    saved = client.post("/api/beats", json=content).json()

    reloaded = client.get(f"/api/beats/{saved['id']}").json()
    assert [t["name"] for t in reloaded["tracks"]] == ["Drums", "Bass", "Vocal"]
    assert (reloaded["tracks"][1]["muted"], reloaded["tracks"][2]["solo"], reloaded["tracks"][2]["volume"]) == (True, True, 0.6)
    assert reloaded["tracks"][2]["clips"][0] == {
        "id": "c4",
        "start_step": 0,
        "length_steps": 96,
        "pattern_id": None,
        "asset_id": AUDIO_ID,
        "offset_seconds": 12.5,
    }
    # 一覧には、Timeline 全体の長さ（いちばん後ろの Clip の終わり）と数を出す
    listed = client.get("/api/beats").json()[0]
    assert (listed["length_steps"], listed["pattern_count"], listed["track_count"]) == (192, 2, 3)
    # 140 BPM で 192マス（32分音符）は 24拍 → 約10.29秒
    assert listed["seconds"] == 10.29
    assert "bars" not in listed


def test_Clipが無いビートも保存でき_長さは0(storage):
    saved = client.post("/api/beats", json=beat(tracks=[track(clips=[])])).json()

    assert client.get("/api/beats").json()[0]["length_steps"] == 0
    assert saved["tracks"][0]["clips"] == []


@pytest.mark.parametrize(
    ("tracks", "message"),
    [
        ([track(clips=[clip(pattern_id="nothing")])], "パターン nothing がありません"),
        ([track(clips=[clip(pattern_id="p1", asset_id=AUDIO_ID)])], "どちらか一方だけ"),
        ([track(clips=[{"id": "c1", "start_step": 0, "length_steps": 32}])], "どちらか一方だけ"),
        ([track(clips=[clip(pattern_id="p1", offset_seconds=1)])], "offset_seconds は 0"),
        ([track(clips=[clip(start_step=-1)])], "greater than or equal to 0"),
        ([track(clips=[clip(length_steps=0)])], "greater than or equal to 1"),
        ([track(clips=[clip("c1"), clip("c1", 32)])], "ClipのID c1 が重なっています"),
        ([track("t1"), track("t1", clips=[clip("c2")])], "TrackのID t1 が重なっています"),
        # 140 BPM の 180秒は 3360マス。それを超えて置くと保存しない
        ([track(clips=[clip(start_step=3300, length_steps=61)])], "180 秒までにしてください"),
    ],
)
def test_アレンジのおかしな形は422(storage, tracks, message):
    response = client.post("/api/beats", json=beat(tracks=tracks))

    assert response.status_code == 422
    assert message in json.dumps(response.json(), ensure_ascii=False)


def test_Timelineはちょうど上限の長さまで保存できる(storage):
    assert client.post("/api/beats", json=beat(tracks=[track(clips=[clip(start_step=3300, length_steps=60)])])).status_code == 201


def test_パターンのIDが重なれば422(storage):
    response = client.post("/api/beats", json=beat(patterns=[pattern("p1"), pattern("p1")]))

    assert response.status_code == 422
    assert "パターンのID p1 が重なっています" in json.dumps(response.json(), ensure_ascii=False)


@pytest.mark.parametrize(
    ("asset_id", "message"),
    [
        ("9" * 32, "見つかりません"),
        (VIDEO_ID, "音声の素材だけです"),
    ],
)
def test_音声ではない素材や無い素材は400で保存しない(storage, asset_id, message):
    content = beat(tracks=[track(clips=[clip(asset_id=asset_id)])])

    response = client.post("/api/beats", json=content)

    assert response.status_code == 400
    assert message in response.json()["detail"]
    assert not storage.beat_dir.exists()
    # 上書き保存でも確かめる
    saved = client.post("/api/beats", json=beat()).json()
    assert client.put(f"/api/beats/{saved['id']}", json=content).status_code == 400
