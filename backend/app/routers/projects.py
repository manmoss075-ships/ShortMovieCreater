from fastapi import APIRouter, HTTPException, Response

from app.schemas.project import Project, ProjectInput, ProjectSummary, ProjectUpdate
from app.services.project import (
    copy_project,
    create_project,
    delete_project,
    get_project,
    list_projects,
    restore_project,
    update_project,
)

router = APIRouter(prefix="/api/projects", tags=["projects"])


@router.get("")
def get_projects() -> list[ProjectSummary]:
    return list_projects()


@router.post("", status_code=201)
def post_project(content: ProjectInput) -> Project:
    return create_project(content)


@router.get("/{project_id}")
def read_project(project_id: str) -> Project:
    project = get_project(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="作品が見つかりません")
    return project


@router.put("/{project_id}")
def put_project(project_id: str, content: ProjectUpdate) -> Project:
    project = update_project(project_id, content)
    if project is None:
        raise HTTPException(status_code=404, detail="作品が見つかりません")
    return project


@router.post("/{project_id}/copy", status_code=201)
def post_project_copy(project_id: str) -> Project:
    project = copy_project(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="作品が見つかりません")
    return project


@router.delete("/{project_id}", status_code=204)
def remove_project(project_id: str) -> Response:
    if not delete_project(project_id):
        raise HTTPException(status_code=404, detail="作品が見つかりません")
    return Response(status_code=204)


@router.post("/{project_id}/restore")
def post_project_restore(project_id: str) -> ProjectSummary:
    restored = restore_project(project_id)
    if restored is None:
        raise HTTPException(status_code=404, detail="作品がごみ箱に見つからないので、元に戻せません")
    return restored
