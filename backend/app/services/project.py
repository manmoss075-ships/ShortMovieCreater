"""作品（いつでも続きから直せる、編集の中身）の保存。

作品は backend/data/projects/<ID>.json に1つずつ保存する。編集の中身（edit）は画面の MovieEdit で、
形と範囲は画面が読むときに確かめるので、ここでは大きさだけを見て、そのまま残す。
"""

import json
import logging
import re
import threading
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from pydantic import ValidationError

from app.config import get_settings
from app.schemas.project import (
    MAX_PROJECT_TITLE_LENGTH,
    PROJECT_ID_PATTERN,
    Project,
    ProjectInput,
    ProjectSummary,
    ProjectUpdate,
    SavedProject,
)
from app.schemas.video import Video
from app.services.trash import AlreadyExistsError, move_to_trash, restore_from_trash
from app.services.video import list_project_videos

logger = logging.getLogger(__name__)

# 編集の中身・AIの台本・待っているものの、それぞれの大きさの上限（JSON にしたときのバイト数）
MAX_EDIT_BYTES = 1024 * 1024

# 複製した作品の名前の後ろに付ける言葉
COPY_SUFFIX = " のコピー"

# 今の作品を読んで確かめてから書き終えるまで、ほかの依頼に割り込ませない
_lock = threading.Lock()


class ProjectError(Exception):
    """利用者に伝える、作品の保存の失敗。"""


class ProjectConflictError(Exception):
    """読んだあとに、ほかの画面が作品を変えている。文面は利用者にそのまま見せる。"""


def _path(project_id: str) -> Path | None:
    if not re.fullmatch(PROJECT_ID_PATTERN, project_id):
        return None
    return get_settings().project_dir / f"{project_id}.json"


def _read(path: Path) -> SavedProject | None:
    try:
        return SavedProject.model_validate(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, ValidationError) as exc:
        # 手で書き換えて壊れたファイルは一覧に出さず、直し方はログで伝える
        logger.warning("%s を読めないので、一覧に出しません: %s", path, exc)
        return None


