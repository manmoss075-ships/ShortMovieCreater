import logging
import re
import shutil
import tempfile
import threading
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path

from pydantic import BaseModel

from app import media
from app.agents.video_editor import video_editor
from app.agents.video_maker import video_maker
from app.config import get_settings
from app.llm import VideoGenerationError
from app.progress import log_progress
from app.schemas.audio import OverlayAudio
from app.schemas.video import (
    VIDEO_ID_PATTERN,
    Video,
    VideoEditRequest,
    VideoKind,
    VideoOrientation,
    VideoRequest,
)
from app.services.asset import AssetError, overlay_audio, references_for_video
from app.services.trash import AlreadyExistsError, move_to_trash, restore_from_trash

logger = logging.getLogger(__name__)

# 動画の情報のファイルを読んで書き換える間と、動画を移す間は、ほかの依頼に割り込ませない
_info_lock = threading.Lock()


class _VideoInfo(BaseModel):
    """動画の横に <動画ID>.json として残す情報。"""

    title: str
    kind: VideoKind
    orientation: VideoOrientation
    duration_seconds: int
    # どの作品の、いつの中身を書き出したか。作品から作った動画でないものと、作品が無かったころの動画には無い
    project_id: str | None = None
    project_edited_at: datetime | None = None
    # AIへの依頼に画面が付けた番号。付いていない依頼と、ほかの種類の動画には無い
    request_id: str | None = None


def create_video(request: VideoRequest) -> Video:
    """台本から動画を作り、ファイルに保存する。"""
    logger.info(
        "動画の作成を開始: タイトル=%r 向き=%s 声=%s 字幕=%s 長さ=%d秒 場面数=%d 追加の指示=%s 参考素材=%d点 ナレーションの音声=%s",
        request.script.title,
        request.orientation.value,
        request.narrator_voice.value,
        "あり" if request.subtitles else "なし",
        request.duration_seconds,
        len(request.script.scenes),
        "あり" if request.instructions.strip() else "なし",
        len(request.asset_ids),
        request.narration_asset_id or "なし",
    )
    started = time.perf_counter()

    # 失敗のログはジョブの土台（services/job_runner.py）がまとめて出す
    # 素材をモデルに渡せる形にしたファイルは、作り終わったら要らないので一時フォルダーに置く
    with tempfile.TemporaryDirectory() as work_dir:
        references = references_for_video(request.asset_ids, Path(work_dir))
        result = video_maker.invoke({"request": request, "references": references})
        content = result["video"]
        if request.narration_asset_id is not None:
            content = _add_narration(content, request.narration_asset_id, Path(work_dir))

    video = _save(
        content,
        request.orientation,
        request.duration_seconds,
        title=request.script.title,
        kind=VideoKind.AI,
        request_id=request.request_id,
    )
    logger.info("動画の作成が完了（%.1f秒）: 動画ID=%s", time.perf_counter() - started, video.id)
    return video


def _add_narration(content: bytes, asset_id: str, work_dir: Path) -> bytes:
    """AIが作った動画に、ナレーションの音声を重ねた動画の中身を返す。もとの動画の音（BGM・環境音）も残す。"""
    narration = overlay_audio(OverlayAudio(asset_id=asset_id))
    source = work_dir / "generated.mp4"
    output = work_dir / "narrated.mp4"
    source.write_bytes(content)
    try:
        with log_progress(logger, f"ナレーションの音声を重ねています: 素材ID={asset_id}"):
            media.add_audio(source, output, narration)
    except media.MediaError as exc:
        logger.warning("ナレーションの音声を重ねるのに失敗: 素材ID=%s 理由=%s", asset_id, exc)
        raise AssetError("できた動画に、ナレーションの音声を重ねられませんでした") from exc
    logger.info("ナレーションの音声を重ねました: 素材ID=%s", asset_id)
    return output.read_bytes()


def edit_video(source: Video, request: VideoEditRequest) -> Video:
    """作ってある動画を指示のとおりに直し、新しい動画として保存する。もとの動画は残す。"""
    logger.info("動画の修正を開始: もとの動画ID=%s 向き=%s", source.id, source.orientation.value)
    started = time.perf_counter()

    path = find_video_file(source.id)
    if path is None:
        raise VideoGenerationError("もとの動画が見つかりません。削除されたか、移動されています。")

    result = video_editor.invoke(
        {"source": path, "orientation": source.orientation, "instructions": request.instructions}
    )

    # 長さはもとの動画のものを引き継ぐ（修正では長さを変えない）
    video = _save(
        result["video"], source.orientation, source.duration_seconds, title=source.title, kind=VideoKind.AI_EDIT
    )
    logger.info("動画の修正が完了（%.1f秒）: 動画ID=%s", time.perf_counter() - started, video.id)
    return video


