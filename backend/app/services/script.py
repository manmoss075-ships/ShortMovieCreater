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
        "台本の作成を開始: 種類=%s テーマ=%r 長さ=%d秒 向き=%s プロバイダー=%s 言語=%s 追加の指示=%s 参考素材=%d点",
        _kind(request),
        request.theme,
        request.duration_seconds,
        request.orientation.value,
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
    if request.scene_index is not None:
        script = _replace_scene(request.current_script, script, request.scene_index)
    logger.info(
        "台本の作成が完了（%.1f秒）: タイトル=%r 場面数=%d 合計=%g秒",
        time.perf_counter() - started,
        script.title,
        len(script.scenes),
        sum(scene.seconds for scene in script.scenes),
    )
    return script


def _replace_scene(current: Script, written: Script, index: int) -> Script:
    """場面だけの作り直しで、AIが書いた台本から、その場面だけを今の台本に入れる。

    AIがほかの場面や全体の設定まで書き換えても、利用者が手で直した内容を残すため、ここで確実にそろえる。
    場面の長さも今のまま（合計の長さを変えない）。AIが場面の数を変えて返したときは、同じ位置の場面を使い、
    無ければ今の場面のままにする。
    """
    if index >= len(written.scenes):
        logger.warning("場面%dの作り直し: AIが場面%dを返さなかったので、今の場面のままにします", index + 1, index + 1)
        return current
    scenes = list(current.scenes)
    scenes[index] = written.scenes[index].model_copy(update={"seconds": current.scenes[index].seconds})
    return current.model_copy(update={"scenes": scenes})


def _kind(request: ScriptRequest) -> str:
    if request.current_script is None:
        return "新規"
    if request.scene_index is not None:
        return f"場面{request.scene_index + 1}の作り直し"
    return "指示で修正" if request.revision_instructions.strip() else "別の案"
