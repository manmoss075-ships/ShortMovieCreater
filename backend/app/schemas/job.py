from enum import StrEnum

# 画面がAIへの依頼に付ける番号の形
REQUEST_ID_PATTERN = r"^[0-9a-f]{32}$"


class JobStatus(StrEnum):
    """裏で進めるジョブ（動画の作成、YouTubeからの取り込みなど）の状態。"""

    RUNNING = "running"  # 処理中
    DONE = "done"  # 終わった
    FAILED = "failed"  # 失敗した
