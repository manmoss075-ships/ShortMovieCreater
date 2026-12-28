"""画面の「字幕を細かく設定」で保存した文字の見た目の読み書き。backend/data/layout_styles.json に保存する。

保存した見た目は、動画ごとに細かく設定しなかったときの既定になり、backend/layout.toml の文字の見た目より優先する。
保存していなければ layout.toml のまま。
"""

import json
import logging
import threading

from pydantic import ValidationError

from app import layout
from app.config import get_settings
from app.layout import LayoutSettings, TextStyles
from app.schemas.layout import LayoutStylesInfo

logger = logging.getLogger(__name__)

# 書き込みが重なってファイルが壊れないようにする
_lock = threading.Lock()


def saved_styles() -> TextStyles | None:
    """保存した見た目。保存していない・ファイルが壊れているなら None（layout.toml のまま）。"""
    path = get_settings().layout_styles_file
    if not path.is_file():
        return None
    try:
        return TextStyles.model_validate(json.loads(path.read_text(encoding="utf-8")))
    except (ValueError, TypeError, ValidationError) as exc:
        # 手で書き換えて壊れたときも、組み立ては動くようにする。直し方はログで伝える
        logger.warning("%s を読めないので、layout.toml の文字の見た目を使います: %s", path, exc)
        return None


def default_layout() -> LayoutSettings:
    """layout.toml の設定に、保存した見た目を重ねたもの。layout.toml の書き方が誤っていれば LayoutError。"""
    return layout.with_styles(layout.load_settings(get_settings().layout_file), saved_styles())


def get_styles_info() -> LayoutStylesInfo:
    """今の既定の見た目と、layout.toml の見た目を返す。"""
    base = layout.load_settings(get_settings().layout_file)
    file_styles = layout.current_styles(base)
    saved = saved_styles()
    # 保存した見た目を layout.toml の値に重ねて、足りない項目（手で消したものなど）を補う
    styles = layout.current_styles(layout.with_styles(base, saved)) if saved else file_styles
    return LayoutStylesInfo(styles=styles, file_styles=file_styles, saved=saved is not None, layout=base)


def save_styles(styles: TextStyles) -> LayoutStylesInfo:
    """見た目を保存し、次からの既定にする。"""
    path = get_settings().layout_styles_file
    with _lock:
        path.parent.mkdir(parents=True, exist_ok=True)
        # 書きかけのファイルを読まれないよう、別名で書いてから置き換える
        temporary = path.with_suffix(".tmp")
        temporary.write_text(styles.model_dump_json(indent=2) + "\n", encoding="utf-8")
        temporary.replace(path)
    logger.info("文字の見た目を保存しました: %s", path)
    return get_styles_info()


def clear_saved_styles() -> LayoutStylesInfo:
    """保存した見た目を消し、layout.toml の見た目に戻す。"""
    path = get_settings().layout_styles_file
    with _lock:
        path.unlink(missing_ok=True)
    logger.info("保存した文字の見た目を消しました（layout.toml の見た目に戻します）")
    return get_styles_info()
