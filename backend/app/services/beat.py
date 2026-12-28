"""画面の「ビートを作る」で作ったビート（パターンと Timeline）の保存と、書き出した音の mp3 への変換。

ビートは backend/data/beats/<ID>.json に1つずつ保存する。パターン（マスの並び）を作り、Timeline の Track の上に
Clip（パターンか音声の素材）として並べた形で持つ。音を鳴らす・WAV にするのは画面（Tone.js）が受け持ち、
バックエンドは保存と、ブラウザーではできない mp3 への変換だけを行う。
"""

import json
import logging
import re
import tempfile
import threading
import uuid
from datetime import UTC, datetime
from pathlib import Path

from pydantic import ValidationError

from app import media
from app.config import get_settings
from app.media import MediaError
from app.schemas.asset import AssetKind
from app.schemas.beat import BEAT_ID_PATTERN, STEPS_PER_BAR, Beat, BeatInput, BeatSummary, steps_to_seconds
from app.services.asset import get_asset
from app.services.trash import AlreadyExistsError, move_to_trash, restore_from_trash

logger = logging.getLogger(__name__)

# 受け付ける WAV の大きさの上限（バイト）。ステレオ・44.1kHz・16bit で3分ほど
MAX_WAV_BYTES = 40 * 1024 * 1024

# 書き込みが重なってファイルが壊れないようにする
_lock = threading.Lock()


class BeatError(Exception):
    """利用者に伝える、ビートの処理の失敗。"""


def _path(beat_id: str) -> Path | None:
    if not re.fullmatch(BEAT_ID_PATTERN, beat_id):
        return None
    return get_settings().beat_dir / f"{beat_id}.json"


# 1小節を16マス（16分音符）で保存していたころのビートの、1小節のマスの数
LEGACY_STEPS_PER_BAR = 16


# 名前を変えたジャンル。前の名前で保存してあるビートは、読むときに今の名前にする
RENAMED_GENRES = {"one_drop": "reggae"}


# パターン1つの形（Timeline が無かったころ）のビートを読むときに付ける、パターン・Track・Clip のIDと名前
UPGRADED_PATTERN_ID = "pattern-1"
UPGRADED_PATTERN_NAME = "Pattern 1"
UPGRADED_TRACK_ID = "track-1"
UPGRADED_TRACK_NAME = "Drums"
UPGRADED_CLIP_ID = "clip-1"


def _upgrade(raw: object) -> object:
    """前の形で保存してあるビートを、今の形にする。

    - 名前を変えたジャンル（One Drop → Reggae）は、今の名前にする。
    - パターン1つの形（bars と、行の並びの tracks）のものは、パターン1つ（行はそのまま rows に）＋
      Track 1つ（Drums）＋ 頭に置いた Clip 1つ（長さはパターンの長さ）にする。
    - そのうち1小節16マスのものは、1マスおきに置いて32マスにする（鳴るタイミングは変わらない）。
    """
    if not isinstance(raw, dict):
        return raw
    if raw.get("genre") in RENAMED_GENRES:
        raw["genre"] = RENAMED_GENRES[raw["genre"]]
    if "patterns" in raw or not isinstance(raw.get("bars"), int) or not isinstance(raw.get("tracks"), list):
        return raw
    bars = raw.pop("bars")
    rows = raw["tracks"]
    legacy_length = bars * LEGACY_STEPS_PER_BAR
    for row in rows:
        steps = row.get("steps") if isinstance(row, dict) else None
        if isinstance(steps, list) and len(steps) == legacy_length:
            row["steps"] = [cell for step in steps for cell in (step, None)]
    raw["patterns"] = [{"id": UPGRADED_PATTERN_ID, "name": UPGRADED_PATTERN_NAME, "bars": bars, "rows": rows}]
    raw["tracks"] = [
        {
            "id": UPGRADED_TRACK_ID,
            "name": UPGRADED_TRACK_NAME,
            "clips": [
                {"id": UPGRADED_CLIP_ID, "start_step": 0, "length_steps": bars * STEPS_PER_BAR, "pattern_id": UPGRADED_PATTERN_ID}
            ],
        }
    ]
    return raw


def _read(path: Path) -> Beat | None:
    try:
        return Beat.model_validate(_upgrade(json.loads(path.read_text(encoding="utf-8"))))
    except (OSError, ValueError, ValidationError) as exc:
        # 手で書き換えて壊れたファイルは一覧に出さず、直し方はログで伝える
        logger.warning("%s を読めないので、一覧に出しません: %s", path, exc)
        return None


