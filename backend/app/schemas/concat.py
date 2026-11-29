from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.asset import ASSET_ID_PATTERN
from app.schemas.job import JobStatus
from app.schemas.video import VIDEO_ID_PATTERN, Video

# 1回でつなげられる動画・画像の数。1本だけなら、音声を重ねたり、画像を動画にしたりするのに使う
MIN_CONCAT_VIDEOS = 1
MAX_CONCAT_VIDEOS = 20
# 画像を出す長さ（秒）の範囲と既定値
MIN_IMAGE_SECONDS = 0.5
MAX_IMAGE_SECONDS = 60
DEFAULT_IMAGE_SECONDS = 3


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


class ConcatClip(BaseModel):
    """つなげる1本。作ってある動画（video_id）か、素材の画像・動画（asset_id）のどちらか1つを指定する。"""

    video_id: Annotated[str, Field(pattern=VIDEO_ID_PATTERN)] | None = Field(
        default=None, description="作ってある動画のID"
    )
    asset_id: Annotated[str, Field(pattern=ASSET_ID_PATTERN)] | None = Field(
        default=None, description="素材（アップロードした画像・動画、YouTube から取り込んだ動画）のID"
    )
    image_seconds: float = Field(
        default=DEFAULT_IMAGE_SECONDS,
        ge=MIN_IMAGE_SECONDS,
        le=MAX_IMAGE_SECONDS,
        description="素材が画像のとき、出しておく長さ（秒）。動画では使わない",
    )

    @model_validator(mode="after")
    def _one_source(self) -> "ConcatClip":
        if (self.video_id is None) == (self.asset_id is None):
            raise ValueError("video_id と asset_id のどちらか1つを指定してください")
        return self


class ConcatAudio(BaseModel):
    """つなげた動画に重ねる音声（素材の音声）。"""

    asset_id: str = Field(pattern=ASSET_ID_PATTERN, description="音声の素材のID")
    volume: float = Field(default=1.0, ge=0, le=2, description="音量の倍率。1 でそのまま")
    keep_original: bool = Field(
        default=True, description="もとの動画の音も残して重ねるか。false なら、この音声だけにする"
    )
    loop: bool = Field(default=False, description="動画より短い音声を、終わりまで繰り返すか")


class ConcatRequest(BaseModel):
    """作ってある動画や素材の画像・動画を、並びの順に1本につなげる依頼。音声を重ねることもできる。AIは使わない。"""

    clips: list[ConcatClip] = Field(
        default=[],
        max_length=MAX_CONCAT_VIDEOS,
        description="つなげる動画・画像。この順につなげる。同じものを2回入れてもよい",
    )
    video_ids: list[Annotated[str, Field(pattern=VIDEO_ID_PATTERN)]] = Field(
        default=[],
        max_length=MAX_CONCAT_VIDEOS,
        description="作ってある動画だけをつなげるときの簡単な書き方。clips と一緒には使えない",
    )
    title: str = Field(default="", max_length=200, description="タスクの一覧に出す名前。空なら決まった名前にする")
    transition: ConcatTransition = Field(
        default=ConcatTransition.NONE, description="つなぎ目の効果。すべてのつなぎ目に同じ効果を使う"
    )
    audio: ConcatAudio | None = Field(default=None, description="重ねる音声。無ければ動画の音だけ")

    @model_validator(mode="after")
    def _clips_or_video_ids(self) -> "ConcatRequest":
        if self.clips and self.video_ids:
            raise ValueError("clips と video_ids は一緒に使えません")
        if not self.clips:
            self.clips = [ConcatClip(video_id=video_id) for video_id in self.video_ids]
            self.video_ids = []
        if len(self.clips) < MIN_CONCAT_VIDEOS:
            raise ValueError(f"つなげる動画・画像を{MIN_CONCAT_VIDEOS}つ以上指定してください")
        return self


class ConcatJob(BaseModel):
    """動画・画像をつなげるジョブ。つなげるのは時間がかかるので、依頼にはこれをすぐ返し、裏で進める。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["concat"] = Field(
        default="concat", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける"
    )
    status: JobStatus = Field(description="状態")
    title: str = Field(description="タスクの名前")
    source_video_ids: list[str] = Field(description="つなげた動画のうち、作ってある動画のID（つなげた順）")
    clip_count: int = Field(description="つなげた動画・画像の数")
    audio_asset_id: str | None = Field(default=None, description="重ねた音声の素材のID。無ければ null")
    transition: ConcatTransition = Field(description="つなぎ目の効果")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    video: Video | None = Field(default=None, description="できた動画。できるまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
