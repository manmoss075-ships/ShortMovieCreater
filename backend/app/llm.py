"""AIプロバイダーの切り替え口。エージェントは必ずここからモデルを受け取る。"""

import base64
import logging

from google import genai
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


class VideoGenerationError(Exception):
    """動画生成モデルが動画を返さなかった（内容の制限に触れた、モデル側の失敗など）。"""


def generate_video(prompt: str, *, aspect_ratio: str, duration_seconds: int) -> bytes:
    """動画生成モデル（Gemini Omni Flash）で動画を作り、mp4 の中身を返す。

    チャットモデルとは呼び出し方が違う（Interactions API）ので、get_chat_model とは別の入口にしている。
    完成するまで戻らない（数十秒〜数分かかる）。設定の上限時間を超えたら打ち切る。
    """
    settings = get_settings()
    logger.info(
        "使うモデル: %s（縦横比=%s 解像度=%s 長さ=%d秒）",
        settings.gemini_video_model,
        aspect_ratio,
        settings.gemini_video_resolution,
        duration_seconds,
    )

    client = genai.Client(api_key=get_api_key("gemini"))
    try:
        interaction = client.interactions.create(
            model=settings.gemini_video_model,
            input=prompt,
            response_format={
                "type": "video",
                "aspect_ratio": aspect_ratio,
                "resolution": settings.gemini_video_resolution,
                "duration": f"{duration_seconds}s",
            },
            # 作って終わり。後から編集しないので、サーバー側に残さない
            store=False,
            # 応答が返らないまま待ち続けないよう、呼び出し全体の上限時間を決める
            timeout=settings.gemini_video_timeout_seconds,
        )
    except genai.errors.APIError as exc:
        raise VideoGenerationError(f"動画生成モデルの呼び出しに失敗しました: {exc}") from exc
    except Exception as exc:
        if _is_timeout(exc):
            raise VideoGenerationError(
                f"{settings.gemini_video_timeout_seconds}秒待っても動画が完成しなかったので打ち切りました"
            ) from exc
        raise

    video = interaction.output_video
    if video is None or not video.data:
        raise VideoGenerationError(f"動画生成モデルが動画を返しませんでした（状態: {interaction.status}）")

    # SDK は base64 の文字列で返す
    return base64.b64decode(video.data) if isinstance(video.data, str) else bytes(video.data)


def _is_timeout(exc: BaseException) -> bool:
    """時間切れによる失敗か。

    SDK は場面によって違う例外を出す（httpx の ReadTimeout など、または TimeoutError を
    原因に持つ ContinuationInterruptedError）ので、まとめて見分ける。
    """
    return any(
        isinstance(e, TimeoutError) or type(e).__name__.endswith("Timeout")
        for e in (exc, exc.__cause__)
        if e is not None
    )
