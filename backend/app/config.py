from functools import lru_cache
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

Provider = Literal["openai", "gemini"]


class Settings(BaseSettings):
    """環境変数（または backend/.env）から読む設定。"""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # ログに出す最低レベル: DEBUG / INFO / WARNING / ERROR
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    # 既定で使うAIプロバイダー。リクエストごとに上書きもできる
    llm_provider: Provider = "openai"
    openai_model: str = "gpt-6.1-sol"
    gemini_model: str = "gemini-2.0-flash"

    # 動画を生成するモデル（Gemini Omni Flash）。
    # チャット用のAPIでは呼べないので、上の gemini_model とは分けている
    gemini_video_model: str = "gemini-omni-1.2-flash"

    # APIキー。ここ（backend/.env）に書いてあればそれを使う。
    # 空のプロバイダーは、下の AWS Secrets Manager から取得する。
    # SecretStr なので、設定を丸ごと表示・ログ出力しても値は ********** になる
    openai_api_key: SecretStr = SecretStr("")
    gemini_api_key: SecretStr = SecretStr("")

    # APIキーの保存先（AWS Secrets Manager）。上が空のときだけ使う
    aws_region: str = "ap-northeast-1"
    openai_api_key_secret_id: str = "short-movie-creater/openai-api-key"
    gemini_api_key_secret_id: str = "short-movie-creater/gemini-api-key"


@lru_cache
def get_settings() -> Settings:
    return Settings()
