"""AIに頼む前の確かめ（モデルとAPIキー）と、頼んだものの受け取り。どちらもAIは呼ばない。"""

import logging

from app.api_keys import ApiKeyUnavailableError, get_api_key
from app.config import Provider, get_settings
from app.schemas.ai import AiInfo, AiPurpose, AiResult
from app.schemas.job import JobStatus
from app.services import narration, video_job
from app.services.app_settings import get_app_settings
from app.services.asset import find_requested_speech
from app.services.video import find_requested_video

logger = logging.getLogger(__name__)


def get_ai_info(purpose: AiPurpose) -> AiInfo:
    """使うモデルと、APIキーがあるかを返す。キーが backend/.env に無ければ AWS に問い合わせるので、頼むときにだけ呼ぶ。"""
    settings = get_settings()
    resolution = None
    if purpose == "script":
        provider = get_app_settings().script_provider
        model = {"openai": settings.openai_model, "gemini": settings.gemini_model}[provider]
    else:
        # 動画と読み上げは、いつも Gemini で作る（app/llm.py）
        provider = "gemini"
        model = settings.gemini_video_model if purpose == "video" else settings.gemini_tts_model
        resolution = settings.gemini_video_resolution if purpose == "video" else None
    return AiInfo(provider=provider, model=model, resolution=resolution, key_available=_has_key(provider))


def _has_key(provider: Provider) -> bool:
    try:
        return get_api_key(provider) != ""
    except ApiKeyUnavailableError as exc:
        logger.warning("%s", exc)
        return False


def get_ai_result(request_id: str) -> AiResult:
    """画面が付けた番号の依頼の、今の状態と結果を返す。ジョブの記録が消えていても、できたファイルから探す。"""
    job = video_job.find_requested_job(request_id) or narration.find_requested_job(request_id)
    if job is not None and job.status is not JobStatus.DONE:
        return AiResult(status=job.status, error=job.error)
    # 終わったジョブも、できたあとに消したファイルを渡さないよう、ファイルから探す
    video = find_requested_video(request_id)
    if video is not None:
        return AiResult(status=JobStatus.DONE, video=video)
    speech = find_requested_speech(request_id)
    if speech is not None:
        asset, found = speech
        return AiResult(status=JobStatus.DONE, asset=asset, speech_lines=found.lines)
    return AiResult(status=None)
