from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.layout import LayoutSettings, TextStyles
from app.schemas.asset import ASSET_ID_PATTERN
from app.schemas.audio import OverlayAudio
from app.schemas.job import JobStatus
from app.schemas.movie import ImageFraming
from app.schemas.video import Video


# 1本の動画に付けられる時間指定の字幕の数
MAX_SUBTITLES = 100
# 中央に画像を置くときの長さ（秒）の範囲
MIN_LAYOUT_IMAGE_SECONDS = 1
MAX_LAYOUT_IMAGE_SECONDS = 90


class Subtitle(BaseModel):
    """時間指定の字幕1つ。start〜end 秒の間だけ text を出す。"""

    start_seconds: float = Field(ge=0, description="出し始める時間（秒）")
    end_seconds: float = Field(gt=0, description="消す時間（秒）")
    text: str = Field(max_length=200, description="字幕の文字。改行してもよい")


class LayoutRequest(BaseModel):
    """切り抜いた動画を、縦型（9:16）のレイアウトに組み立てる依頼。AIは使わない。"""

    asset_id: str = Field(pattern=ASSET_ID_PATTERN, description="中央に置く動画か画像の素材ID")
    image_seconds: float | None = Field(
        default=None,
        ge=MIN_LAYOUT_IMAGE_SECONDS,
        le=MAX_LAYOUT_IMAGE_SECONDS,
        description="中央に画像を置くときの、できあがる動画の長さ（秒）。画像では必須で、動画では使わない",
    )
    full_screen: bool = Field(
        default=False,
        description="中央の動画（画像）を画面いっぱい（1080×1920）に広げる。縦横比が違えばはみ出した分を切る。"
        "上部・下部の文字は、背景色を付けずに動画の上へ重ねる",
    )
    framing: ImageFraming | None = Field(
        default=None,
        description="中央の動画（画像）のどこを映すか。枠（画面いっぱいなら画面全体）を余白なく覆う大きさに広げて zoom 倍にし、"
        "はみ出した分の x・y 割のところを映す。null なら、枠に全体を収める（画面いっぱいなら真ん中を映す）",
    )
    title: str = Field(max_length=200, description="上部に出すタイトル")
    artist: str = Field(default="", max_length=200, description="上部に出すアーティスト名。空なら出さない")
    bottom_text: str = Field(
        default="", max_length=2000, description="下部に出す文字（歌詞・字幕・楽曲情報）。動画の間ずっと出す"
    )
    subtitles: list[Subtitle] = Field(
        default_factory=list,
        max_length=MAX_SUBTITLES,
        description="時間指定の字幕。時間が重なってはいけない。出す場所と見た目は styles（無ければ layout.toml）に従う",
    )
    styles: TextStyles | None = Field(
        default=None,
        description="文字の見た目（大きさ・色・帯の色・書体）の上書き。null なら backend/layout.toml の設定のまま",
    )
    audio: OverlayAudio | None = Field(
        default=None, description="重ねる音声（曲・ビートなど）。null なら中央の動画の音だけ"
    )

    @model_validator(mode="after")
    def check_title(self) -> "LayoutRequest":
        if not self.title.strip():
            raise ValueError("タイトルを入力してください")
        return self

    @model_validator(mode="after")
    def check_subtitles(self) -> "LayoutRequest":
        """字幕の中身と時間を確かめる。番号は画面の並び（1から）。"""
        for number, subtitle in enumerate(self.subtitles, start=1):
            if not subtitle.text.strip():
                raise ValueError(f"{number}行目の字幕の文字を入力してください")
            if subtitle.end_seconds <= subtitle.start_seconds:
                raise ValueError(f"{number}行目の字幕は、終了を開始より後にしてください")
        # 時間の順に並べて、隣どうしが重なっていないかを見る
        ordered = sorted(enumerate(self.subtitles, start=1), key=lambda item: item[1].start_seconds)
        for (number_a, a), (number_b, b) in zip(ordered, ordered[1:], strict=False):
            if b.start_seconds < a.end_seconds:
                first, second = sorted((number_a, number_b))
                raise ValueError(f"{first}行目と{second}行目の字幕の時間が重なっています")
        return self


class LayoutPreviewRequest(LayoutRequest):
    """仕上がりのプレビュー（1枚の画像）の依頼。中身は組み立ての依頼と同じで、見たい時刻を足す。"""

    at_seconds: float = Field(default=0, ge=0, description="中央の動画の、何秒目のコマで見るか")


class LayoutStylesInfo(BaseModel):
    """文字の見た目の既定。画面の「字幕を細かく設定」の初期値と、「layout.toml の設定に戻す」に使う。"""

    styles: TextStyles = Field(description="今の既定の見た目。保存した見た目があればそれ、無ければ layout.toml のもの")
    file_styles: TextStyles = Field(description="backend/layout.toml の見た目")
    saved: bool = Field(description="画面で保存した見た目があるか")
    layout: LayoutSettings = Field(
        description="backend/layout.toml の設定（各レイヤーの高さ・余白・行の高さなど）。"
        "画面のプレビューは、この値で書き出す動画と同じ位置・大きさに文字を置く"
    )


class LayoutJob(BaseModel):
    """縦型レイアウトに組み立てるジョブ。組み立ては時間がかかるので、依頼にはこれをすぐ返し、裏で進める。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["layout"] = Field(
        default="layout", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける"
    )
    status: JobStatus = Field(description="状態")
    title: str = Field(description="上部に出すタイトル")
    source_asset_id: str = Field(description="中央に置いた動画の素材ID")
    audio_asset_id: str | None = Field(default=None, description="重ねた音声の素材のID。無ければ null")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    video: Video | None = Field(default=None, description="できた動画。できるまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
