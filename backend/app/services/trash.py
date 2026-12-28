"""削除したもののファイルを、ごみ箱（trash_dir）へ移す・ごみ箱から戻す。素材・作った動画・台本・ビート・作品で使う。

どれも <ID>.<拡張子> という1つのファイルで、素材と動画は、横に情報のファイル（<ID>.json）を持つことがある。
IDの形を確かめるのと、ほかの依頼に割り込ませないようにするのは、呼ぶ側が行う。
"""

import shutil
from pathlib import Path


class AlreadyExistsError(Exception):
    """戻す先に、同じIDのものがもうある。文面は利用者にそのまま見せる。"""


def move_to_trash(path: Path, trash: Path) -> None:
    """ファイルを、横の情報のファイルと一緒に trash へ移す。前に消した同じIDのファイルがあれば置き換える。"""
    trash.mkdir(parents=True, exist_ok=True)
    shutil.move(path, trash / path.name)
    info = path.with_suffix(".json")
    if info == path:
        return
    if info.is_file():
        shutil.move(info, trash / info.name)
    else:
        # 前に消したときの情報が残っていると、戻したときに古い名前が付いてしまう
        (trash / info.name).unlink(missing_ok=True)


def restore_from_trash(trashed: Path, folder: Path) -> Path:
    """ごみ箱の trashed を、横の情報のファイルと一緒に folder へ戻し、戻した場所を返す。

    ファイルの日時は変わらないので、日時の順に並べる一覧では元の位置に戻る。
    写している途中のファイルや、名前の無い状態で一覧に出ないよう、すべてそろってから元の名前にする。
    途中で失敗したら、ごみ箱にあった状態に戻す（もう一度試せる）。
    """
    path = folder / trashed.name
    partial = path.with_suffix(".part")
    info, trashed_info = path.with_suffix(".json"), trashed.with_suffix(".json")
    has_info = info != path and trashed_info.is_file()
    folder.mkdir(parents=True, exist_ok=True)
    try:
        shutil.move(trashed, partial)
        if has_info:
            shutil.copy2(trashed_info, info)
        partial.replace(path)
    except OSError:
        if trashed.is_file():
            partial.unlink(missing_ok=True)
        elif partial.is_file():
            shutil.move(partial, trashed)
        if has_info:
            info.unlink(missing_ok=True)
        raise
    if has_info:
        trashed_info.unlink(missing_ok=True)
    return path
