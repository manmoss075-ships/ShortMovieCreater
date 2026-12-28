from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.layout import MAX_CAPTION_SIZE, MIN_CAPTION_SIZE, CaptionStyle, TextStyleOverride
from app.schemas.asset import ASSET_ID_PATTERN
from app.schemas.job import JobStatus
from app.schemas.project import PROJECT_ID_PATTERN
from app.schemas.video import VIDEO_ID_PATTERN, Video, VideoOrientation

# 映像のトラックに並べられる数と、音声のトラックに置ける数
MAX_MOVIE_VIDEO_CLIPS = 50
MAX_MOVIE_AUDIO_CLIPS = 30
# 字幕のトラックに置ける数と、字幕1つの文字数の上限
MAX_MOVIE_SUBTITLES = 100
MAX_SUBTITLE_LENGTH = 200
# 字幕の段の数の上限。画面の modules/movie.ts の MAX_SUBTITLE_TRACKS と同じ値
MAX_SUBTITLE_TRACKS = 5
# ずっと出す文字の、文字数の上限（Shorts のタイトル・アーティスト名と、下部の文字と同じ）
MAX_HEADING_LENGTH = 200
MAX_BOTTOM_TEXT_LENGTH = 2000
# できあがる動画の長さの上限（秒）
MAX_MOVIE_SECONDS = 600
# 1つのクリップの長さの下限（秒）
MIN_MOVIE_CLIP_SECONDS = 0.1
# つなぎ目の切り替えの長さ（秒）の範囲
MIN_TRANSITION_SECONDS = 0.1
MAX_TRANSITION_SECONDS = 5
# 音声のクリップを繰り返せる回数の上限
MAX_MOVIE_AUDIO_REPEAT = 100


class MovieTransition(StrEnum):
    """映像のつなぎ目の効果。"""

    NONE = "none"  # 効果なし（カット）
    FADE = "fade"  # クロスフェード
    FADE_BLACK = "fade_black"  # 黒を挟んでフェード
    FADE_WHITE = "fade_white"  # 白を挟んでフェード
    SLIDE_LEFT = "slide_left"  # 次の映像が右から左へ入ってくる
    SLIDE_RIGHT = "slide_right"  # 次の映像が左から右へ入ってくる
    SLIDE_UP = "slide_up"  # 次の映像が下から上へ入ってくる
    SLIDE_DOWN = "slide_down"  # 次の映像が上から下へ入ってくる
    WHIP_PAN = "whip_pan"  # カメラを素早く振ったようなブレで切り替える
    GLITCH = "glitch"  # 色ずれとノイズで乱れさせて切り替える


# 画像・動画を拡大できる上限（画面いっぱいに広げた大きさの何倍まで）
MAX_IMAGE_ZOOM = 4


class ImageFraming(BaseModel):
    """画像・動画のどこを映すか。画面いっぱいに（余白なく）広げ、さらに zoom 倍にして、はみ出した分のどこを映すかを決める。

    x・y は、はみ出した幅・高さのうち、左・上から何割のところを映すか（0 で左端・上端、0.5 で真ん中、1 で右端・下端）。
    計算は media.framed_image_box と、画面の modules/movie.ts の framedImageBox の両方にある（変えるときは両方を直す）。
    """

    zoom: float = Field(default=1, ge=1, le=MAX_IMAGE_ZOOM, description="画面いっぱいに広げた大きさの何倍にするか")
    x: float = Field(default=0.5, ge=0, le=1, description="横にはみ出した分のどこを映すか。0 で左端、1 で右端")
    y: float = Field(default=0.5, ge=0, le=1, description="縦にはみ出した分のどこを映すか。0 で上端、1 で下端")


class MovieVideoClip(BaseModel):
    """映像のトラックに並べる1本。作ってある動画（video_id）か、素材の画像・動画（asset_id）のどちらか1つを指定する。

    動画は start_seconds 秒目から seconds 秒だけ使う。画像は seconds 秒だけ止まった絵として出す。
    transition は、この1本の前のつなぎ目（前の1本からこの1本への切り替わり）の効果。1本目では使わない。
    transition_seconds は、その切り替えの長さ（秒）。None なら効果ごとの既定の長さにする。
    """

    video_id: Annotated[str, Field(pattern=VIDEO_ID_PATTERN)] | None = Field(
        default=None, description="作ってある動画のID"
    )
    asset_id: Annotated[str, Field(pattern=ASSET_ID_PATTERN)] | None = Field(
        default=None, description="素材（画像・動画）のID"
    )
    start_seconds: float = Field(default=0, ge=0, description="動画の何秒目から使うか。画像では使わない")
    seconds: float = Field(ge=MIN_MOVIE_CLIP_SECONDS, le=MAX_MOVIE_SECONDS, description="使う長さ（秒）")
    transition: MovieTransition = Field(
        default=MovieTransition.NONE,
        description="この1本の前のつなぎ目の効果。重ねた分だけ全体は短くなる。1本目では使わない",
    )
    framing: ImageFraming | None = Field(
        default=None,
        description="画像・動画のどこを映すか。null なら、全体を縦横比を保って収め、余りを黒で埋める",
    )
    transition_seconds: float | None = Field(
        default=None,
        ge=MIN_TRANSITION_SECONDS,
        le=MAX_TRANSITION_SECONDS,
        description="この1本の前のつなぎ目の切り替えの長さ（秒）。無ければ効果ごとの既定の長さ。"
        "前後の映像が短ければ、短いほうの半分までに縮める",
    )
    volume: float | None = Field(
        default=None,
        ge=0,
        le=1,
        description="この1本の、もとの音の音量の倍率（0 で消す、1 でそのまま）。null なら全体の音量（original_volume）",
    )

    @model_validator(mode="after")
    def _one_source(self) -> "MovieVideoClip":
        if (self.video_id is None) == (self.asset_id is None):
            raise ValueError("video_id と asset_id のどちらか1つを指定してください")
        return self


