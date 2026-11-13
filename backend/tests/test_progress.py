import logging
import time

import pytest

from app.progress import log_progress

logger = logging.getLogger("app.test_progress")


def test_logs_repeatedly_while_running(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.INFO, logger=logger.name):
        with log_progress(logger, "実行中…", interval=0.01):
            time.sleep(0.1)

    messages = [record.getMessage() for record in caplog.records]
    assert len(messages) >= 2
    assert all(message.startswith("実行中…（") and message.endswith("秒経過）") for message in messages)


def test_stops_logging_when_finished(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.INFO, logger=logger.name):
        with log_progress(logger, "実行中…", interval=0.01):
            time.sleep(0.03)
        count = len(caplog.records)
        time.sleep(0.05)

    assert len(caplog.records) == count


def test_stops_logging_when_failed(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.INFO, logger=logger.name):
        with pytest.raises(RuntimeError):
            with log_progress(logger, "実行中…", interval=0.01):
                raise RuntimeError("失敗")
        count = len(caplog.records)
        time.sleep(0.05)

    assert len(caplog.records) == count


def test_logs_nothing_when_finished_quickly(caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.INFO, logger=logger.name):
        with log_progress(logger, "実行中…", interval=10):
            pass

    assert caplog.records == []
