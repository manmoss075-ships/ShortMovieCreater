from enum import StrEnum


class JobStatus(StrEnum):
    """裏で進めるジョブ（動画の作成、YouTubeからの取り込みなど）の状態。"""

    RUNNING = "running"  # 処理中
    DONE = "done"  # 終わった
    FAILED = "failed"  # 失敗した