class MovieAudioClip(BaseModel):
    """音声のトラックに置く1つ。できあがる動画の at_seconds 秒目から、音声の start_seconds 秒目を seconds 秒だけ鳴らす。

    1回分（seconds）は、もとの音声の長さを超えられない。repeat 回だけ、その1回分を続けて繰り返す。
    """

    asset_id: str = Field(pattern=ASSET_ID_PATTERN, description="音声の素材のID")
    at_seconds: float = Field(ge=0, le=MAX_MOVIE_SECONDS, description="できあがる動画の何秒目から鳴らすか")
    start_seconds: float = Field(default=0, ge=0, description="音声の何秒目から使うか")
    seconds: float = Field(ge=MIN_MOVIE_CLIP_SECONDS, le=MAX_MOVIE_SECONDS, description="鳴らす長さ（秒）")
    volume: float = Field(default=1.0, ge=0, le=2, description="音量の倍率。1 でそのまま")
    repeat: int = Field(default=1, ge=1, le=MAX_MOVIE_AUDIO_REPEAT, description="1回分を続けて鳴らす回数")
    fade_out: bool = Field(
        default=False,
        description="鳴り終わり（動画より長ければ動画の終わり）の1秒で消していくか。繰り返すときは、最後だけ消す",
    )


class CaptionPosition(BaseModel):
    """字幕を置く場所。文字のかたまりの真ん中を、画面の幅・高さの x・y 割のところに置く（0.5 で真ん中）。"""

    x: float = Field(ge=0, le=1, description="横の位置。0 で左端、1 で右端")
    y: float = Field(ge=0, le=1, description="縦の位置。0 で上端、1 で下端")


class MovieSubtitle(BaseModel):
    """字幕のトラックに置く1つ。できあがる動画の at_seconds 秒目から seconds 秒だけ、text を出す。

    時間はタイムラインの時間（つなぎ目を重ねて短くなる前）。重ねて短くなった分は、作るときにずらす。
    """

    text: str = Field(min_length=1, max_length=MAX_SUBTITLE_LENGTH, description="出す文字。改行で行を分けられる")
    at_seconds: float = Field(ge=0, le=MAX_MOVIE_SECONDS, description="タイムラインの何秒目から出すか")
    seconds: float = Field(ge=MIN_MOVIE_CLIP_SECONDS, le=MAX_MOVIE_SECONDS, description="出す長さ（秒）")
    track: int = Field(
        default=0, ge=0, lt=MAX_SUBTITLE_TRACKS, description="字幕の段の番号。同じ時間に出せるのは、1つの段につき1つ"
    )
    position: CaptionPosition | None = Field(
        default=None, description="置く場所。null なら画面の下寄りの真ん中。画面からはみ出す分は内側に寄せる"
    )
    style: TextStyleOverride | None = Field(
        default=None,
        description="この字幕だけの見た目。null の項目は、すべての字幕の見た目（caption_style）のまま",
    )

    @model_validator(mode="after")
    def _check_text(self) -> "MovieSubtitle":
        if not self.text.strip():
            raise ValueError("字幕の文字が空です")
        size = None if self.style is None else self.style.size
        # 文字が画面の外に切れない範囲。すべての字幕の見た目（CaptionStyle）と同じにする
        if size is not None and not MIN_CAPTION_SIZE <= size <= MAX_CAPTION_SIZE:
            raise ValueError(f"字幕の文字の大きさは{MIN_CAPTION_SIZE}〜{MAX_CAPTION_SIZE}にしてください")
        return self


class FixedTextRole(StrEnum):
    """ずっと出す文字の役割。決まった場所と見た目は、役割ごとに違う。"""

    TITLE = "title"  # タイトル
    ARTIST = "artist"  # アーティスト名。タイトルのすぐ下に置く
    BOTTOM = "bottom"  # 下の文字


