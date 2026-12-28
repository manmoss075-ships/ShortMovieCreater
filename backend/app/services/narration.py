"""ナレーションの台本をAIに書かせ、その台本から音声を作る。

台本は narration_writer エージェントが書く（すぐ返す）。音声は行ごとに音声合成モデル（llm.synthesize_speech）で作り、
それぞれの時刻に置いて1本の mp3 にし、音声の素材として backend/data/assets/ に保存する。
行の数だけモデルを呼ぶので時間がかかる。ジョブにして裏のスレッドで進める。

できた音声の素材は、AI動画の「ナレーションの音声」（できた動画に重ねる）や、Movie・Shorts の重ねる音声に使う。
"""

import logging
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path

from app import media
from app.agents.narration_writer import duration_of, narration_writer
from app.api_keys import ApiKeyUnavailableError
from app.llm import SpeechGenerationError, synthesize_speech
from app.progress import log_progress
from app.schemas.asset import Asset, RequestedSpeech, SpeechLine
from app.schemas.narration import NarrationJob, NarrationRequest, NarrationScript, NarrationScriptRequest, NarrationVoice
from app.services.app_settings import get_app_settings
from app.services.asset import AssetError, save_audio_file
from app.services.job_runner import Job, JobRunner

logger = logging.getLogger(__name__)

# 前の行の音声が次の行の時刻まで続くとき、次の行を前の行の終わりからこれだけ空けて置く（秒）
_MIN_GAP_SECONDS = 0.15
# 音声合成モデルが返す PCM の1サンプルのバイト数（符号付き16ビット・モノラル）
_BYTES_PER_SAMPLE = 2


class NarrationError(Exception):
    """ナレーションの音声を作れなかった。文面は利用者にそのまま見せる。"""


def create_narration_script(request: NarrationScriptRequest) -> NarrationScript:
    """テーマ（か、もとにする台本）から、ナレーションの台本を作る。

    プロバイダーと言語の指定が無ければ、画面の「設定」で選んだもの（台本の作成と同じ）を使う。
    """
    app_settings = get_app_settings()
    if request.provider is None:
        request = request.model_copy(update={"provider": app_settings.script_provider})
    if request.language is None:
        request = request.model_copy(update={"language": app_settings.script_language})
    logger.info(
        "ナレーションの台本の作成を開始: テーマ=%r 長さ=%d秒 もとにする台本=%s プロバイダー=%s 言語=%s 追加の指示=%s",
        request.theme,
        duration_of(request),
        repr(request.scenario.title) if request.scenario else "なし",
        request.provider,
        request.language,
        "あり" if request.instructions.strip() else "なし",
    )
    started = time.perf_counter()
    try:
        result = narration_writer.invoke({"request": request})
    except ApiKeyUnavailableError as exc:
        # 設定の不足で、原因は文面で分かる。スタックトレースは出さない
        logger.warning("ナレーションの台本の作成を中止: %s", exc)
        raise
    except Exception:
        logger.exception("ナレーションの台本の作成に失敗（%.1f秒）", time.perf_counter() - started)
        raise
    script = result["script"]
    logger.info(
        "ナレーションの台本の作成が完了（%.1f秒）: タイトル=%r 行数=%d",
        time.perf_counter() - started,
        script.title,
        len(script.lines),
    )
    return script


@dataclass(kw_only=True)
class _NarrationJob(Job[Asset]):
    voice: NarrationVoice
    line_count: int
    # 画面が付けた依頼の番号
    request_id: str | None = None


runner: JobRunner[_NarrationJob] = JobRunner(
    "ナレーション",
    # 原因が利用者に伝わる文面になっているエラー。これ以外は文面をそのまま見せない
    explained_errors=(ApiKeyUnavailableError, SpeechGenerationError, NarrationError, AssetError),
    failure_message="ナレーションの音声を作れませんでした。もう一度試しても直らなければ、「設定」の「困ったとき」を見てください。",
)


