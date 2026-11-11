from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

Provider = Literal["openai", "gemini"]


class Settings(BaseSettings):
    """環境変数（または backend/.env）から読む設定。"""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # 既定で使うAIプロバイダー。リクエストごとに上書きもできる
    llm_provider: Provider = "openai"
    openai_model: str = "gpt-4o-mini"
    gemini_model: str = "gemini-2.0-flash"

    # APIキーの保存先（AWS Secrets Manager）
    aws_region: str = "ap-northeast-1"
    openai_api_key_secret_id: str = "short-movie-creater/openai-api-key"
    gemini_api_key_secret_id: str = "short-movie-creater/gemini-api-key"


@lru_cache
def get_settings() -> Settings:
    return Settings()
