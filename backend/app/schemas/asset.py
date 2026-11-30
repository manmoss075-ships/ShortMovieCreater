from datetime import datetime
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path

from pydantic import BaseModel, Field

# 1回の依頼に付けられる素材の数。動画生成モデルが受け取れる上限（画像6＋動画3）に合わせている
MAX_ASSETS = 9

# 素材のIDの形。ファイル名に使うので、これ以外は受け付けない
ASSET_ID_PATTERN = r"^[0-9a-f]{32}$"


class AssetKind(StrEnum):
    """素材の種類。"""

    IMAGE = "image"
    VIDEO = "video"
    AUDIO = "audio"  # 曲など。AIの参考には使えず、Movie や縦型の動画に重ねる


class Asset(BaseModel):
    """成果物（台本・動画）を作るときに参考にする素材や、Movie や縦型の動画に使う画像・動画・音声。本体は url から取得する。"""

    id: str = Field(description="素材のID")
    kind: AssetKind = Field(description="種類。画像・動画・音声")
    mime_type: str = Field(description="ファイルの種類。image/jpeg など")
    url: str = Field(description="素材ファイルのURL")
    created_at: datetime = Field(description="保存した日時（YouTube の動画なら取り込んだ日時）")
    title: str = Field(default="", description="もとの動画のタイトル（YouTube から取り込んだ動画だけ）。無ければ空")
    artist: str = Field(default="", description="もとの動画のチャンネル名（YouTube から取り込んだ動画だけ）。無ければ空")
    filename: str = Field(default="", description="アップロードしたときのファイル名。無ければ空")


# ここから下は、エージェントに渡す形。番号（number）は依頼に付けた順の 1, 2, …。
# 台本を作るAIと動画を作るAIに同じ番号で渡すので、台本の「参考1」が動画でも同じ素材を指す。


@dataclass(frozen=True)
class ScriptReference:
    """台本を作るAIに見せる素材。動画は、抜き出した数コマの画像にして見せる。"""

    number: int
    kind: AssetKind
    images: list[bytes]  # JPEG


@dataclass(frozen=True)
class VideoReference:
    """動画を作るAIに渡す素材。モデルが受け取れる大きさ・長さにしたファイル。"""

    number: int
    kind: AssetKind
    path: Path
    mime_type: str
