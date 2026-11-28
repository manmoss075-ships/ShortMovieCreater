from typing import Literal

from pydantic import BaseModel, Field

from app.config import Provider

# 台本を書く言語。en: 英語、ja: 日本語
ScriptLanguage = Literal["en", "ja"]

# 画面の表示言語。en: 英語、ja: 日本語
UiLocale = Literal["en", "ja"]


class AppSettings(BaseModel):
    """画面の「設定」で変えられる値。"""

    script_provider: Provider = Field(description="台本を作るAIのプロバイダー: openai または gemini")
    script_language: ScriptLanguage = Field(default="en", description="台本を書く言語: en（英語）または ja（日本語）")
    ui_locale: UiLocale | None = Field(
        default=None, description="画面の表示言語: en（英語）または ja（日本語）。null ならブラウザーの言語に合わせる"
    )
