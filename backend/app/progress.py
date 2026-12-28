"""時間のかかる処理の途中経過をログに出す。"""

import logging
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager


@contextmanager
def log_progress(logger: logging.Logger, message: str, *, interval: float = 5.0) -> Iterator[None]:
    """with の中の処理が終わるまで、interval 秒ごとに「message（N秒経過）」をログに出す。

    AIの応答待ちは長いと数分かかり、その間は何もログが出ない。
    止まっているのか動いているのかを docker compose logs -f backend で見分けられるようにする。
    """
    done = threading.Event()
    started = time.perf_counter()

    def report() -> None:
        # wait は、終わりの合図が来たら True を、interval 秒たったら False を返す
        while not done.wait(interval):
            logger.info("%s（%d秒経過）", message, time.perf_counter() - started)

    thread = threading.Thread(target=report, daemon=True)
    thread.start()
    try:
        yield
    finally:
        done.set()
        thread.join()
