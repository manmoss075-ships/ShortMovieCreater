from typing import Literal

from pydantic import BaseModel, Field

from app.config import Provider
from app.schemas.asset import Asset, SpeechLine
from app.schemas.job import JobStatus
from app.schemas.video import Video

# AIに頼むこと。script: 台本を書く、video: 動画を作る、speech: 読み上げる
AiPurpose = Literal["script", "video", "speech"]


class AiInfo(BaseModel):
    """AIに頼む前に、画面が確かめること。APIキーの値は返さない。"""

    provider: Provider = Field(description="使うAIのプロバイダー")
    model: str = Field(description="使うモデル。料金の目安を出すのに使う")
    resolution: str | None = Field(default=None, description="動画の解像度。動画のほかは null")
    key_available: bool = Field(description="APIキーがあるか")


class AiResult(BaseModel):
    """AIに頼んだもの（request_id）の、今の状態と結果。"""

    status: JobStatus | None = Field(
        description="状態。null なら、ジョブの記録も、できたファイルも無い（アプリの再起動で失われた、取り消したなど）"
    )
    video: Video | None = Field(default=None, description="できた動画")
    asset: Asset | None = Field(default=None, description="できた読み上げの音声の素材")
    speech_lines: list[SpeechLine] = Field(
        default_factory=list, description="読み上げの音声の中の、行ごとの声の範囲。依頼した行を時刻の順に並べたもの"
    )
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
