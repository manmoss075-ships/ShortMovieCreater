"""画面の「ビートを作る」の保存と mp3 への変換を確かめる。mp3 への変換は本物の ffmpeg を使う。"""

import io
import json
import math
import struct
import wave

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import app
from app.services import beat as beat_service

client = TestClient(app)


@pytest.fixture(autouse=True)
def storage(monkeypatch, tmp_path):
    """ビートとごみ箱を一時フォルダーにする。"""
    settings = Settings(_env_file=None, beat_dir=tmp_path / "beats", trash_dir=tmp_path / "trash")
    monkeypatch.setattr(beat_service, "get_settings", lambda: settings)
    return settings


def beat(name="朝のビート", bars=1, **changes):
    steps = [None] * (32 * bars)
    kick = list(steps)
    kick[0] = {"note": None}
    bass = list(steps)
    bass[0] = {"note": "C2"}
    bass[12] = {"note": "A#1"}
    return {
        "name": name,
        "bpm": 140,
        "bars": bars,
        "tracks": [
            {"instrument": "kick", "volume": 0.8, "steps": kick},
            {"instrument": "bass_808", "volume": 0.7, "steps": bass},
        ],
        **changes,
    }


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
    assert saved["tracks"][1]["steps"][12] == {"note": "A#1"}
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
    assert (reloaded["name"], reloaded["bars"], reloaded["bpm"]) == ("夜のビート", 2, 90)
    assert len(reloaded["tracks"][0]["steps"]) == 64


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
    content["tracks"][0]["steps"] = [None] * 16

    response = client.post("/api/beats", json=content)

    assert response.status_code == 422
    assert "1行目のマスの数が 16 です" in json.dumps(response.json(), ensure_ascii=False)
    assert not storage.beat_dir.exists()


@pytest.mark.parametrize(
    "changes",
    [
        {"bpm": 300},
        {"bars": 5},
        {"name": ""},
        {"genre": "polka"},
        {"tracks": [{"instrument": "cowbell", "volume": 0.5, "steps": [None] * 32}]},
        {"tracks": [{"instrument": "bass_808", "volume": 0.5, "steps": [{"note": "H2"}] + [None] * 31}]},
        {"tracks": [{"instrument": "kick", "volume": 1.5, "steps": [None] * 32}]},
    ],
)
def test_おかしな値は422(storage, changes):
    assert client.post("/api/beats", json=beat(**changes)).status_code == 422


def test_1小節16マスで保存したビートは32マスにして返す(storage):
    old_id = "a" * 32
    kick = [None] * 32
    kick[0] = {"note": None}
    kick[6] = {"note": None}
    storage.beat_dir.mkdir(parents=True)
    (storage.beat_dir / f"{old_id}.json").write_text(
        json.dumps(
            {
                "id": old_id,
                "updated_at": "2026-11-01T00:00:00Z",
                "name": "前のビート",
                "bpm": 120,
                "bars": 2,
                "tracks": [{"instrument": "kick", "volume": 0.8, "steps": kick}],
            }
        )
    )

    steps = client.get(f"/api/beats/{old_id}").json()["tracks"][0]["steps"]

    assert len(steps) == 64
    assert [i for i, step in enumerate(steps) if step] == [0, 12]
    assert [item["id"] for item in client.get("/api/beats").json()] == [old_id]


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
    content = beat(genre="reggae")
    content["genre"] = "one_drop"
    storage.beat_dir.mkdir(parents=True)
    (storage.beat_dir / f"{old_id}.json").write_text(json.dumps({**content, "id": old_id, "updated_at": "2026-11-01T00:00:00Z"}))

    assert client.get(f"/api/beats/{old_id}").json()["genre"] == "reggae"
    assert client.get("/api/beats").json()[0]["genre"] == "reggae"


def test_足した音の行を保存できる(storage):
    piano = [None] * 32
    piano[0] = {"note": "E4"}
    content = beat()
    content["tracks"] += [
        {"instrument": "piano", "volume": 0.6, "steps": piano},
        {"instrument": "synth", "volume": 0.5, "steps": piano},
        *({"instrument": name, "volume": 0.7, "steps": [None] * 32} for name in ("tom_low", "tom_high", "rimshot", "crash", "kick_punch", "snare_lofi", "hihat_half")),
    ]

    saved = client.post("/api/beats", json=content).json()

    instruments = [track["instrument"] for track in client.get(f"/api/beats/{saved['id']}").json()["tracks"]]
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
