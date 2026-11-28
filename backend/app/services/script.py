import logging
import time

from app.agents.script_writer import script_writer
from app.api_keys import ApiKeyUnavailableError
from app.schemas.script import Script, ScriptRequest
from app.services.app_settings import get_app_settings
from app.services.asset import references_for_script

logger = logging.getLogger(__name__)


def create_script(request: ScriptRequest) -> Script:
    """テーマから台本を作る。今の台本が付いていれば、それを書き直す。

    プロバイダーと言語の指定が無ければ、画面の「設定」で選んだもの（プロバイダーは無ければ環境変数の既定）を使う。
    """
    app_settings = get_app_settings()
    if request.provider is None:
        request = request.model_copy(update={"provider": app_settings.script_provider})
    if request.language is None:
        request = request.model_copy(update={"language": app_settings.script_language})
    logger.info(
        "台本の作成を開始: 種類=%s テーマ=%r 長さ=%d秒 プロバイダー=%s 言語=%s 追加の指示=%s 参考素材=%d点",
        _kind(request),
        request.theme,
        request.duration_seconds,
        request.provider,
        request.language,
        "あり" if request.instructions.strip() else "なし",
        len(request.asset_ids),
    )
    started = time.perf_counter()
    references = references_for_script(request.asset_ids)

    try:
        result = script_writer.invoke({"request": request, "references": references})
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


def _kind(request: ScriptRequest) -> str:
    if request.current_script is None:
        return "新規"
    return "指示で修正" if request.revision_instructions.strip() else "別の案"
