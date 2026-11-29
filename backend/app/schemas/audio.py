from pydantic import BaseModel, Field

from app.schemas.asset import ASSET_ID_PATTERN

# 音声の何秒目から使うかの上限
MAX_AUDIO_START_SECONDS = 3600


class OverlayAudio(BaseModel):
    """作る動画に重ねる音声（素材の音声。曲・ビート・ナレーションなど）。動画をつなげるときと、縦型にするときに使う。"""

    asset_id: str = Field(pattern=ASSET_ID_PATTERN, description="音声の素材のID")
    volume: float = Field(default=1.0, ge=0, le=2, description="音量の倍率。1 でそのまま")
    keep_original: bool = Field(
        default=True, description="もとの動画の音も残して重ねるか。false なら、この音声だけにする"
    )
    loop: bool = Field(default=False, description="動画より短い音声を、終わりまで繰り返すか")
    start_seconds: float = Field(
        default=0, ge=0, le=MAX_AUDIO_START_SECONDS, description="音声の何秒目から使うか（前奏を飛ばすときなど）"
    )
