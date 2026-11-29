"""画面の「Script」で作った台本の保存。保存した台本は「AI Video」の画面で選んで動画にする。

台本は backend/data/scripts/<ID>.json に1つずつ保存する。
"""

import json
import logging
import re
import shutil
import threading
import uuid
from datetime import UTC, datetime
from pathlib import Path

from pydantic import ValidationError

from app.config import get_settings
from app.schemas.saved_script import SAVED_SCRIPT_ID_PATTERN, SavedScript, SavedScriptInput

logger = logging.getLogger(__name__)

# 書き込みが重なってファイルが壊れないようにする
_lock = threading.Lock()


def _path(script_id: str) -> Path | None:
    if not re.fullmatch(SAVED_SCRIPT_ID_PATTERN, script_id):
        return None
    return get_settings().script_dir / f"{script_id}.json"


def _read(path: Path) -> SavedScript | None:
    try:
        return SavedScript.model_validate(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, ValidationError) as exc:
        # 手で書き換えて壊れたファイルは一覧に出さず、直し方はログで伝える
        logger.warning("%s を読めないので、一覧に出しません: %s", path, exc)
        return None


def _write(saved: SavedScript) -> None:
    path = get_settings().script_dir / f"{saved.id}.json"
    with _lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        # 書きかけのファイルを読まれないよう、別名で書いてから置き換える
        temporary = path.with_suffix(".tmp")
        temporary.write_text(saved.model_dump_json(indent=2) + "\n", encoding="utf-8")
        temporary.replace(path)


def list_saved_scripts() -> list[SavedScript]:
    """保存してある台本を、最後に保存した日時の新しい順に返す。"""
    folder = get_settings().script_dir
    if not folder.is_dir():
        return []
    scripts = [saved for path in folder.glob("*.json") if (saved := _read(path)) is not None]
    scripts.sort(key=lambda saved: saved.updated_at, reverse=True)
    return scripts


def get_saved_script(script_id: str) -> SavedScript | None:
    path = _path(script_id)
    if path is None or not path.is_file():
        return None
    return _read(path)


def create_saved_script(content: SavedScriptInput) -> SavedScript:
    saved = SavedScript(**content.model_dump(), id=uuid.uuid4().hex, updated_at=datetime.now(UTC))
    _write(saved)
    logger.info("台本を保存: 台本ID=%s タイトル=%s", saved.id, saved.script.title)
    return saved


def update_saved_script(script_id: str, content: SavedScriptInput) -> SavedScript | None:
    """保存してある台本を書き換える。無ければ None。"""
    if get_saved_script(script_id) is None:
        return None
    saved = SavedScript(**content.model_dump(), id=script_id, updated_at=datetime.now(UTC))
    _write(saved)
    logger.info("台本を上書き保存: 台本ID=%s タイトル=%s", saved.id, saved.script.title)
    return saved


def delete_saved_script(script_id: str) -> bool:
    """台本を一覧から消す。無ければ False。

    ファイルは消さず、trash_dir の scripts/ へ移す（戻したいときは script_dir へ戻せば、また一覧に出る）。
    """
    path = _path(script_id)
    if path is None or not path.is_file():
        return False
    trash = get_settings().trash_dir / "scripts"
    trash.mkdir(parents=True, exist_ok=True)
    with _lock:
        shutil.move(path, trash / path.name)
    logger.info("台本を削除（%s へ移動）: 台本ID=%s", trash, script_id)
    return True