def _write(project: SavedProject) -> None:
    """ファイルに残す。_lock を取ってから呼ぶ。"""
    path = get_settings().project_dir / f"{project.id}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    # 書きかけのファイルを読まれないよう、別名で書いてから置き換える
    temporary = path.with_suffix(".tmp")
    temporary.write_text(project.model_dump_json(indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def _load(project_id: str) -> SavedProject | None:
    path = _path(project_id)
    if path is None or not path.is_file():
        return None
    return _read(path)


def _check_size(content: ProjectInput) -> None:
    # 型の決まり（schemas）で断ると、断る返事に送られた中身が丸ごと付くので、ここで確かめる
    try:
        parts = [content.edit, content.ai_script, content.ai_waits]
        sizes = [len(json.dumps(part, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) for part in parts]
    except UnicodeEncodeError as exc:
        # 絵文字の途中で切れた文字など
        raise ProjectError("作品の中に、保存できない文字が入っています。最後に入れた文字を消してください") from exc
    if max(sizes) > MAX_EDIT_BYTES:
        raise ProjectError(
            f"作品の中身が大きすぎて保存できません（{MAX_EDIT_BYTES // 1024 // 1024}MBまで）。クリップか字幕を減らしてください"
        )


def list_projects() -> list[ProjectSummary]:
    """保存してある作品を、最後に保存した日時の新しい順に返す。"""
    folder = get_settings().project_dir
    if not folder.is_dir():
        return []
    projects = [project for path in folder.glob("*.json") if (project := _read(path)) is not None]
    projects.sort(key=lambda project: project.updated_at, reverse=True)
    videos = list_project_videos()
    return [_summary(project, videos) for project in projects]


def _summary(project: SavedProject, videos: list[Video]) -> ProjectSummary:
    """作品に、書き出しの状態を付ける。videos は、作品から作った動画の新しい順の一覧。"""
    exports = [video for video in videos if video.project_id == project.id]
    return ProjectSummary(
        **project.model_dump(exclude={"edit", "ai_script", "ai_waits"}),
        exports=[video.id for video in exports],
        changed=bool(exports) and exports[0].project_edited_at != project.edited_at,
    )


def _detail(project: SavedProject) -> Project:
    return Project(
        **_summary(project, list_project_videos()).model_dump(),
        edit=project.edit,
        ai_script=project.ai_script,
        ai_waits=project.ai_waits,
    )


def get_project(project_id: str) -> Project | None:
    project = _load(project_id)
    return None if project is None else _detail(project)


def project_edited_at(project_id: str) -> datetime | None:
    """編集の中身が最後に変わった日時。作品が無ければ None。"""
    project = _load(project_id)
    return None if project is None else project.edited_at


def create_project(content: ProjectInput) -> Project:
    _check_size(content)
    return _detail(_create(content))


def _create(content: ProjectInput) -> SavedProject:
    now = datetime.now(UTC)
    project = SavedProject(**content.model_dump(), id=uuid.uuid4().hex, created_at=now, updated_at=now, edited_at=now)
    with _lock:
        _write(project)
    logger.info("作品を保存: 作品ID=%s 名前=%s", project.id, project.title)
    return project


def update_project(project_id: str, content: ProjectUpdate) -> Project | None:
    """作品を上書きする。無ければ None、読んだあとにほかの画面が変えていれば ProjectConflictError。"""
    _check_size(content)
    with _lock:
        current = _load(project_id)
        if current is None:
            return None
        if content.base_updated_at != current.updated_at:
            raise ProjectConflictError("この作品は、別の画面で変更されています。読み込み直してください")
        # 日時で変更を見分けるので、PCの時計が戻っても、前と同じか古い日時にはしない
        now = max(datetime.now(UTC), current.updated_at + timedelta(microseconds=1))
        fields = content.model_dump(exclude={"base_updated_at"})
        for name in ("ai_script", "ai_waits"):
            if name not in content.model_fields_set:
                fields[name] = getattr(current, name)
        project = SavedProject(
            **fields,
            id=project_id,
            created_at=current.created_at,
            updated_at=now,
            edited_at=current.edited_at if content.edit == current.edit else now,
        )
        _write(project)
    # 画面が自動で何度も保存するので、ふだんのログには出さない
    logger.debug("作品を上書き保存: 作品ID=%s 名前=%s", project.id, project.title)
    return _detail(project)


def copy_project(project_id: str) -> Project | None:
    """作品を複製する。無ければ None。書き出した動画と、AIに頼んで待っているものは、もとの作品のものなので引き継がない。"""
    source = _load(project_id)
    if source is None:
        return None
    # 名前の無い作品は、複製しても名前の無いままにする。長い名前は、言葉を付けても上限に収まるよう切る
    title = source.title and source.title[: MAX_PROJECT_TITLE_LENGTH - len(COPY_SUFFIX)] + COPY_SUFFIX
    project = _create(
        ProjectInput(
            title=title,
            orientation=source.orientation,
            seconds=source.seconds,
            cover=source.cover,
            edit=source.edit,
            ai_script=source.ai_script,
        )
    )
    logger.info("作品を複製: もとの作品ID=%s 作品ID=%s", project_id, project.id)
    return _detail(project)


def delete_project(project_id: str) -> bool:
    """作品を一覧から消す。無ければ False。書き出した動画と、使っている素材は消さない。

    ファイルは消さず、trash_dir の projects/ へ移す（restore_project() で戻せる）。
    """
    path = _path(project_id)
    trash = get_settings().trash_dir / "projects"
    with _lock:
        if path is None or not path.is_file():
            return False
        move_to_trash(path, trash)
    logger.info("作品を削除（%s へ移動）: 作品ID=%s", trash, project_id)
    return True


def restore_project(project_id: str) -> ProjectSummary | None:
    """削除した作品を戻す。ごみ箱に無い・読めないなら None、もう戻っていれば AlreadyExistsError。"""
    path = _path(project_id)
    if path is None:
        return None
    trashed = get_settings().trash_dir / "projects" / path.name
    with _lock:
        if path.is_file():
            raise AlreadyExistsError("この作品は、もう一覧にあります。画面を再読み込みしてください")
        # 読めない作品は、戻しても一覧に出ない
        project = _read(trashed) if trashed.is_file() else None
        if project is None:
            return None
        restore_from_trash(trashed, path.parent)
    logger.info("削除した作品を戻しました: 作品ID=%s", project_id)
    return _summary(project, list_project_videos())
