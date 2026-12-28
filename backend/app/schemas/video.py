from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

from app.schemas.app_settings import ScriptLanguage
from app.schemas.asset import ASSET_ID_PATTERN, MAX_ASSETS
from app.schemas.job import REQUEST_ID_PATTERN, JobStatus
from app.schemas.orientation import VideoOrientation
from app.schemas.script import Script

# 動画生成モデル（Gemini Omni Flash）が1回で作れる長さ（秒）。
# 上限を変えるときは、台本の長さの上限（schemas/script.py の ScriptRequest）も合わせる
MIN_VIDEO_SECONDS = 3
MAX_VIDEO_SECONDS = 15

# 動画のIDの形。ファイル名に使うので、これ以外は受け付けない
VIDEO_ID_PATTERN = r"^[0-9a-f]{32}$"

# 動画に付けられる名前の長さ（文字数）
MAX_VIDEO_TITLE_LENGTH = 200


class NarratorVoice(StrEnum):
    """ナレーターの声。"""

    FEMALE = "female"  # 女性
    MALE = "male"  # 男性


class VideoRequest(BaseModel):
    """動画の作成依頼。台本と、台本ができたあとに画面で選ぶ動画用の設定。"""

    script: Script = Field(description="動画にする台本")
    orientation: VideoOrientation = Field(default=VideoOrientation.VERTICAL, description="動画の向き")
    narrator_voice: NarratorVoice = Field(default=NarratorVoice.FEMALE, description="ナレーターの声")
    subtitles: bool = Field(default=True, description="ナレーションを字幕として画面に出すか")
    language: ScriptLanguage | None = Field(
        default=None, description="ナレーション（台本）の言語。省略時は設定の値（台本を作ったときの言語）"
    )
    instructions: str = Field(default="", max_length=1000, description="映像への追加の指示（雰囲気、色味など）")
    narration_asset_id: str | None = Field(
        default=None,
        pattern=ASSET_ID_PATTERN,
        description="できた動画に重ねるナレーションの音声（音声の素材のID）。あれば動画を作るAIには読み上げさせない",
    )
    asset_ids: list[Annotated[str, Field(pattern=ASSET_ID_PATTERN)]] = Field(
        default_factory=list,
        max_length=MAX_ASSETS,
        description="参考にする素材（画像・動画）のID。台本を作ったときと同じ並びで渡すと、台本の「参考1」が同じ素材を指す",
    )
    voice_over: bool = Field(
        default=True, description="動画を作るAIに読み上げさせるか。false なら声の無い動画にする（BGM・環境音は入る）"
    )
    request_id: str | None = Field(
        default=None,
        pattern=REQUEST_ID_PATTERN,
        description="画面が付ける、この依頼の番号。できた動画の情報にも残し、あとから結果を受け取れるようにする",
    )

    @property
    def duration_seconds(self) -> int:
        """動画の長さ。台本の全場面の秒数の合計（モデルが整数秒しか受け付けないので丸める）。"""
        return round(sum(scene.seconds for scene in self.script.scenes))

    @model_validator(mode="after")
    def check_duration(self) -> "VideoRequest":
        if not MIN_VIDEO_SECONDS <= self.duration_seconds <= MAX_VIDEO_SECONDS:
            raise ValueError(
                f"1回で作れる動画は{MIN_VIDEO_SECONDS}〜{MAX_VIDEO_SECONDS}秒です"
                f"（この台本は合計{self.duration_seconds}秒）。台本の長さを変えて作り直してください"
            )
        return self


class VideoEditRequest(BaseModel):
    """作ってある動画の修正依頼。"""

    instructions: str = Field(min_length=1, max_length=1000, description="どこをどう直すかの指示")

    @model_validator(mode="after")
    def check_instructions(self) -> "VideoEditRequest":
        if not self.instructions.strip():
            raise ValueError("修正の指示を入力してください")
        return self


class VideoKind(StrEnum):
    """動画の種類（どうやって作ったか）。"""

    AI = "ai"  # 台本からAIで作った
    AI_EDIT = "ai_edit"  # 作ってある動画をAIで直した
    LAYOUT = "layout"  # 縦型に組み立てた（Shorts）
    MOVIE = "movie"  # タイムラインで組んだ（Movie Editor）
    UNKNOWN = "unknown"  # 種類を残していなかったころに作った


class Video(BaseModel):
    """作成した動画。本体（mp4）は url から取得する。"""

    id: str = Field(description="動画のID")
    url: str = Field(description="動画ファイル（mp4）のURL")
    orientation: VideoOrientation = Field(description="動画の向き")
    aspect_ratio: str = Field(description="縦横比。9:16 または 16:9")
    width: int = Field(description="幅（ピクセル）")
    height: int = Field(description="高さ（ピクセル）")
    duration_seconds: int = Field(description="長さ（秒）")
    title: str = Field(description="動画の名前。作ったときのタスクの名前か、利用者が付けた名前。無ければ空")
    kind: VideoKind = Field(description="種類。AI動画・AI動画の修正・縦型・Movie・不明")
    created_at: datetime = Field(description="保存した日時")
    project_id: str | None = Field(
        default=None, description="書き出した作品のID。作品から作った動画でなければ null（作品が削除されていても残る）"
    )
    project_edited_at: datetime | None = Field(
        default=None, description="書き出しの依頼を受けた時点の、作品の edited_at。作品から作った動画でなければ null"
    )


class VideoUpdate(BaseModel):
    """動画の名前の変更の依頼。"""

    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=MAX_VIDEO_TITLE_LENGTH)] = Field(
        description="付ける名前。前後の空白は除く。空なら名前を消す"
    )


class VideoJob(BaseModel):
    """動画を作るジョブ。動画の作成は時間がかかるので、依頼にはこれをすぐ返し、裏で作る。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["video"] = Field(default="video", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける")
    status: JobStatus = Field(description="状態")
    title: str = Field(description="台本のタイトル")
    orientation: VideoOrientation = Field(description="動画の向き")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    source_video_id: str | None = Field(
        default=None, description="修正のジョブなら、もとにした動画のID。新しく作るジョブは null"
    )
    narration_asset_id: str | None = Field(
        default=None, description="重ねたナレーションの音声の素材のID。重ねていなければ null"
    )
    video: Video | None = Field(default=None, description="完成した動画。完成するまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
