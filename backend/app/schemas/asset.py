from datetime import datetime
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

# 1回の依頼に付けられる素材の数。動画生成モデルが受け取れる上限（画像6＋動画3）に合わせている
MAX_ASSETS = 9

# 素材のIDの形。ファイル名に使うので、これ以外は受け付けない
ASSET_ID_PATTERN = r"^[0-9a-f]{32}$"

# 素材に付けられる名前の長さ（文字数）
MAX_ASSET_TITLE_LENGTH = 200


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
    title: str = Field(default="", description="素材の名前。もとの動画のタイトルか、利用者が付けた名前。無ければ空")
    artist: str = Field(default="", description="もとの動画のチャンネル名（YouTube から取り込んだ動画だけ）。無ければ空")
    filename: str = Field(default="", description="アップロードしたときのファイル名。無ければ空")


class SpeechLine(BaseModel):
    """読み上げの音声の中の、1行分の声の範囲（音声の頭からの秒）。"""

    start_seconds: float
    end_seconds: float


class RequestedSpeech(BaseModel):
    """AIに頼んで作った読み上げの音声に残す、依頼の番号と、行ごとの声の範囲（依頼した行を時刻の順に並べたもの）。"""

    request_id: str
    lines: list[SpeechLine]


class AssetUpdate(BaseModel):
    """素材の名前の変更の依頼。"""

    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_ASSET_TITLE_LENGTH)] = Field(
        description="付ける名前。前後の空白は除く。空なら名前を消し、ファイル名の表示に戻す"
    )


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
