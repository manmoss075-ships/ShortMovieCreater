from fastapi import APIRouter, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.schemas.asset import Asset
from app.services.asset import find_asset_file, get_asset, list_assets, save_asset

router = APIRouter(prefix="/api/assets", tags=["assets"])


@router.get("")
def get_assets() -> list[Asset]:
    return list_assets()


@router.post("", status_code=201)
def post_asset(file: UploadFile) -> Asset:
    return save_asset(file.filename, file.content_type, file.file.read())


@router.get("/{asset_id}")
def get_asset_info(asset_id: str) -> Asset:
    asset = get_asset(asset_id)
    if asset is None:
        raise HTTPException(status_code=404, detail="素材が見つかりません")
    return asset


@router.get("/{asset_id}/file")
def get_asset_file(asset_id: str) -> FileResponse:
    path = find_asset_file(asset_id)
    asset = get_asset(asset_id)
    if path is None or asset is None:
        raise HTTPException(status_code=404, detail="素材が見つかりません")
    return FileResponse(path, media_type=asset.mime_type)