class MovieFixedText(BaseModel):
    """動画の間ずっと出す文字1つ。1つの役割につき1つまで。"""

    role: FixedTextRole = Field(description="役割: title（タイトル）・artist（アーティスト名）・bottom（下の文字）")
    text: str = Field(min_length=1, max_length=MAX_BOTTOM_TEXT_LENGTH, description="出す文字。改行で行を分けられる")
    position: CaptionPosition | None = Field(
        default=None, description="置く場所。null なら役割ごとの決まった場所。画面からはみ出す分は内側に寄せる"
    )
    style: TextStyleOverride | None = Field(
        default=None,
        description="文字の見た目。null の項目は、画面で保存した見た目（無ければ layout.toml）のまま",
    )

    @model_validator(mode="after")
    def _check_text(self) -> "MovieFixedText":
        if not self.text.strip():
            raise ValueError("ずっと出す文字が空です")
        if self.role != FixedTextRole.BOTTOM and len(self.text) > MAX_HEADING_LENGTH:
            raise ValueError(f"タイトルとアーティスト名は{MAX_HEADING_LENGTH}文字までにしてください")
        return self


class MovieRequest(BaseModel):
    """タイムラインで組んだ動画を、1本の動画にする依頼。AIは使わない。

    映像は video_clips を並びの順に隙間なくつなげ、音声は audio_clips をそれぞれの位置から重ねる。
    """

    title: str = Field(default="", max_length=200, description="タスクの一覧に出す名前。空なら決まった名前にする")
    orientation: VideoOrientation = Field(
        default=VideoOrientation.HORIZONTAL, description="できあがる動画の向き（横なら 1920×1080、縦なら 1080×1920）"
    )
    video_clips: list[MovieVideoClip] = Field(
        min_length=1, max_length=MAX_MOVIE_VIDEO_CLIPS, description="映像のトラック。この順に隙間なくつなげる"
    )
    audio_clips: list[MovieAudioClip] = Field(
        default=[], max_length=MAX_MOVIE_AUDIO_CLIPS, description="音声のトラックに置いた音声"
    )
    original_volume: float = Field(
        default=1.0,
        ge=0,
        le=1,
        description="映像のトラックの動画の、もとの音の音量の倍率（0 で消す、1 でそのまま）。1本ごとの volume があれば、そちらを使う",
    )
    subtitles: list[MovieSubtitle] = Field(
        default=[],
        max_length=MAX_MOVIE_SUBTITLES,
        description="字幕。同じ段（track）の中では、時間が重なってはいけない。後のものほど上に重ねる",
    )
    caption_style: CaptionStyle | None = Field(
        default=None, description="字幕の見た目（大きさ・色・帯）。style の無いすべての字幕に使う。null なら既定の見た目"
    )
    fixed_texts: list[MovieFixedText] = Field(
        default=[], description="動画の間ずっと出す文字（タイトル・アーティスト名・下の文字）。字幕の下に重ねる"
    )
    project_id: Annotated[str, Field(pattern=PROJECT_ID_PATTERN)] | None = Field(
        default=None, description="書き出す作品のID。できた動画に残し、作品の書き出しの状態に使う。作品でなければ null"
    )

    @model_validator(mode="after")
    def _within_limit(self) -> "MovieRequest":
        if self.total_seconds() > MAX_MOVIE_SECONDS + 1e-6:
            raise ValueError(f"できあがる動画の長さは{MAX_MOVIE_SECONDS}秒までにしてください")
        return self

    @model_validator(mode="after")
    def _subtitles_apart(self) -> "MovieRequest":
        # 同じ段の字幕は同じ場所に出すので、時間が重なると文字が重なって読めない
        ordered = sorted(enumerate(self.subtitles, start=1), key=lambda item: (item[1].track, item[1].at_seconds))
        for (before_number, before), (after_number, after) in zip(ordered, ordered[1:]):
            if after.track == before.track and after.at_seconds < before.at_seconds + before.seconds - 1e-6:
                raise ValueError(f"同じ段の字幕の{before_number}つ目と{after_number}つ目の時間が重なっています")
        return self

    @model_validator(mode="after")
    def _one_text_per_role(self) -> "MovieRequest":
        roles = [fixed.role for fixed in self.fixed_texts]
        if len(set(roles)) != len(roles):
            raise ValueError("タイトル・アーティスト名・下の文字は、それぞれ1つまでにしてください")
        return self

    def transitions(self) -> list[MovieTransition]:
        """映像のつなぎ目ごとの効果（前から順に）。"""
        return [clip.transition for clip in self.video_clips[1:]]

    def total_seconds(self) -> float:
        """できあがる動画の長さ（秒）。映像のトラックの長さの合計。"""
        return sum(clip.seconds for clip in self.video_clips)


class MovieJob(BaseModel):
    """タイムラインから動画を作るジョブ。時間がかかるので、依頼にはこれをすぐ返し、裏で進める。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["movie"] = Field(
        default="movie", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける"
    )
    status: JobStatus = Field(description="状態")
    title: str = Field(description="タスクの名前")
    video_clip_count: int = Field(description="映像のトラックに並べた数")
    audio_clip_count: int = Field(description="音声のトラックに置いた数")
    transitions: list[MovieTransition] = Field(description="映像のつなぎ目ごとの効果（前から順に。つなぎ目の数だけ）")
    project_id: str | None = Field(default=None, description="どの作品の書き出しか。作品から書き出したものでなければ null")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    video: Video | None = Field(default=None, description="できた動画。できるまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
