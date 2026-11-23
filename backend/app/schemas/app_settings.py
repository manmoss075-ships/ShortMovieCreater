from pydantic import BaseModel, Field

from app.config import Provider


class AppSettings(BaseModel):
    """画面の「設定」で変えられる値。"""

    script_provider: Provider = Field(description="台本を作るAIのプロバイダー: openai または gemini")