def start_narration_job(request: NarrationRequest) -> NarrationJob:
    """ナレーションの音声の作成を裏で始め、ジョブをすぐに返す。"""
    if request.request_id is not None and (sent := _find(request.request_id)) is not None:
        # 同じ依頼が2回届いても、料金のかかる作成は1回だけにする
        return _to_schema(sent)
    script = request.script
    job = _NarrationJob(
        title=script.title.strip() or "ナレーション",
        voice=request.voice,
        line_count=len(script.lines),
        request_id=request.request_id,
        work=lambda: _render(job, script, request.voice),
    )
    return runner.start(job, _to_schema, タイトル=job.title, 声=request.voice.value, 行数=job.line_count)


def _find(request_id: str) -> _NarrationJob | None:
    return runner.find(lambda job: job.request_id == request_id)


def find_requested_job(request_id: str) -> NarrationJob | None:
    """画面が付けた番号（request_id）の依頼のジョブを返す。無ければ None。"""
    job = _find(request_id)
    return None if job is None else runner.get(job.id, _to_schema)


def list_narration_jobs() -> list[NarrationJob]:
    """ジョブを新しい順に返す。"""
    return runner.list_all(_to_schema)


def _render(job: _NarrationJob, script: NarrationScript, voice: NarrationVoice) -> Asset:
    """行ごとに音声を作って時刻どおりに並べ、音声の素材として保存する。"""
    lines = sorted(script.lines, key=lambda line: line.start_seconds)
    with tempfile.TemporaryDirectory() as work_dir:
        spoken: list[media.SpokenLine] = []
        ranges: list[SpeechLine] = []
        # 前の行の音声が終わる時刻。次の行がそれより前に始まるなら、後ろへずらす
        free_at = 0.0
        for index, line in enumerate(lines, start=1):
            job.raise_if_cancelled()
            with log_progress(logger, f"ナレーションの音声を作成中: ジョブID={job.id} 行={index}/{len(lines)}"):
                speech = synthesize_speech(
                    line.text,
                    voice=voice.gemini_name,
                    style=f"{script.voice_style.strip()} {line.delivery.strip()}".strip(),
                )
            path = Path(work_dir) / f"line{index}.pcm"
            path.write_bytes(speech.pcm)
            seconds = len(speech.pcm) / (_BYTES_PER_SAMPLE * speech.rate)
            at = max(line.start_seconds, free_at + _MIN_GAP_SECONDS) if spoken else line.start_seconds
            if at > line.start_seconds + 0.01:
                logger.info("行%dは前の行と重なるので、%.2f秒目から%.2f秒目にずらします", index, line.start_seconds, at)
            spoken.append(media.SpokenLine(path=path, rate=speech.rate, at=at))
            free_at = at + seconds
            ranges.append(SpeechLine(start_seconds=round(at, 3), end_seconds=round(free_at, 3)))

        job.raise_if_cancelled()
        output = Path(work_dir) / "narration.mp3"
        try:
            media.arrange_speech(spoken, output, cancel=job.cancelled)
        except media.MediaError as exc:
            # 取り消したときも MediaError になるが、その場合は土台が記録を残さずに終える
            logger.warning("ナレーションの音声を並べるのに失敗: ジョブID=%s 理由=%s", job.id, exc)
            raise NarrationError("ナレーションの音声を1本にまとめられませんでした") from exc
        job.raise_if_cancelled()
        speech = None if job.request_id is None else RequestedSpeech(request_id=job.request_id, lines=ranges)
        asset = save_audio_file(output, title=job.title, speech=speech)
    logger.info("ナレーションの音声を保存: ジョブID=%s 素材ID=%s 長さ=%.1f秒", job.id, asset.id, free_at)
    return asset


def _to_schema(job: _NarrationJob) -> NarrationJob:
    return NarrationJob(
        id=job.id,
        status=job.status,
        title=job.title,
        voice=job.voice,
        line_count=job.line_count,
        created_at=job.created_at,
        elapsed_seconds=job.elapsed_seconds,
        asset=job.result,
        error=job.error,
    )
