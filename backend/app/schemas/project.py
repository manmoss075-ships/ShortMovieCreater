from datetime import datetime
from typing import Annotated, Any

from pydantic import BaseModel, Field, StringConstraints

from app.schemas.orientation import VideoOrientation

# 作品のIDの形。ファイル名に使うので、これ以外は受け付けない
PROJECT_ID_PATTERN = r"^[0-9a-f]{32}$"

# 作品に付けられる名前の長さ（文字数）
MAX_PROJECT_TITLE_LENGTH = 200


class ProjectCover(BaseModel):
    """一覧に出す絵。保存してある素材か動画の、at_seconds 秒目を見せる。"""

    url: str = Field(
        pattern=r"^/api/(assets|videos)/", max_length=500, description="素材（/api/assets/…）か動画（/api/videos/…）のファイルのURL"
    )
    at_seconds: float = Field(
        default=0, ge=0, allow_inf_nan=False, description="動画の何秒目のコマを見せるか。画像では使わない"
    )


class ProjectInput(BaseModel):
    """保存する作品の中身。"""

    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_PROJECT_TITLE_LENGTH)] = Field(
        default="", description="作品の名前。前後の空白は除く。空でもよい"
    )
    orientation: VideoOrientation = Field(description="一覧に出す向き")
    seconds: float = Field(ge=0, allow_inf_nan=False, description="一覧に出す長さ（秒）")
    cover: ProjectCover | None = Field(default=None, description="一覧に出す絵。無ければ null")
    # 形と範囲は、画面の parseMovieEdit() が読むときに確かめる。同じ決まりを2か所に書かないよう、ここでは調べない
    edit: dict[str, Any] = Field(description="編集の中身（画面の MovieEdit）。中を見ずに、そのまま残す")
    # 次の2つは編集の中身ではないので、変わっても edited_at は進めない（書き出したあとに変わったことにしない）。
    # 形は画面の parseProjectScript()・parseWaits() が読むときに確かめる
    ai_script: dict[str, Any] | None = Field(
        default=None, description="AIに動画を作ってもらうための台本と、その条件。無ければ null"
    )
    ai_waits: list[dict[str, Any]] = Field(
        default_factory=list, description="AIに頼んで、結果を待っているもの（依頼の request_id と、作品のどこに入れるか）"
    )


class ProjectUpdate(ProjectInput):
    """作品の上書きの依頼。ai_script・ai_waits は、付けなければ今のまま残す（知らない画面が、待っているものを消さないように）。"""

    base_updated_at: datetime = Field(
        description="直す前に読んだ作品の updated_at（受け取った文字列のまま）。今の値と違えば 409"
    )


class SavedProject(ProjectInput):
    """ファイルに残す作品。"""

    id: str = Field(description="作品のID")
    created_at: datetime = Field(description="作った日時")
    updated_at: datetime = Field(description="最後に保存した日時")
    edited_at: datetime = Field(description="edit の中身が最後に変わった日時。名前だけの変更では進まない")


class ProjectSummary(BaseModel):
    """作品の一覧に出す項目。"""

    id: str = Field(description="作品のID")
    title: str = Field(description="作品の名前。無ければ空")
    orientation: VideoOrientation = Field(description="向き")
    seconds: float = Field(description="長さ（秒）")
    cover: ProjectCover | None = Field(description="一覧に出す絵。無ければ null")
    created_at: datetime = Field(description="作った日時")
    updated_at: datetime = Field(description="最後に保存した日時")
    edited_at: datetime = Field(description="edit の中身が最後に変わった日時。名前だけの変更では進まない")
    exports: list[str] = Field(description="この作品から作った動画のID。新しい順。削除した動画は含めない")
    changed: bool = Field(
        description="最後に書き出したあと（書き出している間を含む）に edit が変わったか。書き出した動画が無ければ false"
    )


class Project(ProjectSummary):
    """作品。一覧の項目に、編集の中身を足したもの。"""

    edit: dict[str, Any] = Field(description="編集の中身（画面の MovieEdit）。保存したときのまま")
    ai_script: dict[str, Any] | None = Field(description="AIに動画を作ってもらうための台本と、その条件。無ければ null")
    ai_waits: list[dict[str, Any]] = Field(description="AIに頼んで、結果を待っているもの")
