from fastapi import APIRouter, HTTPException, Response

from app.schemas.saved_script import SavedScript, SavedScriptInput
from app.services.saved_script import (
    create_saved_script,
    delete_saved_script,
    get_saved_script,
    list_saved_scripts,
    restore_saved_script,
    update_saved_script,
)

router = APIRouter(prefix="/api/saved-scripts", tags=["saved-scripts"])


@router.get("")
def get_saved_scripts() -> list[SavedScript]:
    return list_saved_scripts()


@router.post("", status_code=201)
def post_saved_script(content: SavedScriptInput) -> SavedScript:
    return create_saved_script(content)


@router.get("/{script_id}")
def read_saved_script(script_id: str) -> SavedScript:
    saved = get_saved_script(script_id)
    if saved is None:
        raise HTTPException(status_code=404, detail="台本が見つかりません")
    return saved


@router.put("/{script_id}")
def put_saved_script(script_id: str, content: SavedScriptInput) -> SavedScript:
    saved = update_saved_script(script_id, content)
    if saved is None:
        raise HTTPException(status_code=404, detail="台本が見つかりません")
    return saved


@router.delete("/{script_id}", status_code=204)
def remove_saved_script(script_id: str) -> Response:
    if not delete_saved_script(script_id):
        raise HTTPException(status_code=404, detail="台本が見つかりません")
    return Response(status_code=204)


@router.post("/{script_id}/restore")
def post_saved_script_restore(script_id: str) -> SavedScript:
    restored = restore_saved_script(script_id)
    if restored is None:
        raise HTTPException(status_code=404, detail="台本がごみ箱に見つからないので、元に戻せません")
    return restored
