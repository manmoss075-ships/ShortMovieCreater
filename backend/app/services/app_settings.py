"""画面の「設定」で選んだ値の読み書き。backend/data/settings.json に保存する。

保存した値が無い項目は、環境変数（backend/.env）の値を使う。
"""

import json
import logging
import threading

from pydantic import ValidationError

from app.config import get_settings
from app.schemas.app_settings import AppSettings

logger = logging.getLogger(__name__)

# 書き込みが重なってファイルが壊れないようにする
_lock = threading.Lock()


def get_app_settings() -> AppSettings:
    """今の設定を返す。ファイルが無い・壊れている項目は、環境変数の値にする。"""
    settings = get_settings()
    defaults = AppSettings(script_provider=settings.llm_provider)
    path = settings.app_settings_file
    if not path.is_file():
        return defaults
    try:
        saved = json.loads(path.read_text(encoding="utf-8"))
        return AppSettings.model_validate({**defaults.model_dump(), **saved})
    except (ValueError, TypeError, ValidationError) as exc:
        # 手で書き換えて壊れたときも、画面は動くようにする。直し方はログで伝える
        logger.warning("%s を読めないので、環境変数の値を使います: %s", path, exc)
        return defaults


def save_app_settings(new: AppSettings) -> AppSettings:
    """設定を保存して返す。"""
    path = get_settings().app_settings_file
    with _lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        # 書きかけのファイルを読まれないよう、別名で書いてから置き換える
        temporary = path.with_suffix(".tmp")
        temporary.write_text(json.dumps(new.model_dump(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.replace(path)
    logger.info(
        "設定を保存: 台本を作るAI=%s 台本の言語=%s 表示言語=%s",
        new.script_provider,
        new.script_language,
        new.ui_locale or "ブラウザーに合わせる",
    )
    return new
