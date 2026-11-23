"""裏のスレッドで進めるジョブの共通の土台。動画の作成も、YouTubeからの取り込みもこれに載せる。

ジョブの記録はメモリーに置く。バックエンドを再起動すると消える。
開始・終了・失敗のログはここでまとめて出すので、ジョブの中の処理は自分の仕事の詳細だけをログに出せばよい。
"""

import logging
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from app.schemas.job import JobStatus

logger = logging.getLogger(__name__)


@dataclass(kw_only=True)
class Job[T]:
    """ジョブ1件の記録。種類ごとに、表示に要る項目を足したサブクラスを作る。"""

    # 処理の本体。裏のスレッドで呼び、戻り値が結果になる
    work: Callable[[], T]
    # 画面のタスク一覧に出す名前。処理の途中で分かったら書き換えてよい
    title: str
    id: str = field(default_factory=lambda: uuid.uuid4().hex)
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    started: float = field(default_factory=time.monotonic)
    finished: float | None = None
    status: JobStatus = JobStatus.RUNNING
    result: T | None = None
    error: str | None = None

    @property
    def elapsed_seconds(self) -> int:
        """開始からの経過秒数。終わったジョブは、かかった秒数。"""
        return int((self.finished or time.monotonic()) - self.started)


class JobRunner[J: Job]:
    """ある種類のジョブを受け付け、裏のスレッドで進め、状態を答える。

    label はログに出す種類の名前（「動画」「YouTube取り込み」など）。
    explained_errors は、文面がそのまま利用者に伝わる例外。それ以外の例外は文面を見せず、
    failure_message を返してスタックトレースをログに残す。
    """

    def __init__(self, label: str, *, explained_errors: tuple[type[Exception], ...], failure_message: str) -> None:
        self._label = label
        self._explained_errors = explained_errors
        self._failure_message = failure_message
        self._jobs: dict[str, J] = {}
        # ジョブは、リクエストを受けるスレッドと処理を進めるスレッドの両方から読み書きする
        self._lock = threading.Lock()

    def start[S](self, job: J, convert: Callable[[J], S], **details: object) -> S:
        """ジョブを記録して裏で始め、convert で変換した今の状態をすぐに返す。details は開始のログに添える。"""
        with self._lock:
            self._jobs[job.id] = job
            snapshot = convert(job)
        logger.info("%sのジョブを開始: ジョブID=%s%s", self._label, job.id, _format_details(details))
        threading.Thread(target=self._run, args=(job,), name=f"job-{job.id}", daemon=True).start()
        return snapshot

    def get[S](self, job_id: str, convert: Callable[[J], S]) -> S | None:
        """ジョブを convert で変換して返す。無ければ None。"""
        with self._lock:
            job = self._jobs.get(job_id)
            return convert(job) if job else None

    def list_all[S](self, convert: Callable[[J], S]) -> list[S]:
        """ジョブを新しい順に convert で変換して返す。"""
        with self._lock:
            return [convert(job) for job in reversed(self._jobs.values())]

    def find(self, matches: Callable[[J], bool]) -> J | None:
        """条件に合う最初のジョブを返す。無ければ None。"""
        with self._lock:
            return next((job for job in self._jobs.values() if matches(job)), None)

    def clear(self) -> None:
        """記録を空にする（テスト用）。"""
        with self._lock:
            self._jobs.clear()

    def _run(self, job: J) -> None:
        result = None
        error: str | None = None
        try:
            result = job.work()
        except self._explained_errors as exc:
            # 原因は文面で分かる（設定の不足、素材の問題、YouTube側の制限など）。スタックトレースは出さない
            error = str(exc)
            logger.warning("%sのジョブが失敗: ジョブID=%s 理由=%s", self._label, job.id, error)
        except Exception:
            error = self._failure_message
            logger.exception("%sのジョブで想定外のエラー: ジョブID=%s", self._label, job.id)

        with self._lock:
            job.result = result
            job.error = error
            job.status = JobStatus.FAILED if error else JobStatus.DONE
            job.finished = time.monotonic()
        logger.info(
            "%sのジョブが終了: ジョブID=%s 状態=%s 所要=%d秒", self._label, job.id, job.status.value, job.elapsed_seconds
        )


def _format_details(details: dict[str, object]) -> str:
    return "".join(f" {key}={value!r}" if isinstance(value, str) else f" {key}={value}" for key, value in details.items())
