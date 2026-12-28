"""ログの設定。APIキーがログに出ないよう、出力の直前で必ず伏せ字にする。"""

import logging
import re

MASK = "***"

# 登録されたAPIキーの値そのもの。get_api_key が返すたびに登録する
_secrets: set[str] = set()

# 登録されていなくても、APIキーらしい文字列は伏せる
_KEY_PATTERNS = re.compile(
    r"sk-[A-Za-z0-9_\-]{16,}"  # OpenAI
    r"|AIza[A-Za-z0-9_\-]{30,}"  # Google
    # 一部だけ伏せたキー。OpenAI は認証エラーの文面に「sk-ab*****1234」の形で先頭と末尾を残す
    r"|[A-Za-z0-9_\-]*\*{5,}[A-Za-z0-9_\-]*"
)


def hide_in_logs(secret: str) -> None:
    """この値を、以後のログで伏せ字にする。"""
    if secret:
        _secrets.add(secret)


def redact(text: str) -> str:
    # 長い値から置き換える（短い値が長い値の一部でも、残りが漏れないように）
    for secret in sorted(_secrets, key=len, reverse=True):
        text = text.replace(secret, MASK)
    return _KEY_PATTERNS.sub(MASK, text)


class RedactSecrets(logging.Filter):
    """ログ1件の本文・例外・スタック情報からAPIキーを消す。

    ハンドラーに付けるので、どのロガー（依存ライブラリを含む）が出したログにも効く。
    """

    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = _redact_value(record.msg)
        # 引数は形（個数・順番）を変えずに中身だけ伏せる。uvicorn のアクセスログは
        # フォーマッターが args を直接読むため
        if isinstance(record.args, tuple):
            record.args = tuple(_redact_value(arg) for arg in record.args)
        elif isinstance(record.args, dict):
            record.args = {key: _redact_value(arg) for key, arg in record.args.items()}

        if record.exc_info:
            # 先に文字列にしておくと、フォーマッターはこれをそのまま使う
            record.exc_text = redact(logging.Formatter().formatException(record.exc_info))
            record.exc_info = None
        elif record.exc_text:
            record.exc_text = redact(record.exc_text)
        if record.stack_info:
            record.stack_info = redact(record.stack_info)
        return True


def _redact_value(value: object) -> object:
    """文字列にしたときAPIキーを含む値だけ、伏せた文字列に置き換える。数値などはそのまま返す。"""
    if value is None or isinstance(value, (int, float)):
        return value
    text = str(value)
    redacted = redact(text)
    return value if redacted == text else redacted


def setup_logging(level: str) -> None:
    """アプリのログ（app.*）を標準エラーに出す。

    1件ごとに書き出されるので、docker compose logs -f backend でそのまま流れて見える。
    """
    # 依存ライブラリ（httpx、openai など）は WARNING 以上だけ出す。DEBUG にすると
    # リクエストのヘッダーまで出すものがあるので、LOG_LEVEL はアプリのログにだけ効かせる
    logging.basicConfig(
        level=logging.WARNING,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    logging.getLogger("app").setLevel(level)

    # uvicorn は自前のハンドラーを持つので、そちらにも付ける
    for name in ("", "uvicorn", "uvicorn.error", "uvicorn.access"):
        for handler in logging.getLogger(name).handlers:
            if not any(isinstance(f, RedactSecrets) for f in handler.filters):
                handler.addFilter(RedactSecrets())
