"""作ってある動画（AIで作った動画、修正した動画、縦型にした動画、つなげた動画）を、1本につなげる。AIは使わない。

つなげるのは動画の長さによって数十秒〜数分かかるので、ジョブにして裏のスレッドで進める。
もとの動画は消さずに残し、つなげた動画は新しい動画として backend/data/videos/ に置く。
"""

import logging
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app import media
from app.progress import log_progress
from app.schemas.concat import ConcatJob, ConcatRequest, ConcatTransition
from app.schemas.video import Video, VideoOrientation
from app.services.job_runner import Job, JobRunner
from app.services.video import find_video_file, save_video_file

logger = logging.getLogger(__name__)


def _media_transition(transition: ConcatTransition, width: int) -> media.Transition | None:
    """つなぎ目の効果を、ffmpeg での作り方にする。width は動画の幅（ブレや色ずれの大きさをこれに合わせる）。"""
    match transition:
        case ConcatTransition.NONE:
            return None
        case ConcatTransition.FADE:
            return media.Transition("fade", 0.5)
        case ConcatTransition.FADE_BLACK:
            return media.Transition("fadeblack", 0.6)
        case ConcatTransition.FADE_WHITE:
            return media.Transition("fadewhite", 0.6)
        case ConcatTransition.SLIDE_LEFT:
            return media.Transition("slideleft", 0.4)
        case ConcatTransition.SLIDE_RIGHT:
            return media.Transition("slideright", 0.4)
        case ConcatTransition.SLIDE_UP:
            return media.Transition("slideup", 0.4)
        case ConcatTransition.SLIDE_DOWN:
            return media.Transition("slidedown", 0.4)
        case ConcatTransition.WHIP_PAN:
            # 素早く横へ流しながら、横方向だけに強くぼかす
            return media.Transition("slideleft", 0.3, (f"avgblur=sizeX={width // 20}:sizeY=1",))
        case ConcatTransition.GLITCH:
            # 短く切り替えながら、赤と青を左右にずらし、ノイズを乗せる
            shift = width // 30
            return media.Transition(
                "fade", 0.3, (f"rgbashift=rh={shift}:bh=-{shift}:gv={shift // 2}", "noise=alls=40:allf=t")
            )


class ConcatError(Exception):
    """つなげられない（動画が見つからない、読めない、つなげるのに失敗した）。文面は利用者に見せてよい。"""


@dataclass(kw_only=True)
class _ConcatJob(Job[Video]):
    source_video_ids: list[str]
    transition: ConcatTransition


runner: JobRunner[_ConcatJob] = JobRunner(
    "動画のつなぎ合わせ",
    explained_errors=(ConcatError,),
    failure_message="動画をつなげられませんでした。docker compose logs backend で原因を確認してください。",
)


def start_concat_job(request: ConcatRequest) -> ConcatJob:
    """つなげる処理を裏で始め、ジョブをすぐに返す。

    始める前に分かる問題（動画が見つからない、読めない）は、ジョブにせずその場で ConcatError にする。
    """
    sources = []
    for number, video_id in enumerate(request.video_ids, start=1):
        path = find_video_file(video_id)
        if path is None:
            raise ConcatError(f"{number}本目の動画が見つかりません（backend/data/videos/ から消えています）")
        sources.append(path)
    try:
        width, height = media.video_size(sources[0])
    except media.MediaError as exc:
        raise ConcatError("1本目の動画を読み込めませんでした") from exc
    # 大きさは1本目の向きに合わせる（縦なら 1080×1920、横なら 1920×1080）。ほかの動画は縦横比を保って収め、余りは黒
    orientation = VideoOrientation.VERTICAL if height > width else VideoOrientation.HORIZONTAL

    title = request.title.strip() or f"つなげた動画（{len(sources)}本）"
    job = _ConcatJob(
        title=title,
        source_video_ids=list(request.video_ids),
        transition=request.transition,
        work=lambda: _concat(job, sources, orientation),
    )
    return runner.start(
        job, _to_schema, タイトル=title, 本数=len(sources), 向き=orientation.value, つなぎ目=request.transition.value
    )


def get_concat_job(job_id: str) -> ConcatJob | None:
    """ジョブを返す。無ければ None。"""
    return runner.get(job_id, _to_schema)


def list_concat_jobs() -> list[ConcatJob]:
    """ジョブを新しい順に返す。"""
    return runner.list_all(_to_schema)


def _concat(job: _ConcatJob, sources: list[Path], orientation: VideoOrientation) -> Video:
    with tempfile.TemporaryDirectory() as work_dir:
        output = Path(work_dir) / "concat.mp4"
        try:
            with log_progress(logger, f"動画をつなげ中: ジョブID={job.id} 本数={len(sources)}"):
                media.concat_videos(
                    sources,
                    output,
                    canvas=(orientation.width, orientation.height),
                    transition=_media_transition(job.transition, orientation.width),
                    cancel=job.cancelled,
                )
            seconds = media.video_seconds(output)
        except media.MediaError as exc:
            # 取り消したときも MediaError になるが、その場合は土台が記録を残さずに終える
            logger.warning("つなげるのに失敗: ジョブID=%s 理由=%s", job.id, exc)
            raise ConcatError("動画をつなげられませんでした。もとの動画が壊れていないか確認してください") from exc
        # 取り消されていたら、動画として保存しない
        job.raise_if_cancelled()
        video = save_video_file(output, orientation, max(round(seconds), 1))
    logger.info("つなげた動画を保存: ジョブID=%s 動画ID=%s 長さ=%.1f秒", job.id, video.id, seconds)
    return video


def _to_schema(job: _ConcatJob) -> ConcatJob:
    return ConcatJob(
        id=job.id,
        status=job.status,
        title=job.title,
        source_video_ids=job.source_video_ids,
        transition=job.transition,
        created_at=job.created_at,
        elapsed_seconds=job.elapsed_seconds,
        video=job.result,
        error=job.error,
    )