def _write(beat: Beat) -> None:
    path = get_settings().beat_dir / f"{beat.id}.json"
    with _lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        # 書きかけのファイルを読まれないよう、別名で書いてから置き換える
        temporary = path.with_suffix(".tmp")
        temporary.write_text(beat.model_dump_json(indent=2) + "\n", encoding="utf-8")
        temporary.replace(path)


def list_beats() -> list[BeatSummary]:
    """保存してあるビートを、最後に保存した日時の新しい順に返す。"""
    folder = get_settings().beat_dir
    if not folder.is_dir():
        return []
    beats = [beat for path in folder.glob("*.json") if (beat := _read(path)) is not None]
    beats.sort(key=lambda beat: beat.updated_at, reverse=True)
    return [_summary(beat) for beat in beats]


def _summary(beat: Beat) -> BeatSummary:
    return BeatSummary(
        id=beat.id,
        name=beat.name,
        bpm=beat.bpm,
        genre=beat.genre,
        length_steps=beat.length_steps,
        seconds=round(steps_to_seconds(beat.length_steps, beat.bpm), 2),
        pattern_count=len(beat.patterns),
        track_count=len(beat.tracks),
        updated_at=beat.updated_at,
    )


def _check_audio_assets(content: BeatInput) -> None:
    """音声の Clip が指す素材が、あって音声であることを確かめる。"""
    for asset_id in content.asset_ids():
        asset = get_asset(asset_id)
        if asset is None:
            raise BeatError(f"Clip が指す素材 {asset_id} が見つかりません")
        if asset.kind != AssetKind.AUDIO:
            raise BeatError(f"Clip に置けるのは音声の素材だけです（素材 {asset_id} は音声ではありません）")


def get_beat(beat_id: str) -> Beat | None:
    path = _path(beat_id)
    if path is None or not path.is_file():
        return None
    return _read(path)


def create_beat(content: BeatInput) -> Beat:
    _check_audio_assets(content)
    beat = Beat(**content.model_dump(), id=uuid.uuid4().hex, updated_at=datetime.now(UTC))
    _write(beat)
    logger.info("ビートを保存: ビートID=%s 名前=%s", beat.id, beat.name)
    return beat


def update_beat(beat_id: str, content: BeatInput) -> Beat | None:
    """保存してあるビートを書き換える。無ければ None。"""
    if get_beat(beat_id) is None:
        return None
    _check_audio_assets(content)
    beat = Beat(**content.model_dump(), id=beat_id, updated_at=datetime.now(UTC))
    _write(beat)
    logger.info("ビートを上書き保存: ビートID=%s 名前=%s", beat.id, beat.name)
    return beat


def delete_beat(beat_id: str) -> bool:
    """ビートを一覧から消す。無ければ False。

    ファイルは消さず、trash_dir の beats/ へ移す（restore_beat() で戻せる）。
    """
    path = _path(beat_id)
    trash = get_settings().trash_dir / "beats"
    with _lock:
        if path is None or not path.is_file():
            return False
        move_to_trash(path, trash)
    logger.info("ビートを削除（%s へ移動）: ビートID=%s", trash, beat_id)
    return True


def restore_beat(beat_id: str) -> BeatSummary | None:
    """削除したビートを戻す。ごみ箱に無い・読めないなら None、もう戻っていれば AlreadyExistsError。"""
    path = _path(beat_id)
    if path is None:
        return None
    trashed = get_settings().trash_dir / "beats" / path.name
    with _lock:
        if path.is_file():
            raise AlreadyExistsError("このビートは、もう一覧にあります。画面を再読み込みしてください")
        # 読めないビートは、戻しても一覧に出ない
        content = _read(trashed) if trashed.is_file() else None
        if content is None:
            return None
        restore_from_trash(trashed, path.parent)
    logger.info("削除したビートを戻しました: ビートID=%s", beat_id)
    return _summary(content)


def wav_to_mp3(wav: bytes) -> bytes:
    """画面で書き出した WAV を mp3 にして返す。"""
    if len(wav) > MAX_WAV_BYTES:
        raise BeatError(f"音が大きすぎます（{len(wav) / 1e6:.0f}MB）。短くしてから書き出してください")
    if wav[:4] != b"RIFF" or wav[8:12] != b"WAVE":
        raise BeatError("WAV のファイルではありません")
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "beat.wav"
        destination = Path(folder) / "beat.mp3"
        source.write_bytes(wav)
        try:
            media.to_mp3(source, destination)
        except MediaError as exc:
            raise BeatError(f"mp3 に変換できませんでした: {exc}") from exc
        mp3 = destination.read_bytes()
    logger.info("ビートを mp3 に変換: WAV=%.1fMB → mp3=%.1fMB", len(wav) / 1e6, len(mp3) / 1e6)
    return mp3
