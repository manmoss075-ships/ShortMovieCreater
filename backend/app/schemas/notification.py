from datetime import datetime

from pydantic import BaseModel

from app.schemas.job import JobStatus


class Notification(BaseModel):
    """画面のベルに出す通知1件。いまはタスクが終わった（完了・失敗した）ときに作る。"""

    id: str
    # 終わったタスクのID。画面はこれでタスクを開く（タスクを消したあとは開けない）
    job_id: str
    # タスクの終わり方（done か failed）
    status: JobStatus
    # 通知の見出し（「縦型レイアウトが完了しました」など）
    title: str
    # タスクの名前、または失敗の理由
    message: str
    created_at: datetime
    # ベルを開いて見たか
    read: bool = False
