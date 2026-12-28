"""YouTube の動画の一部を、参考の素材として取り込む。

ダウンロードと変換は数十秒〜数分かかるので、ジョブにして裏のスレッドで進める。
流れ: 動画の情報を確かめる → 範囲だけダウンロード → mp4（H.264）に変換 → 素材として保存。
"""

import logging
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app import media, youtube
from app.progress import log_progress
from app.schemas.asset import Asset
from app.schemas.youtube import YoutubeImportJob, YoutubeImportRequest, YoutubeInfo
from app.services.asset import AssetError, save_video_file
from app.services.job_runner import Job, JobRunner
from app.youtube import YoutubeError

logger = logging.getLogger(__name__)


@dataclass(kw_only=True)
class _ImportJob(Job[Asset]):
    url: str
    channel: str = ""
    start_seconds: float
    end_seconds: float


# 開始位置より前に余分に取る長さ（秒）。YouTube の区切りのコマ（キーフレーム）の間隔は、多くは数秒
_PREROLL_SECONDS = 15
# 映像の始まりがこれより遅れていたら、最初が止まって見えるとみなす（30fps の数コマ分）
_MAX_VIDEO_DELAY_SECONDS = 0.2

runner: JobRunner[_ImportJob] = JobRunner(
    "YouTube取り込み",
    explained_errors=(YoutubeError, AssetError),
    failure_message="YouTubeから取り込めませんでした。docker compose logs backend で原因を確認してください。",
)


def get_youtube_info(url: str) -> YoutubeInfo:
    """取り込む前に、動画のタイトルや長さを返す。取り込めない動画なら YoutubeError。"""
    video_id = youtube.parse_video_id(url)
    try:
        info = youtube.fetch_info(video_id)
    except YoutubeError:
        raise
    except Exception as exc:
        # 見分けられなかった失敗。原因はログで追えるようにして、利用者には一般的な文面を返す
        logger.exception("YouTubeの動画の情報を取得できませんでした: 動画ID=%s", video_id)
        raise YoutubeError(
            "動画の情報を取得できませんでした。docker compose logs backend で原因を確認してください"
        ) from exc
    return YoutubeInfo(
        video_id=info.video_id,
        url=youtube.watch_url(info.video_id),
        title=info.title,
        channel=info.channel,
        duration_seconds=info.duration_seconds,
        thumbnail_url=info.thumbnail_url,
    )


def start_youtube_import(request: YoutubeImportRequest) -> YoutubeImportJob:
    """取り込みを裏で始め、ジョブをすぐに返す。URL の形が違えば、ジョブにせず YoutubeError。"""
    video_id = youtube.parse_video_id(request.url)
    url = youtube.watch_url(video_id)
    job = _ImportJob(
        title=url,
        url=url,
        start_seconds=request.start_seconds,
        end_seconds=request.end_seconds,
        work=lambda: _import(job, video_id),
    )
    return runner.start(job, _to_schema, URL=url, 範囲=_format_range(request.start_seconds, request.end_seconds))


def get_youtube_import_job(job_id: str) -> YoutubeImportJob | None:
    """ジョブを返す。無ければ None。"""
    return runner.get(job_id, _to_schema)


def list_youtube_import_jobs() -> list[YoutubeImportJob]:
    """ジョブを新しい順に返す。"""
    return runner.list_all(_to_schema)


def _import(job: _ImportJob, video_id: str) -> Asset:
    info = youtube.fetch_info(video_id)
    job.raise_if_cancelled()
    # タイトルが分かったら、タスクの一覧の名前を URL から差し替える
    job.title = info.title
    job.channel = info.channel
    if job.end_seconds > info.duration_seconds:
        raise YoutubeError(
            f"指定した範囲（{_format_range(job.start_seconds, job.end_seconds)}）が、"
            f"動画の長さ（{_format_time(info.duration_seconds)}）を超えています"
        )

    # ダウンロードしたファイルと変換前のファイルは要らないので、一時フォルダーに置く
    with tempfile.TemporaryDirectory() as work_dir:
        converted = _download_and_convert(job, video_id, Path(work_dir), force_keyframes=False)
        if converted is None:
            # 前に余裕を持って取っても、映像が音声より遅れて始まった（区切りのコマの間隔が長い動画）。
            # 切れ目で映像を作り直す、遅いが確実な取り方で取り直す
            logger.warning("映像が遅れて始まるので、切れ目で作り直して取り直します: ジョブID=%s", job.id)
            converted = _download_and_convert(job, video_id, Path(work_dir) / "retry", force_keyframes=True)
        if converted is None:
            raise YoutubeError("映像の始まりを正しく取り出せませんでした。開始の位置を少しずらして試してください")
        # 取り消されていたら、素材として保存しない
        job.raise_if_cancelled()
        return save_video_file(converted, title=info.title, artist=info.channel)


def _download_and_convert(job: _ImportJob, video_id: str, work_dir: Path, *, force_keyframes: bool) -> Path | None:
    """範囲をダウンロードして mp4 にする。映像が音声より遅れて始まってしまったら None。"""
    work_dir.mkdir(parents=True, exist_ok=True)
    with log_progress(logger, f"YouTubeからダウンロード中: ジョブID={job.id}"):
        source, offset = youtube.download_section(
            video_id,
            job.start_seconds,
            job.end_seconds,
            work_dir,
            # 作り直すときは正確に切れるので、前に余裕を取らなくてよい
            preroll_seconds=0 if force_keyframes else _PREROLL_SECONDS,
            force_keyframes=force_keyframes,
            cancel=job.cancelled,
        )
    job.raise_if_cancelled()
    logger.info("ダウンロードが完了: ジョブID=%s 大きさ=%.1fMB", job.id, source.stat().st_size / 1e6)

    converted = work_dir / "converted.mp4"
    try:
        with log_progress(logger, f"mp4（H.264）に変換中: ジョブID={job.id}"):
            media.to_h264_mp4(
                source, converted, start=offset, duration=job.end_seconds - job.start_seconds, cancel=job.cancelled
            )
        starts = media.stream_starts(converted)
    except media.MediaError as exc:
        logger.warning("変換に失敗: ジョブID=%s 理由=%s", job.id, exc)
        raise YoutubeError("動画を mp4 に変換できませんでした。もう一度試してください") from exc
    video_start = starts.get("video", 0.0)
    if video_start > _MAX_VIDEO_DELAY_SECONDS:
        logger.warning("映像が %.2f 秒遅れて始まっています: ジョブID=%s", video_start, job.id)
        return None
    return converted


def _format_time(seconds: float) -> str:
    """秒数を「1:05」の形にする。"""
    whole = int(seconds)
    return f"{whole // 60}:{whole % 60:02d}"


def _format_range(start_seconds: float, end_seconds: float) -> str:
    return f"{_format_time(start_seconds)}〜{_format_time(end_seconds)}"


def _to_schema(job: _ImportJob) -> YoutubeImportJob:
    return YoutubeImportJob(
        id=job.id,
        status=job.status,
        title=job.title,
        channel=job.channel,
        url=job.url,
        start_seconds=job.start_seconds,
        end_seconds=job.end_seconds,
        created_at=job.created_at,
        elapsed_seconds=job.elapsed_seconds,
        asset=job.result,
        error=job.error,
    )
