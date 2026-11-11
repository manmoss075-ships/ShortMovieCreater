import logging
import time

from app.agents.script_writer import script_writer
from app.api_keys import ApiKeyUnavailableError
from app.schemas.script import Script, ScriptRequest

logger = logging.getLogger(__name__)


def create_script(request: ScriptRequest) -> Script:
    """テーマから台本を作る。"""
    logger.info(
        "台本の作成を開始: テーマ=%r 長さ=%d秒 プロバイダー=%s 追加の指示=%s",
        request.theme,
        request.duration_seconds,
        request.provider or "既定",
        "あり" if request.instructions.strip() else "なし",
    )
    started = time.perf_counter()

    try:
        result = script_writer.invoke({"request": request})
    except ApiKeyUnavailableError as exc:
        # 設定の不足で、原因は文面で分かる。スタックトレースは出さない
        logger.warning("台本の作成を中止: %s", exc)
        raise
    except Exception:
        logger.exception("台本の作成に失敗（%.1f秒）", time.perf_counter() - started)
        raise

    script = result["script"]
    logger.info(
        "台本の作成が完了（%.1f秒）: タイトル=%r 場面数=%d 合計=%g秒",
        time.perf_counter() - started,
        script.title,
        len(script.scenes),
        sum(scene.seconds for scene in script.scenes),
    )
    return script
