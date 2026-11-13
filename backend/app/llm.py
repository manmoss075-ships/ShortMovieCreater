"""AIプロバイダーの切り替え口。エージェントは必ずここからモデルを受け取る。"""

import base64
import logging
import time
from pathlib import Path

from google import genai
from google.genai import types
from langchain.chat_models import init_chat_model
from langchain_core.language_models import BaseChatModel

from app.api_keys import get_api_key
from app.config import Provider, get_settings
from app.schemas.asset import AssetKind, VideoReference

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


# 修正するときにアップロードした動画が、読める状態になるのを待つ上限と、確かめる間隔（秒）
_UPLOAD_TIMEOUT_SECONDS = 120
_UPLOAD_POLL_SECONDS = 2


class VideoGenerationError(Exception):
    """動画生成モデルが動画を返さなかった（内容の制限に触れた、モデル側の失敗など）。"""


def generate_video(
    prompt: str, *, aspect_ratio: str, duration_seconds: int, references: list[VideoReference] | None = None
) -> bytes:
    """動画生成モデル（Gemini Omni Flash）で動画を作り、mp4 の中身を返す。

    references は見た目の参考にする素材。画像はそのまま、動画は Gemini にいったんアップロードして渡す。

    チャットモデルとは呼び出し方が違う（Interactions API）ので、get_chat_model とは別の入口にしている。
    完成するまで戻らない（数十秒〜数分かかる）。設定の上限時間を超えたら打ち切る。
    断られたとき（利用枠の上限など）は、再試行せずにすぐ失敗にする。
    """
    settings = get_settings()
    logger.info(
        "使うモデル: %s（縦横比=%s 解像度=%s 長さ=%d秒 参考素材=%d点）",
        settings.gemini_video_model,
        aspect_ratio,
        settings.gemini_video_resolution,
        duration_seconds,
        len(references or []),
    )
    response_format = {
        "type": "video",
        "aspect_ratio": aspect_ratio,
        "resolution": settings.gemini_video_resolution,
        "duration": f"{duration_seconds}s",
    }
    client = _video_client()
    if not references:
        return _request_video(client, prompt, response_format)

    uploaded: list[types.File] = []
    try:
        # 素材を番号順に並べ、最後に依頼文を置く（依頼文が「1つ目は参考1」と順番で説明している）
        items: list[dict] = []
        for reference in sorted(references, key=lambda r: r.number):
            if reference.kind is AssetKind.IMAGE:
                data = base64.b64encode(reference.path.read_bytes()).decode()
                items.append({"type": "image", "data": data, "mime_type": reference.mime_type})
            else:
                file = _upload_video(client, reference.path)
                uploaded.append(file)
                items.append({"type": "video", "uri": file.uri, "mime_type": reference.mime_type})
        items.append({"type": "text", "text": prompt})
        return _request_video(client, items, response_format)
    finally:
        for file in uploaded:
            _delete_uploaded(client, file)


def edit_video(source: Path, prompt: str, *, aspect_ratio: str) -> bytes:
    """作ってある動画（mp4）を、指示のとおりに直した新しい動画の中身を返す。

    もとの動画は Gemini にいったんアップロードして渡し、終わったら消す。
    長さはもとの動画に合わせてモデルが決めるので、指定しない。
    待ち時間と失敗の扱いは generate_video と同じ。
    """
    settings = get_settings()
    logger.info(
        "使うモデル: %s（動画の修正 縦横比=%s 解像度=%s もとの動画=%s）",
        settings.gemini_video_model,
        aspect_ratio,
        settings.gemini_video_resolution,
        source.name,
    )
    client = _video_client()
    uploaded = _upload_video(client, source)
    try:
        return _request_video(
            client,
            [
                {"type": "video", "uri": uploaded.uri, "mime_type": "video/mp4"},
                {"type": "text", "text": prompt},
            ],
            {"type": "video", "aspect_ratio": aspect_ratio, "resolution": settings.gemini_video_resolution},
        )
    finally:
        _delete_uploaded(client, uploaded)


