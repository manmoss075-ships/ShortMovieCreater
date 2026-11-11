from pydantic import BaseModel, Field

from app.config import Provider


class ScriptRequest(BaseModel):
    """台本の作成依頼。"""

    theme: str = Field(min_length=1, max_length=500, description="動画のテーマ")
    duration_seconds: int = Field(default=30, ge=5, le=180, description="動画全体の長さ（秒）")
    provider: Provider | None = Field(default=None, description="使うAIプロバイダー。省略時は設定の既定値")


class Scene(BaseModel):
    """台本の1場面。"""

    narration: str = Field(description="読み上げる文章")
    visual: str = Field(description="画面に映す内容の説明")
    seconds: float = Field(gt=0, description="この場面の長さ（秒）")


class Script(BaseModel):
    """ショート動画の台本。"""

    title: str = Field(description="動画のタイトル")
    scenes: list[Scene] = Field(description="場面の一覧。再生順")