def _save(
    content: bytes,
    orientation: VideoOrientation,
    duration_seconds: int,
    *,
    title: str,
    kind: VideoKind,
    request_id: str | None = None,
) -> Video:
    """動画の中身をファイルに保存し、その動画の情報を返す。"""
    with tempfile.TemporaryDirectory() as work_dir:
        source = Path(work_dir) / "video.mp4"
        source.write_bytes(content)
        return save_video_file(
            source, orientation, duration_seconds, title=title, kind=kind, request_id=request_id
        )


def save_video_file(
    source: Path,
    orientation: VideoOrientation,
    duration_seconds: int,
    *,
    title: str,
    kind: VideoKind,
    project_id: str | None = None,
    project_edited_at: datetime | None = None,
    request_id: str | None = None,
) -> Video:
    """手元で作った動画（mp4）を保存し、その動画の情報を返す。source は保存先へ移す。

    title・kind・向き・長さは、動画の横に <動画ID>.json として残し、一覧で見せる。
    作品から作った動画なら、作品のIDと、書き出しの依頼を受けた時点の作品の edited_at も残す。
    """
    path = _video_path(uuid.uuid4().hex)
    path.parent.mkdir(parents=True, exist_ok=True)
    info = _VideoInfo(
        title=title,
        kind=kind,
        orientation=orientation,
        duration_seconds=duration_seconds,
        project_id=project_id,
        project_edited_at=project_edited_at,
        request_id=request_id,
    )
    # 書きかけの動画や、情報の無い動画が一覧に出ないよう、すべてそろってから .mp4 の名前にする
    partial = path.with_suffix(".part")
    try:
        shutil.move(source, partial)
        _write_info(path, info)
        partial.replace(path)
    except OSError:
        partial.unlink(missing_ok=True)
        _info_file(path).unlink(missing_ok=True)
        raise
    return _to_video(path, info)


def list_videos() -> list[Video]:
    """保存してある動画を、新しい順に返す。読めない動画は飛ばす。"""
    folder = get_settings().video_dir
    if not folder.is_dir():
        return []
    videos = [_load(path) for path in folder.glob("*.mp4") if re.fullmatch(VIDEO_ID_PATTERN, path.stem)]
    return sorted((video for video in videos if video is not None), key=lambda video: video.created_at, reverse=True)


def list_project_videos() -> list[Video]:
    """作品から作った動画だけを、新しい順に返す。

    作品を保存するたびに呼ばれるので、残してある情報だけを見て、情報の無い前の動画のファイルは読みに行かない。
    """
    folder = get_settings().video_dir
    if not folder.is_dir():
        return []
    videos = []
    for path in folder.glob("*.mp4"):
        info = _read_info(path)
        if info is None or info.project_id is None:
            continue
        try:
            videos.append(_to_video(path, info))
        except FileNotFoundError:
            # 一覧を作っている間に削除された
            continue
    return sorted(videos, key=lambda video: video.created_at, reverse=True)


def find_requested_video(request_id: str) -> Video | None:
    """AIへの依頼（request_id）でできた動画。無ければ None。ジョブの記録が消えたあとも探せる。"""
    folder = get_settings().video_dir
    for path in folder.glob("*.mp4") if folder.is_dir() else []:
        info = _read_info(path)
        if info is not None and info.request_id == request_id:
            return _load(path)
    return None


def get_video(video_id: str) -> Video | None:
    """保存してある動画の情報を返す。無い・動画として読めないなら None。"""
    path = find_video_file(video_id)
    return _load(path) if path else None


def rename_video(video_id: str, title: str) -> Video | None:
    """動画に名前を付ける。title が空なら名前を消す。動画が無い・読めないなら None。"""
    path = find_video_file(video_id)
    if path is None:
        return None
    info = _read_info(path) or _probe_info(path)
    if info is None:
        return None
    with _info_lock:
        # 上で情報を読んでいる間に削除された動画に、情報のファイルだけを作らない
        if not path.is_file():
            return None
        info = info.model_copy(update={"title": title})
        _write_info(path, info)
        video = _to_video(path, info)
    logger.info("動画の名前を変更: 動画ID=%s", video_id)
    return video


def delete_video(video_id: str) -> bool:
    """動画を画面から見えなくする。無ければ False。

    ファイルは消さず、trash_dir の videos/ へ移す（restore_video() で戻せる）。
    """
    trash = get_settings().trash_dir / "videos"
    with _info_lock:
        path = find_video_file(video_id)
        if path is None:
            return False
        move_to_trash(path, trash)
    logger.info("動画を削除（%s へ移動）: 動画ID=%s", trash, video_id)
    return True


