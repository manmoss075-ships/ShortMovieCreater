from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.asset import Asset
from app.schemas.job import JobStatus

# 1回で取り込める長さ（秒）。参考の素材には十分で、ダウンロードと変換の時間も抑えられる
MAX_IMPORT_SECONDS = 90
# 短すぎる範囲は、切り出しても動画として扱いにくいので断る
MIN_IMPORT_SECONDS = 1


class YoutubeInfo(BaseModel):
    """取り込む前に確かめる、YouTube の動画の情報。"""

    video_id: str = Field(description="YouTube の動画のID（11文字）。画面の埋め込みプレーヤーに使う")
    url: str = Field(description="動画の URL（watch?v= の形にそろえたもの）")
    title: str = Field(description="動画のタイトル")
    channel: str = Field(description="チャンネル名。分からなければ空文字")
    duration_seconds: float = Field(description="動画の長さ（秒）")
    thumbnail_url: str | None = Field(default=None, description="サムネイル画像の URL")


class YoutubeImportRequest(BaseModel):
    """YouTube の動画の一部を、参考の素材として取り込む依頼。"""

    url: str = Field(min_length=1, max_length=2000, description="YouTube の動画の URL（watch・youtu.be・shorts）")
    start_seconds: float = Field(ge=0, description="切り出しの開始（秒）")
    end_seconds: float = Field(gt=0, description="切り出しの終了（秒）")

    @model_validator(mode="after")
    def check_range(self) -> "YoutubeImportRequest":
        length = self.end_seconds - self.start_seconds
        if length < MIN_IMPORT_SECONDS:
            raise ValueError(f"終了は開始より{MIN_IMPORT_SECONDS}秒以上あとにしてください")
        if length > MAX_IMPORT_SECONDS:
            raise ValueError(f"1回で取り込めるのは{MAX_IMPORT_SECONDS}秒までです（いま{length:g}秒）")
        return self


class YoutubeImportJob(BaseModel):
    """YouTube から取り込むジョブ。ダウンロードと変換は時間がかかるので、依頼にはこれをすぐ返し、裏で進める。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["youtube_import"] = Field(
        default="youtube_import", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける"
    )
    status: JobStatus = Field(description="状態")
    title: str = Field(description="動画のタイトル。取得できるまでは URL")
    channel: str = Field(default="", description="チャンネル名。取得できるまでは空文字")
    url: str = Field(description="取り込む動画の URL")
    start_seconds: float = Field(description="切り出しの開始（秒）")
    end_seconds: float = Field(description="切り出しの終了（秒）")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    asset: Asset | None = Field(default=None, description="取り込んだ素材。終わるまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
