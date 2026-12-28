from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, Field

from app.schemas.asset import ASSET_ID_PATTERN, MAX_ASSETS
from app.schemas.orientation import VideoOrientation
from app.schemas.script import Script, ScriptDetails

# 保存した台本のIDの形。ファイル名に使うので、これ以外は受け付けない
SAVED_SCRIPT_ID_PATTERN = r"^[0-9a-f]{32}$"


class SavedScriptInput(BaseModel):
    """保存する台本。台本のほかに、作ったときの条件と参考素材も残す（台本の画面で開き直すときと、動画の依頼に使う）。"""

    script: Script = Field(description="台本（画面で手直しした内容を含む）")
    theme: str = Field(default="", max_length=500, description="台本を作ったときのテーマ")
    duration_seconds: int = Field(default=15, ge=5, le=15, description="台本を作ったときの長さ（秒）")
    orientation: VideoOrientation = Field(
        default=VideoOrientation.VERTICAL,
        description="台本を作ったときの動画の向き。動画の向きの初期値にする。前に保存した台本では縦型",
    )
    instructions: str = Field(default="", max_length=1000, description="台本を作ったときの追加の指示")
    details: ScriptDetails = Field(
        default_factory=ScriptDetails, description="台本を作ったときの詳細設定。前に保存した台本では空"
    )
    asset_ids: list[Annotated[str, Field(pattern=ASSET_ID_PATTERN)]] = Field(
        default_factory=list,
        max_length=MAX_ASSETS,
        description="参考にした素材のID。並び順が「参考1」「参考2」…の番号。動画の依頼にも同じ順で渡す",
    )


class SavedScript(SavedScriptInput):
    """保存してある台本。"""

    id: str = Field(description="保存した台本のID")
    updated_at: datetime = Field(description="最後に保存した日時")
