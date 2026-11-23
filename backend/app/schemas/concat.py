from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.job import JobStatus
from app.schemas.video import VIDEO_ID_PATTERN, Video

# 1回でつなげられる動画の数
MIN_CONCAT_VIDEOS = 2
MAX_CONCAT_VIDEOS = 20


class ConcatRequest(BaseModel):
    """作ってある動画を、並びの順に1本につなげる依頼。AIは使わない。"""

    video_ids: list[Annotated[str, Field(pattern=VIDEO_ID_PATTERN)]] = Field(
        min_length=MIN_CONCAT_VIDEOS,
        max_length=MAX_CONCAT_VIDEOS,
        description="つなげる動画のID。この順につなげる。同じ動画を2回入れてもよい",
    )
    title: str = Field(default="", max_length=200, description="タスクの一覧に出す名前。空なら決まった名前にする")


class ConcatJob(BaseModel):
    """動画をつなげるジョブ。つなげるのは時間がかかるので、依頼にはこれをすぐ返し、裏で進める。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["concat"] = Field(
        default="concat", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける"
    )
    status: JobStatus = Field(description="状態")
    title: str = Field(description="タスクの名前")
    source_video_ids: list[str] = Field(description="つなげた動画のID（つなげた順）")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    video: Video | None = Field(default=None, description="できた動画。できるまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
