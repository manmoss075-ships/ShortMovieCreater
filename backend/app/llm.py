"""AIプロバイダーの切り替え口。エージェントは必ずここからモデルを受け取る。"""

import logging

from langchain.chat_models import init_chat_model
from langchain_core.language_models import BaseChatModel

from app.api_keys import get_api_key
from app.config import Provider, get_settings

logger = logging.getLogger(__name__)


def get_chat_model(provider: Provider | None = None) -> BaseChatModel:
    """指定したプロバイダーのチャットモデルを返す。省略時は設定の既定値を使う。"""
    settings = get_settings()
    provider = provider or settings.llm_provider

    # (LangChain 上のプロバイダー名, モデル名)
    langchain_provider, model = {
        "openai": ("openai", settings.openai_model),
        "gemini": ("google_genai", settings.gemini_model),
    }[provider]

    logger.info("使うモデル: %s（%s）", model, provider)
    return init_chat_model(
        model,
        model_provider=langchain_provider,
        api_key=get_api_key(provider),
    )
