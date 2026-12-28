"""APIキーがログに出ないことを確かめる。"""

import io
import logging

import pytest

from app import api_keys, logging_setup
from app.config import Settings

SECRET = "my-secret-key-0123456789"


@pytest.fixture
def log_output(monkeypatch):
    """伏せ字のフィルターを付けたハンドラーに出し、出力された文字列を返す。"""
    monkeypatch.setattr(logging_setup, "_secrets", set())
    stream = io.StringIO()
    handler = logging.StreamHandler(stream)
    handler.addFilter(logging_setup.RedactSecrets())
    logger = logging.getLogger("test_logging_setup")
    logger.addHandler(handler)
    logger.setLevel(logging.DEBUG)
    logger.propagate = False
    yield logger, stream
    logger.removeHandler(handler)


def test_本文に書かれたキーを伏せる(log_output):
    logger, stream = log_output
    logging_setup.hide_in_logs(SECRET)

    logger.info(f"key={SECRET} を使う")

    assert SECRET not in stream.getvalue()
    assert "key=*** を使う" in stream.getvalue()


def test_引数で渡されたキーを伏せる(log_output):
    logger, stream = log_output
    logging_setup.hide_in_logs(SECRET)

    logger.info("key=%s 回数=%d 例外=%s", SECRET, 3, ValueError(f"bad {SECRET}"))

    assert SECRET not in stream.getvalue()
    assert "key=*** 回数=3 例外=bad ***" in stream.getvalue()


def test_例外のスタックトレースに含まれるキーを伏せる(log_output):
    logger, stream = log_output
    logging_setup.hide_in_logs(SECRET)

    try:
        raise RuntimeError(f"https://example.com/v1?key={SECRET}")
    except RuntimeError:
        logger.exception("失敗")

    assert SECRET not in stream.getvalue()
    assert "RuntimeError: https://example.com/v1?key=***" in stream.getvalue()


@pytest.mark.parametrize(
    "key",
    # 偽の値。秘密情報の検査に本物と誤検知されないよう、つなげて作る
    ["sk-" + "proj-abcDEF0123456789abcDEF0123456789", "AIza" + "SyA0123456789abcdefghijklmnopqrstuv"],
)
def test_登録していなくてもAPIキーの形の文字列は伏せる(log_output, key):
    logger, stream = log_output

    logger.info("Authorization: Bearer %s", key)

    assert key not in stream.getvalue()


def test_一部だけ伏せたキーも残りを出さない(log_output):
    logger, stream = log_output

    logger.error("Incorrect API key provided: %s. You can find", "sk-ab" + "*" * 20 + "5678")

    assert "sk-ab" not in stream.getvalue()
    assert "5678" not in stream.getvalue()
    assert "provided: ***. You can find" in stream.getvalue()


def test_依存ライブラリの詳細ログはDEBUGにしても出さない():
    logging_setup.setup_logging("DEBUG")

    assert logging.getLogger("app.services.script").isEnabledFor(logging.DEBUG)
    assert not logging.getLogger("httpcore2.http11").isEnabledFor(logging.INFO)
    assert not logging.getLogger("openai").isEnabledFor(logging.DEBUG)


def test_取得したAPIキーは自動で伏せ字の対象になる(log_output, monkeypatch):
    logger, stream = log_output
    settings = Settings(_env_file=None, openai_api_key=SECRET)
    monkeypatch.setattr(api_keys, "get_settings", lambda: settings)
    api_keys.get_api_key.cache_clear()

    key = api_keys.get_api_key("openai")
    logger.info("うっかり出した: %s", key)
    api_keys.get_api_key.cache_clear()

    assert SECRET not in stream.getvalue()


def test_設定を丸ごと表示してもキーは出ない():
    settings = Settings(_env_file=None, openai_api_key=SECRET)

    assert SECRET not in repr(settings)
    assert SECRET not in str(settings.model_dump())


def test_起動時の設定でuvicornのハンドラーにも付く():
    handler = logging.StreamHandler(io.StringIO())
    uvicorn_logger = logging.getLogger("uvicorn.access")
    uvicorn_logger.addHandler(handler)
    try:
        logging_setup.setup_logging("INFO")
        assert any(isinstance(f, logging_setup.RedactSecrets) for f in handler.filters)
    finally:
        uvicorn_logger.removeHandler(handler)
