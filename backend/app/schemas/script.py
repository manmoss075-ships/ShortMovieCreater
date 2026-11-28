from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from app.config import Provider
from app.schemas.app_settings import ScriptLanguage
from app.schemas.asset import ASSET_ID_PATTERN, MAX_ASSETS


# Scene と Script は、AIに渡す出力形式（JSON Schema）としても使う。
# OpenAI・Gemini の両方が強制できる書き方だけを使うこと:
#   - 全項目を必須にする（既定値を付けない）。無くてもよい項目は `str | None` と書く
#   - 数値の範囲は ge / le、配列の件数は min_length / max_length（gt / lt や文字数の制限は
#     Gemini 側で無視される）
#   - 項目の説明（description）はAIへの指示になるので必ず書く
# 守れているかは tests/test_script_schema.py が確かめる。


class Scene(BaseModel):
    """台本の1場面。"""

    # 定義にない項目を禁止する（JSON Schema の additionalProperties: false）
    model_config = ConfigDict(extra="forbid")

    narration: str = Field(description="ナレーターが読み上げる文章。字幕ありの動画では、そのまま字幕にもなる")
    visual: str = Field(description="動画生成AIに渡す、この場面の映像の指示")
    seconds: float = Field(ge=1, description="この場面の長さ（秒）")


class Script(BaseModel):
    """ショート動画の台本。"""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(description="動画のタイトル")
    scenes: list[Scene] = Field(min_length=1, description="場面の一覧。再生順")


class ScriptRequest(BaseModel):
    """台本の作成依頼。current_script を付けると、その台本の書き直しの依頼になる。"""

    theme: str = Field(min_length=1, max_length=500, description="動画のテーマ")
    # 上限は、動画生成モデルが1回で作れる長さ（schemas/video.py の MAX_VIDEO_SECONDS）に合わせている。
    # これより長い台本は書けても動画にできない
    duration_seconds: int = Field(default=15, ge=5, le=15, description="動画全体の長さ（秒）")
    instructions: str = Field(default="", max_length=1000, description="台本への追加の指示（口調、入れたい内容など）")
    provider: Provider | None = Field(default=None, description="使うAIプロバイダー。省略時は設定の既定値")
    language: ScriptLanguage | None = Field(default=None, description="台本を書く言語。省略時は設定の値")
    current_script: Script | None = Field(
        default=None,
        description="書き直してもらう今の台本（画面で手直しした内容を含む）。新しく作るときは null",
    )
    revision_instructions: str = Field(
        default="",
        max_length=1000,
        description="今の台本をどう直すかの指示。current_script があって空なら、同じ条件で別の案を作る",
    )
    asset_ids: list[Annotated[str, Field(pattern=ASSET_ID_PATTERN)]] = Field(
        default_factory=list,
        max_length=MAX_ASSETS,
        description="参考にする素材（画像・動画）のID。並び順が「参考1」「参考2」…の番号になる",
    )
