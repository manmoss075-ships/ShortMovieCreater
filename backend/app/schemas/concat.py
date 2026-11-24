from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.job import JobStatus
from app.schemas.video import VIDEO_ID_PATTERN, Video

# 1回でつなげられる動画の数
MIN_CONCAT_VIDEOS = 2
MAX_CONCAT_VIDEOS = 20


class ConcatTransition(StrEnum):
    """つなぎ目の効果。"""

    NONE = "none"  # 効果なし（カット）
    FADE = "fade"  # クロスフェード
    FADE_BLACK = "fade_black"  # 黒を挟んでフェード
    FADE_WHITE = "fade_white"  # 白を挟んでフェード
    SLIDE_LEFT = "slide_left"  # 次の動画が右から左へ入ってくる
    SLIDE_RIGHT = "slide_right"  # 次の動画が左から右へ入ってくる
    SLIDE_UP = "slide_up"  # 次の動画が下から上へ入ってくる
    SLIDE_DOWN = "slide_down"  # 次の動画が上から下へ入ってくる
    WHIP_PAN = "whip_pan"  # カメラを素早く振ったようなブレで切り替える
    GLITCH = "glitch"  # 色ずれとノイズで乱れさせて切り替える


class ConcatRequest(BaseModel):
    """作ってある動画を、並びの順に1本につなげる依頼。AIは使わない。"""

    video_ids: list[Annotated[str, Field(pattern=VIDEO_ID_PATTERN)]] = Field(
        min_length=MIN_CONCAT_VIDEOS,
        max_length=MAX_CONCAT_VIDEOS,
        description="つなげる動画のID。この順につなげる。同じ動画を2回入れてもよい",
    )
    title: str = Field(default="", max_length=200, description="タスクの一覧に出す名前。空なら決まった名前にする")
    transition: ConcatTransition = Field(
        default=ConcatTransition.NONE, description="つなぎ目の効果。すべてのつなぎ目に同じ効果を使う"
    )


class ConcatJob(BaseModel):
    """動画をつなげるジョブ。つなげるのは時間がかかるので、依頼にはこれをすぐ返し、裏で進める。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["concat"] = Field(
        default="concat", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける"
    )
    status: JobStatus = Field(description="状態")
    title: str = Field(description="タスクの名前")
    source_video_ids: list[str] = Field(description="つなげた動画のID（つなげた順）")
    transition: ConcatTransition = Field(description="つなぎ目の効果")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    video: Video | None = Field(default=None, description="できた動画。できるまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