def restore_video(video_id: str) -> Video | None:
    """削除した動画を、名前などの情報と一緒に戻す。ごみ箱に無い・動画として読めないなら None、もう戻っていれば AlreadyExistsError。"""
    if not re.fullmatch(VIDEO_ID_PATTERN, video_id):
        return None
    trashed = get_settings().trash_dir / "videos" / f"{video_id}.mp4"
    # 読めない動画は、戻しても一覧に出ない。情報の無い動画は、ここで向きと長さを読んでおく（時間がかかるので、ロックの外で行う）
    if find_video_file(video_id) is None and (not trashed.is_file() or _load(trashed) is None):
        return None
    with _info_lock:
        if find_video_file(video_id) is not None:
            raise AlreadyExistsError("この動画は、もう一覧にあります。画面を再読み込みしてください")
        # 上で情報を読んでいる間に、ほかの依頼が戻して、また消した
        if not trashed.is_file():
            return None
        path = restore_from_trash(trashed, get_settings().video_dir)
    logger.info("削除した動画を戻しました: 動画ID=%s", video_id)
    return _load(path)


def _load(path: Path) -> Video | None:
    """保存してある動画の情報を返す。動画として読めなければ None。"""
    info = _read_info(path) or _probe_info(path)
    if info is None:
        return None
    try:
        return _to_video(path, info)
    except FileNotFoundError:
        # 一覧を作っている間に削除された
        return None


def _probe_info(path: Path) -> _VideoInfo | None:
    """情報の無い動画の向きと長さをファイルから読み、次から読み直さないよう残す。読めなければ None。"""
    try:
        width, height = media.video_size(path)
        seconds = media.video_seconds(path)
    except media.MediaError as exc:
        logger.warning("動画を読めないので、一覧に出しません: 動画ID=%s 理由=%s", path.stem, exc)
        return None
    info = _VideoInfo(
        title="",
        kind=VideoKind.UNKNOWN,
        orientation=VideoOrientation.HORIZONTAL if width > height else VideoOrientation.VERTICAL,
        duration_seconds=max(round(seconds), 1),
    )
    with _info_lock:
        # ファイルを読んでいる間に、ほかの依頼が情報を書いた（名前を付けたなど）なら、そちらを使う
        written = _read_info(path)
        if written is not None:
            return written
        if path.is_file():
            try:
                _write_info(path, info)
            except OSError as exc:
                logger.warning("動画の情報を残せませんでした: 動画ID=%s 理由=%s", path.stem, exc)
    return info


def _info_file(path: Path) -> Path:
    """動画の横に置く、動画の情報のファイル。"""
    return path.with_suffix(".json")


def _write_info(path: Path, info: _VideoInfo) -> None:
    """情報を残す。書きかけを読まれないよう、別の名前で書き終えてから置き換える。"""
    target = _info_file(path)
    partial = target.with_suffix(".json.part")
    try:
        partial.write_text(info.model_dump_json() + "\n", encoding="utf-8")
        partial.replace(target)
    except OSError:
        partial.unlink(missing_ok=True)
        raise


def _read_info(path: Path) -> _VideoInfo | None:
    """残してある情報を読む。無い・壊れているなら None。"""
    info = _info_file(path)
    if not info.is_file():
        return None
    try:
        return _VideoInfo.model_validate_json(info.read_bytes())
    except (ValueError, OSError) as exc:
        logger.warning("動画の情報（%s）を読めません: %s", info.name, exc)
        return None


def _to_video(path: Path, info: _VideoInfo) -> Video:
    orientation = info.orientation
    return Video(
        id=path.stem,
        url=f"/api/videos/{path.stem}/file",
        orientation=orientation,
        aspect_ratio=orientation.aspect_ratio,
        width=orientation.width,
        height=orientation.height,
        duration_seconds=info.duration_seconds,
        title=info.title,
        kind=info.kind,
        # 動画のファイルは書き換えないので、名前を変えても日時は変わらない
        created_at=datetime.fromtimestamp(path.stat().st_mtime, tz=UTC),
        project_id=info.project_id,
        project_edited_at=info.project_edited_at,
    )


def find_video_file(video_id: str) -> Path | None:
    """保存してある動画ファイルの場所を返す。無ければ None。"""
    if not re.fullmatch(VIDEO_ID_PATTERN, video_id):
        return None
    path = _video_path(video_id)
    return path if path.is_file() else None


def _video_path(video_id: str) -> Path:
    return get_settings().video_dir / f"{video_id}.mp4"
