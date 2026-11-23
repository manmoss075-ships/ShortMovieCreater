import logging
import re
import shutil
import tempfile
import time
import uuid
from pathlib import Path

from app.agents.video_editor import video_editor
from app.agents.video_maker import video_maker
from app.config import get_settings
from app.llm import VideoGenerationError
from app.schemas.video import Video, VideoEditRequest, VideoOrientation, VideoRequest
from app.services.asset import references_for_video

logger = logging.getLogger(__name__)

# 動画のIDの形。ファイル名に使うので、これ以外は受け付けない
VIDEO_ID_PATTERN = r"^[0-9a-f]{32}$"


def create_video(request: VideoRequest) -> Video:
    """台本から動画を作り、ファイルに保存する。"""
    logger.info(
        "動画の作成を開始: タイトル=%r 向き=%s 声=%s 字幕=%s 長さ=%d秒 場面数=%d 追加の指示=%s 参考素材=%d点",
        request.script.title,
        request.orientation.value,
        request.narrator_voice.value,
        "あり" if request.subtitles else "なし",
        request.duration_seconds,
        len(request.script.scenes),
        "あり" if request.instructions.strip() else "なし",
        len(request.asset_ids),
    )
    started = time.perf_counter()

    # 失敗のログはジョブの土台（services/job_runner.py）がまとめて出す
    # 素材をモデルに渡せる形にしたファイルは、作り終わったら要らないので一時フォルダーに置く
    with tempfile.TemporaryDirectory() as work_dir:
        references = references_for_video(request.asset_ids, Path(work_dir))
        result = video_maker.invoke({"request": request, "references": references})

    video = _save(result["video"], request.orientation, request.duration_seconds)
    logger.info("動画の作成が完了（%.1f秒）: 動画ID=%s", time.perf_counter() - started, video.id)
    return video


def edit_video(source: Video, request: VideoEditRequest) -> Video:
    """作ってある動画を指示のとおりに直し、新しい動画として保存する。もとの動画は残す。"""
    logger.info("動画の修正を開始: もとの動画ID=%s 向き=%s", source.id, source.orientation.value)
    started = time.perf_counter()

    path = find_video_file(source.id)
    if path is None:
        raise VideoGenerationError("もとの動画のファイルが見つかりません（backend/data/videos/ から消えています）")

    result = video_editor.invoke(
        {"source": path, "orientation": source.orientation, "instructions": request.instructions}
    )

    # 長さはもとの動画のものを引き継ぐ（修正では長さを変えない）
    video = _save(result["video"], source.orientation, source.duration_seconds)
    logger.info("動画の修正が完了（%.1f秒）: 動画ID=%s", time.perf_counter() - started, video.id)
    return video


def _save(content: bytes, orientation: VideoOrientation, duration_seconds: int) -> Video:
    """動画の中身をファイルに保存し、その動画の情報を返す。"""
    video_id = uuid.uuid4().hex
    path = _video_path(video_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    return _to_video(video_id, orientation, duration_seconds)


def _to_video(video_id: str, orientation: VideoOrientation, duration_seconds: int) -> Video:
    return Video(
        id=video_id,
        url=f"/api/videos/{video_id}/file",
        orientation=orientation,
        aspect_ratio=orientation.aspect_ratio,
        width=orientation.width,
        height=orientation.height,
        duration_seconds=duration_seconds,
    )


def save_video_file(source: Path, orientation: VideoOrientation, duration_seconds: int) -> Video:
    """手元で作った動画（mp4）を保存し、その動画の情報を返す。source は保存先へ移す。

    縦型レイアウトのように、AIを通さずにこちらで組み立てた動画に使う。
    """
    video_id = uuid.uuid4().hex
    path = _video_path(video_id)
    path.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(source, path)
    return _to_video(video_id, orientation, duration_seconds)


def find_video_file(video_id: str) -> Path | None:
    """保存してある動画ファイルの場所を返す。無ければ None。"""
    if not re.fullmatch(VIDEO_ID_PATTERN, video_id):
        return None
    path = _video_path(video_id)
    return path if path.is_file() else None


def _video_path(video_id: str) -> Path:
    return get_settings().video_dir / f"{video_id}.mp4"