def _video_client() -> genai.Client:
    return genai.Client(
        api_key=get_api_key("gemini"),
        # SDK に再試行させない。利用枠の上限（429）で断られると、SDK は応答の Retry-After の
        # 秒数だけ黙って待ってから再試行する。無料枠だとそれが約19時間になり、timeout も
        # 効かないので、生成中に見えるまま止まってしまう
        http_options=types.HttpOptions(retry_options=types.HttpRetryOptions(attempts=1)),
    )


def _upload_video(client: genai.Client, source: Path) -> types.File:
    """動画を Gemini にアップロードし、モデルが読める状態になるまで待つ。"""
    try:
        uploaded = client.files.upload(file=source, config={"mime_type": "video/mp4"})
        deadline = time.monotonic() + _UPLOAD_TIMEOUT_SECONDS
        # アップロードの直後は Gemini 側で処理中になり、終わるまで入力に使えない
        while _state_name(uploaded) == "PROCESSING":
            if time.monotonic() > deadline:
                raise VideoGenerationError(
                    f"渡した動画の読み込みが{_UPLOAD_TIMEOUT_SECONDS}秒待っても終わらなかったので打ち切りました"
                )
            time.sleep(_UPLOAD_POLL_SECONDS)
            uploaded = client.files.get(name=uploaded.name)
    except genai.errors.APIError as exc:
        raise VideoGenerationError(f"動画を Gemini に渡せませんでした: {exc}") from exc
    if _state_name(uploaded) != "ACTIVE":
        raise VideoGenerationError(f"Gemini が動画を読み込めませんでした（状態: {_state_name(uploaded)}）")
    return uploaded


def _delete_uploaded(client: genai.Client, file: types.File) -> None:
    try:
        client.files.delete(name=file.name)
    except Exception:
        # 消せなくても Gemini 側で48時間後に消える。動画の結果には影響させない
        logger.warning("アップロードした動画を消せませんでした: %s", file.name, exc_info=True)


def _state_name(file: types.File) -> str:
    # SDK は状態を列挙型で返す。知らない値は文字列のまま返ってくるので、どちらでも名前にする
    return getattr(file.state, "name", None) or str(file.state)


def _request_video(client: genai.Client, input: str | list[dict], response_format: dict) -> bytes:
    """動画生成モデルを呼び、返ってきた動画（mp4）の中身を返す。失敗は VideoGenerationError にまとめる。"""
    settings = get_settings()
    try:
        interaction = client.interactions.create(
            model=settings.gemini_video_model,
            input=input,
            response_format=response_format,
            # 続きの会話はしないので、サーバー側に残さない。修正するときは保存してある動画を渡し直す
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
        # Interactions API は、断られたとき genai.errors.APIError とは別系統の例外を出す。
        # SDK の非公開モジュールにあるクラスなので、HTTPの状態コードを持っているかで見分ける
        status_code = getattr(exc, "status_code", None)
        if status_code == 429:
            raise VideoGenerationError(
                "Gemini の利用枠の上限に達しているため、動画を作れませんでした。"
                "https://ai.dev/rate-limit で利用枠を確認してください"
                f"（Gemini からの応答: {_api_message(exc)}）"
            ) from exc
        if isinstance(status_code, int):
            raise VideoGenerationError(
                f"動画生成モデルの呼び出しに失敗しました（HTTP {status_code}）: {_api_message(exc)}"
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


def _api_message(exc: BaseException) -> str:
    """Gemini が返したエラーの文面。応答の本文から取り出せなければ、例外の文面を返す。"""
    body = getattr(exc, "body", None)
    if isinstance(body, dict) and isinstance(body.get("error"), dict) and body["error"].get("message"):
        return str(body["error"]["message"])
    return str(exc)
