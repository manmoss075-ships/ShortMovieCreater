from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.layout import TextStyles
from app.schemas.asset import ASSET_ID_PATTERN
from app.schemas.job import JobStatus
from app.schemas.video import Video


class LayoutRequest(BaseModel):
    """切り抜いた動画を、縦型（9:16）のレイアウトに組み立てる依頼。AIは使わない。"""

    asset_id: str = Field(pattern=ASSET_ID_PATTERN, description="中央に置く動画の素材ID")
    title: str = Field(max_length=200, description="上部に出すタイトル")
    artist: str = Field(default="", max_length=200, description="上部に出すアーティスト名。空なら出さない")
    bottom_text: str = Field(
        default="", max_length=2000, description="下部に出す文字（歌詞・字幕・楽曲情報）。動画の間ずっと出す"
    )
    styles: TextStyles | None = Field(
        default=None,
        description="文字の見た目（大きさ・色・帯の色・書体）の上書き。null なら backend/layout.toml の設定のまま",
    )

    @model_validator(mode="after")
    def check_title(self) -> "LayoutRequest":
        if not self.title.strip():
            raise ValueError("タイトルを入力してください")
        return self


class LayoutJob(BaseModel):
    """縦型レイアウトに組み立てるジョブ。組み立ては時間がかかるので、依頼にはこれをすぐ返し、裏で進める。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["layout"] = Field(
        default="layout", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける"
    )
    status: JobStatus = Field(description="状態")
    title: str = Field(description="上部に出すタイトル")
    source_asset_id: str = Field(description="中央に置いた動画の素材ID")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    video: Video | None = Field(default=None, description="できた動画。できるまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
