import logging
import re
import time
import uuid
from pathlib import Path

from app.agents.video_maker import video_maker
from app.api_keys import ApiKeyUnavailableError
from app.config import get_settings
from app.schemas.video import Video, VideoRequest

logger = logging.getLogger(__name__)

# 動画のIDの形。ファイル名に使うので、これ以外は受け付けない
VIDEO_ID_PATTERN = r"^[0-9a-f]{32}$"


def create_video(request: VideoRequest) -> Video:
    """台本から動画を作り、ファイルに保存する。"""
    logger.info(
        "動画の作成を開始: タイトル=%r 向き=%s 長さ=%d秒 場面数=%d 追加の指示=%s",
        request.script.title,
        request.orientation.value,
        request.duration_seconds,
        len(request.script.scenes),
        "あり" if request.instructions.strip() else "なし",
    )
    started = time.perf_counter()

    try:
        result = video_maker.invoke({"request": request})
    except ApiKeyUnavailableError as exc:
        # 設定の不足で、原因は文面で分かる。スタックトレースは出さない
        logger.warning("動画の作成を中止: %s", exc)
        raise
    except Exception:
        logger.exception("動画の作成に失敗（%.1f秒）", time.perf_counter() - started)
        raise

    video_id = uuid.uuid4().hex
    path = _video_path(video_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(result["video"])
    logger.info("動画の作成が完了（%.1f秒）: 保存先=%s", time.perf_counter() - started, path)

    return Video(
        id=video_id,
        url=f"/api/videos/{video_id}/file",
        orientation=request.orientation,
        aspect_ratio=request.orientation.aspect_ratio,
        width=request.orientation.width,
        height=request.orientation.height,
        duration_seconds=request.duration_seconds,
    )


def find_video_file(video_id: str) -> Path | None:
    """保存してある動画ファイルの場所を返す。無ければ None。"""
    if not re.fullmatch(VIDEO_ID_PATTERN, video_id):
        return None
    path = _video_path(video_id)
    return path if path.is_file() else None


def _video_path(video_id: str) -> Path:
    return get_settings().video_dir / f"{video_id}.mp4"
