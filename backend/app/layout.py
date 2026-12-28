"""縦型（9:16）レイアウトの設定と、文字のレイヤーの描画。Pillow を使う。

動画は上から「上部（タイトル・アーティスト名）」「中央（切り抜いた動画）」「下部（歌詞・字幕など）」の
3つのレイヤーに分ける。上部と下部は、ここで透明な背景の上に絵（PNG）として描き、
中央の動画と重ねるのは media.compose_layers（ffmpeg）が行う。

設定は backend/layout.toml から読む。書いていない項目は、下のクラスの既定値を使う。
ファイルは組み立てのたびに読み直すので、書き換えたら次の組み立てから反映される。
"""

import tomllib
from collections.abc import Callable
from functools import lru_cache
from pathlib import Path
from typing import Literal

from PIL import Image, ImageColor, ImageDraw, ImageFilter, ImageFont
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app import emoji
from app.media import Framing, framed_image_box

# 動画全体の大きさ。Instagram のリールに合わせた 9:16
CANVAS_WIDTH = 1080
CANVAS_HEIGHT = 1920
# 中央のレイヤーの大きさ。16:9 の動画を幅いっぱいに置く（1080×9/16 = 607.5 を、H.264 が扱える偶数にする）
VIDEO_HEIGHT = 608

_FONT_DIR = Path("/usr/share/fonts/opentype/noto")

# 書体。gothic はゴシック体（Noto Sans CJK JP）、mincho は明朝体（Noto Serif CJK JP）
FontFamily = Literal["gothic", "mincho"]
# 時間指定の字幕を出す場所。center_lower は中央の動画の下寄り、center_middle は中央の動画の真ん中、bottom は下部
SubtitlePosition = Literal["center_lower", "center_middle", "bottom"]
_FONT_FILES = {
    ("gothic", False): "NotoSansCJK-Regular.ttc",
    ("gothic", True): "NotoSansCJK-Bold.ttc",
    ("mincho", False): "NotoSerifCJK-Regular.ttc",
    ("mincho", True): "NotoSerifCJK-Bold.ttc",
}


class LayoutError(Exception):
    """レイアウトを組めない（設定の誤り、文字が収まらないなど）。文面は利用者にそのまま見せる。"""


def _check_color(value: str) -> str:
    """色として読めるか確かめる。下の設定のクラスが既定値を作るときにも使うので、先に定義する。"""
    try:
        ImageColor.getrgb(value)
    except ValueError as exc:
        raise ValueError(f"色として読めません: {value!r}。#RRGGBB の形で書いてください") from exc
    return value


def _check_highlight(value: str) -> str:
    """帯の色。空文字は「帯なし」。"""
    return value if value == "" else _check_color(value)


class TextStyle(BaseModel):
    """文字の見た目。"""

    model_config = ConfigDict(extra="forbid")

    size: int = Field(ge=8, le=300, description="文字の大きさ（ピクセル）")
    color: str = Field(description="文字の色。#RRGGBB など")
    family: FontFamily = Field(default="gothic", description="書体: gothic（ゴシック体）か mincho（明朝体）")
    bold: bool = Field(default=False, description="太字にするか")
    highlight: str = Field(default="", description="文字の後ろに敷く帯の色。空なら帯なし")
    shadow: bool = Field(default=False, description="文字の周りに黒い影を付けるか（帯が無くても、明るい映像の上で読めるように）")
    max_lines: int = Field(default=2, ge=1, le=30, description="折り返したときの最大の行数")

    @field_validator("color")
    @classmethod
    def check_color(cls, value: str) -> str:
        return _check_color(value)

    @field_validator("highlight")
    @classmethod
    def check_highlight(cls, value: str) -> str:
        return _check_highlight(value)


class TextStyleOverride(BaseModel):
    """動画ごとに上書きする文字の見た目。書いていない項目は layout.toml の値のまま。"""

    model_config = ConfigDict(extra="forbid")

    size: int | None = Field(default=None, ge=8, le=300, description="文字の大きさ（ピクセル）")
    color: str | None = Field(default=None, description="文字の色。#RRGGBB")
    family: FontFamily | None = Field(default=None, description="書体: gothic か mincho")
    bold: bool | None = Field(default=None, description="太字にするか")
    highlight: str | None = Field(default=None, description="文字の後ろに敷く帯の色。空文字なら帯なし")
    shadow: bool | None = Field(default=None, description="文字の周りに黒い影を付けるか")

    @field_validator("color")
    @classmethod
    def check_color(cls, value: str | None) -> str | None:
        return None if value is None else _check_color(value)

    @field_validator("highlight")
    @classmethod
    def check_highlight(cls, value: str | None) -> str | None:
        return None if value is None else _check_highlight(value)


class TextStyles(BaseModel):
    """タイトル・アーティスト名・下部の文字・時間指定の字幕の見た目（動画ごとの上書き）。"""

    model_config = ConfigDict(extra="forbid")

    title: TextStyleOverride = TextStyleOverride()
    artist: TextStyleOverride = TextStyleOverride()
    bottom: TextStyleOverride = TextStyleOverride()
    subtitle: TextStyleOverride = TextStyleOverride()
    bottom_shift_y: int | None = Field(
        default=None,
        ge=-1000,
        le=1000,
        description="下部の文字の上下の位置（ピクセル）。0 で真ん中、マイナスで上。null なら設定のまま",
    )
    subtitle_position: SubtitlePosition | None = Field(
        default=None,
        description="時間指定の字幕を出す場所: center_lower（中央の動画の下寄り）・center_middle（中央の動画の真ん中）・"
        "bottom（下部）。null なら設定のまま",
    )


class TopLayer(BaseModel):
    """上部のレイヤー（タイトル・アーティスト名）。"""

    model_config = ConfigDict(extra="forbid")

    height: int = Field(default=652, ge=0, le=CANVAS_HEIGHT - VIDEO_HEIGHT, description="高さ（ピクセル）")
    background: str = Field(default="#111111", description="背景色")
    padding_x: int = Field(default=60, ge=0, le=500, description="左右の余白（ピクセル）")
    gap: int = Field(default=20, ge=0, le=300, description="タイトルとアーティスト名の間（ピクセル）")
    line_spacing: float = Field(default=1.3, ge=1.0, le=3.0, description="行の高さ（文字の大きさの何倍か）")
    title: TextStyle = TextStyle(size=64, color="#FFFFFF", bold=True, max_lines=3)
    artist: TextStyle = TextStyle(size=40, color="#BBBBBB", max_lines=1)

    @field_validator("background")
    @classmethod
    def check_background(cls, value: str) -> str:
        return _check_color(value)


class BottomLayer(BaseModel):
    """下部のレイヤー（歌詞・字幕・楽曲情報）。高さは、全体から上部と中央を引いた残り。"""

    model_config = ConfigDict(extra="forbid")

    background: str = Field(default="#111111", description="背景色")
    padding_x: int = Field(default=60, ge=0, le=500, description="左右の余白（ピクセル）")
    padding_y: int = Field(default=40, ge=0, le=500, description="上下の余白（ピクセル）")
    line_spacing: float = Field(default=1.5, ge=1.0, le=3.0, description="行の高さ（文字の大きさの何倍か）")
    shift_y: int = Field(
        default=0,
        ge=-1000,
        le=1000,
        description="文字の上下の位置（ピクセル）。0 で下部の上下の真ん中、マイナスで上（中央の動画の側）、プラスで下",
    )
    text: TextStyle = TextStyle(size=44, color="#FFFFFF", max_lines=12)

    @field_validator("background")
    @classmethod
    def check_background(cls, value: str) -> str:
        return _check_color(value)


class CenterLayer(BaseModel):
    """中央のレイヤー（切り抜いた動画）。16:9 でない動画は、縦横比を保って収め、余りをこの色で塗る。"""

    model_config = ConfigDict(extra="forbid")

    background: str = Field(default="#000000", description="動画の周りの余りの色")

    @field_validator("background")
    @classmethod
    def check_background(cls, value: str) -> str:
        return _check_color(value)


class SubtitleLayer(BaseModel):
    """時間指定の字幕。字幕1つごとに透明な背景の絵を作り、指定した時間だけ重ねる。"""

    model_config = ConfigDict(extra="forbid")

    position: SubtitlePosition = Field(
        default="center_lower",
        description="出す場所: center_lower（中央の動画の下寄り）・center_middle（中央の動画の真ん中）・bottom（下部）",
    )
    margin: int = Field(
        default=40, ge=0, le=300, description="center_lower のとき、動画の下端から字幕の下端までの間（ピクセル）"
    )
    padding_x: int = Field(default=60, ge=0, le=500, description="左右の余白（ピクセル）")
    line_spacing: float = Field(default=1.3, ge=1.0, le=3.0, description="行の高さ（文字の大きさの何倍か）")
    text: TextStyle = TextStyle(size=48, color="#FFFFFF", bold=True, highlight="#000000", max_lines=2)


class LayoutSettings(BaseModel):
    """レイアウトの設定。backend/layout.toml の中身。"""

    model_config = ConfigDict(extra="forbid")

    top: TopLayer = TopLayer()
    center: CenterLayer = CenterLayer()
    bottom: BottomLayer = BottomLayer()
    subtitle: SubtitleLayer = SubtitleLayer()

    @property
    def video_y(self) -> int:
        """中央のレイヤーの上端。"""
        return self.top.height

    @property
    def bottom_y(self) -> int:
        """下部のレイヤーの上端。"""
        return self.top.height + VIDEO_HEIGHT

    @property
    def bottom_height(self) -> int:
        return CANVAS_HEIGHT - self.bottom_y


def override_style(base: TextStyle, override: TextStyleOverride) -> TextStyle:
    """文字の見た目の、書いてある項目だけを上書きした写しを返す。"""
    return base.model_copy(update=override.model_dump(exclude_none=True))


def with_styles(settings: LayoutSettings, styles: TextStyles | None) -> LayoutSettings:
    """動画ごとの文字の見た目を、設定に上書きした写しを返す。styles が無ければ設定のまま。"""
    if styles is None:
        return settings

    top = settings.top.model_copy(
        update={
            "title": override_style(settings.top.title, styles.title),
            "artist": override_style(settings.top.artist, styles.artist),
        }
    )
    bottom = settings.bottom.model_copy(
        update={"text": override_style(settings.bottom.text, styles.bottom)}
        | ({"shift_y": styles.bottom_shift_y} if styles.bottom_shift_y is not None else {})
    )
    subtitle = settings.subtitle.model_copy(
        update={"text": override_style(settings.subtitle.text, styles.subtitle)}
        | ({"position": styles.subtitle_position} if styles.subtitle_position else {})
    )
    return settings.model_copy(update={"top": top, "bottom": bottom, "subtitle": subtitle})


def current_styles(settings: LayoutSettings) -> TextStyles:
    """設定の文字の見た目を、上書きと同じ形で返す。画面の「字幕を細かく設定」の初期値に使う。"""

    def pick(style: TextStyle) -> TextStyleOverride:
        return TextStyleOverride(
            size=style.size,
            color=style.color,
            family=style.family,
            bold=style.bold,
            highlight=style.highlight,
            shadow=style.shadow,
        )

    return TextStyles(
        title=pick(settings.top.title),
        artist=pick(settings.top.artist),
        bottom=pick(settings.bottom.text),
        bottom_shift_y=settings.bottom.shift_y,
        subtitle=pick(settings.subtitle.text),
        subtitle_position=settings.subtitle.position,
    )


def load_settings(path: Path) -> LayoutSettings:
    """設定ファイルを読む。無ければ既定値。書き方が誤っていれば LayoutError。"""
    if not path.is_file():
        return LayoutSettings()
    try:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
        # 書いていない項目は、表の中の1項目単位で既定値を使う（[bottom.text] に size だけ書いてもよい）
        return LayoutSettings.model_validate(_merge(LayoutSettings().model_dump(), data))
    except tomllib.TOMLDecodeError as exc:
        raise LayoutError(f"{path.name} の書き方が正しくありません: {exc}") from exc
    except ValidationError as exc:
        problems = "、".join(
            f"{'.'.join(str(part) for part in error['loc'])}（{error['msg'].removeprefix('Value error, ')}）"
            for error in exc.errors()
        )
        raise LayoutError(f"{path.name} の設定が正しくありません: {problems}") from exc


def _merge(base: dict, override: dict) -> dict:
    """表（dict）を、中の表まで1項目ずつ重ねる。override にだけある項目も残す（誤った項目名を検証で見つけるため）。"""
    merged = dict(base)
    for key, value in override.items():
        merged[key] = _merge(base[key], value) if isinstance(value, dict) and isinstance(base.get(key), dict) else value
    return merged


def render_top(settings: TopLayer, title: str, artist: str, *, transparent: bool = False) -> Image.Image:
    """上部のレイヤーを描く。タイトルとアーティスト名を、上下左右の中央に置く。

    transparent なら背景色を付けない（画面いっぱいの動画の上に重ねるとき）。
    """
    blocks = [(lines, style) for lines, style in _heading_blocks(settings, title, artist, CANVAS_WIDTH) if lines]
    background = None if transparent else settings.background
    return _render(CANVAS_WIDTH, settings.height, background, blocks, settings.line_spacing, settings.gap, "上部")


def _heading_blocks(settings: TopLayer, title: str, artist: str, width: int) -> list[tuple[list[str], TextStyle]]:
    """タイトルとアーティスト名を、幅 width の画面で折り返した行にする。"""
    area = width - settings.padding_x * 2
    return [
        (_wrap(title, settings.title, _text_width(area, settings.title), "タイトル"), settings.title),
        (_wrap(artist, settings.artist, _text_width(area, settings.artist), "アーティスト名"), settings.artist),
    ]


def render_heading(
    canvas: tuple[int, int],
    settings: TopLayer,
    title: str,
    artist: str,
    *,
    top: int | None = None,
    show_title: bool = True,
    show_artist: bool = True,
) -> Image.Image:
    """Movie のタイトルとアーティスト名を、透明な背景に描く。左上をそろえて重ねる。

    アーティスト名はタイトルのいちばん下の行から gap だけ下に置くので、タイトルの行が増えても重ならない。
    top が無ければ、render_top と同じく上部（height）の上下の真ん中に、あれば画面の上端から top のところに上端をそろえる。
    show_title・show_artist が False なら、その分の場所を空けたまま描かない（片方だけを別のところに置いても、
    残ったほうが動かないように）。
    画面の modules/movie.ts の fixedTextPlace と同じ場所にする（変えるときは両方を直す）。
    """
    width, height = canvas
    blocks = [
        # 空の行は、高さだけを取って何も描かない
        (lines if shown else [""] * len(lines), style)
        for (lines, style), shown in zip(
            _heading_blocks(settings, title, artist, width), (show_title, show_artist), strict=True
        )
        if lines
    ]
    name = "タイトルとアーティスト名"
    if top is None:
        return _render(width, settings.height, None, blocks, settings.line_spacing, settings.gap, name)
    total = sum(round(style.size * settings.line_spacing) * len(lines) for lines, style in blocks)
    total += settings.gap * max(len(blocks) - 1, 0)
    # _render は上下の真ん中に置くので、上端が top になるようずらす
    shift = top - (height - total) / 2
    return _render(width, height, None, blocks, settings.line_spacing, settings.gap, name, shift_y=shift)


def render_bottom(settings: LayoutSettings, text: str, *, transparent: bool = False) -> Image.Image:
    """下部のレイヤーを描く。文字を左右の中央、上下は真ん中から shift_y だけずらした位置に置く。

    transparent なら背景色を付けない（画面いっぱいの動画の上に重ねるとき）。
    """
    bottom = settings.bottom
    width = CANVAS_WIDTH - bottom.padding_x * 2
    lines = _wrap(text, bottom.text, _text_width(width, bottom.text), "下部の文字")
    blocks = [(lines, bottom.text)] if lines else []
    image = _render(
        CANVAS_WIDTH,
        settings.bottom_height,
        None if transparent else bottom.background,
        blocks,
        bottom.line_spacing,
        0,
        "下部",
        padding_y=bottom.padding_y,
        shift_y=bottom.shift_y,
    )
    return image


def compose_preview(
    settings: LayoutSettings,
    frame: Image.Image,
    top: Image.Image,
    bottom: Image.Image,
    subtitles: list[tuple[Image.Image, int]],
    *,
    full_screen: bool = False,
    framing: Framing | None = None,
) -> Image.Image:
    """動画の1コマと文字のレイヤーを、本番の組み立て（media.compose_layers）と同じ位置に重ねた1枚を返す。

    動画は縦横比を保って中央の枠に収め、余りは center.background で塗る。subtitles は (絵, 上端の y)。
    full_screen なら、動画を画面いっぱいに広げ、はみ出した分を切る（本番の scale と crop と同じ）。
    framing があれば、本番と同じく枠（画面いっぱいなら全体）を覆って zoom 倍にし、その位置を切り抜く。
    """
    canvas = Image.new("RGBA", (CANVAS_WIDTH, CANVAS_HEIGHT), settings.center.background)
    picture = frame.convert("RGBA")
    if framing is not None:
        area = (CANVAS_WIDTH, CANVAS_HEIGHT) if full_screen else (CANVAS_WIDTH, VIDEO_HEIGHT)
        width, height, left, top_y = framed_image_box(picture.size, area, framing)
        picture = picture.resize((width, height)).crop((left, top_y, left + area[0], top_y + area[1]))
        canvas.paste(picture, (0, 0 if full_screen else settings.video_y))
    elif full_screen:
        scale = max(CANVAS_WIDTH / picture.width, CANVAS_HEIGHT / picture.height)
        size = (max(round(picture.width * scale), CANVAS_WIDTH), max(round(picture.height * scale), CANVAS_HEIGHT))
        picture = picture.resize(size)
        left, top_y = (size[0] - CANVAS_WIDTH) // 2, (size[1] - CANVAS_HEIGHT) // 2
        canvas.paste(picture.crop((left, top_y, left + CANVAS_WIDTH, top_y + CANVAS_HEIGHT)), (0, 0))
    else:
        _paste_in_box(canvas, picture, settings)
    if settings.top.height > 0:
        canvas.alpha_composite(top, (0, 0))
    if settings.bottom_height > 0:
        canvas.alpha_composite(bottom, (0, settings.bottom_y))
    for image, y in subtitles:
        canvas.alpha_composite(image, (0, y))
    return canvas


def _paste_in_box(canvas: Image.Image, picture: Image.Image, settings: LayoutSettings) -> None:
    """動画の1コマを、縦横比を保って中央の枠に収めて置く。"""
    picture.thumbnail((CANVAS_WIDTH, VIDEO_HEIGHT))
    # thumbnail は縮めるだけなので、小さいコマは枠に合わせて広げる（本番の scale と同じ）
    scale = min(CANVAS_WIDTH / picture.width, VIDEO_HEIGHT / picture.height)
    picture = picture.resize((round(picture.width * scale), round(picture.height * scale)))
    canvas.paste(picture, ((CANVAS_WIDTH - picture.width) // 2, settings.video_y + (VIDEO_HEIGHT - picture.height) // 2))


def render_subtitle(settings: LayoutSettings, text: str, name: str) -> tuple[Image.Image, int]:
    """時間指定の字幕1つを、透明な背景の絵に描く。(絵, 重ねる位置の上端の y) を返す。

    center_lower は、中央の動画の枠の中で、下端から margin だけ上に字幕の下端をそろえる。
    center_middle は、中央の動画の枠の上下左右の真ん中に置く。
    bottom は、下部の上下左右の真ん中に置く（下部の背景は下部のレイヤーが塗る）。
    """
    subtitle = settings.subtitle
    width = CANVAS_WIDTH - subtitle.padding_x * 2
    lines = _wrap(text, subtitle.text, _text_width(width, subtitle.text), name)
    blocks = [(lines, subtitle.text)] if lines else []
    if subtitle.position in ("center_lower", "center_middle"):
        image = _render(
            CANVAS_WIDTH, VIDEO_HEIGHT, None, blocks, subtitle.line_spacing, 0, name,
            padding_y=subtitle.margin,
            align="bottom" if subtitle.position == "center_lower" else "center",
        )
        return image, settings.video_y
    image = _render(
        CANVAS_WIDTH, settings.bottom_height, None, blocks, subtitle.line_spacing, 0, name,
        padding_y=settings.bottom.padding_y,
    )
    return image, settings.bottom_y


class Caption(BaseModel):
    """Movie の字幕の、向きごとの大きさと置き場所。画面の下寄りの左右の中央に出す。色と帯は CaptionStyle で決める。

    画面のプレビュー（frontend の modules/movie.ts の MOVIE_CAPTION）も同じ値で文字を重ねる（変えるときは両方を直す）。
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    size: int = Field(description="文字の大きさ（ピクセル）")
    margin_bottom: int = Field(description="画面の下端から、字幕のいちばん下の行の下端までの間（ピクセル）")
    padding_x: int = Field(description="左右の余白（ピクセル）")
    line_spacing: float = Field(default=1.3, description="行の高さ（文字の大きさの何倍か）")
    max_lines: int = Field(default=3, description="折り返したときの最大の行数")


# 字幕の文字の色と、後ろに敷く帯の色の既定。帯の濃さ（不透明度 70%）は、色を変えても同じにする
CAPTION_COLOR = "#FFFFFF"
CAPTION_BAND = "#000000"
_CAPTION_BAND_ALPHA = 0xB3
# 字幕の文字の大きさの範囲（ピクセル）。画面の modules/movie.ts と同じ値。
# 上限は、縦の画面で行の末尾に句読点を2つぶら下げても文字が画面の外に切れず、3行が縦に収まる大きさ
MIN_CAPTION_SIZE = 20
MAX_CAPTION_SIZE = 120


class CaptionStyle(BaseModel):
    """Movie の字幕の見た目。動画全体で1つ。書いていない項目は既定（白い文字に黒の半透明の帯）にする。"""

    model_config = ConfigDict(extra="forbid", frozen=True)

    size: int | None = Field(
        default=None,
        ge=MIN_CAPTION_SIZE,
        le=MAX_CAPTION_SIZE,
        description="文字の大きさ（ピクセル）。null なら動画の向きごとの既定",
    )
    color: str = Field(default=CAPTION_COLOR, description="文字の色。#RRGGBB")
    band: str | None = Field(
        default=CAPTION_BAND, description="文字の後ろに敷く帯の色。#RRGGBB。濃さは決まっている。null なら帯なし"
    )

    @field_validator("color")
    @classmethod
    def check_color(cls, value: str) -> str:
        return _check_color(value)

    @field_validator("band")
    @classmethod
    def check_band(cls, value: str | None) -> str | None:
        return None if value is None else _check_color(value)

    def highlight(self) -> str:
        """帯の色に、決まった濃さを付けたもの（TextStyle の highlight の形）。帯なしなら空文字。"""
        if self.band is None:
            return ""
        red, green, blue = ImageColor.getrgb(self.band)[:3]
        return f"#{red:02X}{green:02X}{blue:02X}{_CAPTION_BAND_ALPHA:02X}"


def caption_text_style(caption: Caption, look: CaptionStyle) -> TextStyle:
    """Movie の字幕の見た目（CaptionStyle）を、ほかの文字と同じ形にする。大きさを決めていなければ caption の大きさ。

    画面の modules/movie.ts の subtitleTextStyle と同じ値にする（変えるときは両方を直す）。
    """
    return TextStyle(
        size=look.size or caption.size,
        color=look.color,
        bold=True,
        highlight=look.highlight(),
        max_lines=caption.max_lines,
    )


def render_caption(
    canvas: tuple[int, int],
    caption: Caption,
    text: str,
    name: str,
    center: tuple[float, float] | None = None,
    look: CaptionStyle | TextStyle = CaptionStyle(),
) -> Image.Image:
    """Movie の文字1つ（字幕か、ずっと出す文字）を、画面と同じ大きさの透明な絵に描く。左上をそろえて重ねる。

    center が無ければ、行を下からそろえ、いちばん下の行の下端を、画面の下端から margin_bottom だけ上にする。
    center があれば、文字のかたまり（帯を含む幅と、行の高さの合計）の真ん中を、画面の幅・高さの (x, y) 割の
    ところに置く。画面からはみ出すなら、内側に寄せる。画面の modules/stageText.ts の placedCss と同じ計算。
    look は文字の見た目。CaptionStyle で大きさを決めていなければ、caption（向きごとの既定）の大きさにする。
    TextStyle なら、大きさと最大の行数もそのまま使う。
    折り返して最大の行数を超えるか、画面の高さに収まらなければ LayoutError。
    """
    width, height = canvas
    style = look if isinstance(look, TextStyle) else caption_text_style(caption, look)
    lines = _wrap(text, style, _text_width(width - caption.padding_x * 2, style), name)
    blocks = [(lines, style)] if lines else []
    if center is None or not lines:
        return _render(
            width, height, None, blocks, caption.line_spacing, 0, name, padding_y=caption.margin_bottom, align="bottom"
        )
    # かたまりだけを描き（帯が行の上下に少しはみ出す分だけ余白を取る）、帯の左右の端で切り出す
    total = round(style.size * caption.line_spacing) * len(lines)
    if total > height:
        raise LayoutError(f"{name}が画面の高さに収まりません（必要な高さ{total}px）。文字を減らすか、文字を小さくしてください")
    pad = _band_padding(style)[1] * 2
    # 影は置く場所の計算に入れず、文字と帯の大きさだけで決める（画面のプレビューと同じ）
    plain = [(lines, style.model_copy(update={"shadow": False})) for lines, style in blocks]
    block = _render(width, total + pad * 2, None, plain, caption.line_spacing, 0, name)
    left, _, right, _ = block.getbbox() or (0, 0, width, 0)
    if not style.highlight:
        # 帯が無いと、描いた文字の端は句読点の余白などで左右にかたよる。行の真ん中がずれないよう、左右を同じ幅で切り出す
        half = max(width // 2 - left, right - width // 2)
        left, right = max(width // 2 - half, 0), min(width // 2 + half, width)
    block = block.crop((left, 0, right, block.height))
    x = min(max(round(center[0] * width - block.width / 2), 0), width - block.width)
    if style.shadow:
        # 影が切れないよう、描く範囲を文字の外まで広げて描き直す（文字の位置は同じ）
        spread = _shadow_spread(style)
        block = _render(width, total + (pad + spread) * 2, None, blocks, caption.line_spacing, 0, name)
        block = block.crop((left - spread, 0, right + spread, block.height))
        x, pad = x - spread, pad + spread
    y = min(max(round(center[1] * height - total / 2), 0), height - total)
    image = Image.new("RGBA", canvas, (0, 0, 0, 0))
    # 透明な絵の上に1つだけ置くので、重ね合わせずにそのまま写す（帯の半透明を保つ）
    image.paste(block, (x, y - pad))
    return image


def _render(
    width: int,
    height: int,
    background: str | None,
    blocks: list[tuple[list[str], TextStyle]],
    line_spacing: float,
    gap: int,
    name: str,
    *,
    padding_y: int = 0,
    align: Literal["center", "bottom"] = "center",
    shift_y: float = 0,
) -> Image.Image:
    """背景を塗り（None なら透明のまま）、文字のかたまりを上から順に描く。収まらなければ LayoutError。

    align が center なら全体を上下の中央に、bottom なら下端から padding_y の位置に下端をそろえて置く。
    shift_y だけ、さらに上下にずらす（マイナスで上）。ずらして領域からはみ出すなら LayoutError。
    """
    image = Image.new("RGBA", (width, max(height, 1)), background or (0, 0, 0, 0))
    line_heights = [[round(style.size * line_spacing)] * len(lines) for lines, style in blocks]
    total = sum(sum(heights) for heights in line_heights) + gap * max(len(blocks) - 1, 0)
    if total > height - padding_y * 2:
        raise LayoutError(
            f"{name}に文字が収まりません（必要な高さ{total}px、使える高さ{max(height - padding_y * 2, 0)}px）。"
            "文字を減らすか、文字を小さくしてください（字幕の細かい設定、または layout.toml）"
        )

    y = (height - padding_y - total if align == "bottom" else (height - total) / 2) + shift_y
    if blocks and (y < 0 or y + total > height):
        direction = "上" if y < 0 else "下"
        raise LayoutError(
            f"{name}の文字が{direction}にはみ出します（上下の位置の調整: {shift_y}px）。調整の値を0に近づけてください"
        )

    draw = ImageDraw.Draw(image)
    for (lines, style), heights in zip(blocks, line_heights, strict=True):
        font = _font(style)
        for line, line_height in zip(lines, heights, strict=True):
            # 行の高さの中央に、文字の縦の中央（anchor の "m"）を合わせる
            center = (width / 2, y + line_height / 2)
            _draw_line(image, draw, center, line, font, style)
            y += line_height
        y += gap
    return image


def _band_padding(style: TextStyle) -> tuple[int, int]:
    """帯の、文字からはみ出す (左右, 上下) の幅。文字の大きさに比例させる。"""
    return round(style.size * 0.35), round(style.size * 0.15)


def _text_width(area_width: int, style: TextStyle) -> int:
    """文字を折り返す幅。帯を敷くときは、帯が余白にはみ出さないよう、その分だけ狭くする。"""
    return area_width - _band_padding(style)[0] * 2 if style.highlight else area_width


def _draw_line(
    image: Image.Image,
    draw: ImageDraw.ImageDraw,
    center: tuple[float, float],
    line: str,
    font: ImageFont.FreeTypeFont,
    style: TextStyle,
) -> None:
    """1行の文字を、真ん中が center に来るように描く。帯、影の順に先に敷く。"""
    pieces = _pieces(line, style)
    if not any(is_emoji for _, is_emoji in pieces):
        if style.highlight and line.strip():
            _draw_band(draw, draw.textbbox(center, line, font=font, anchor="mm"), style)
        if style.shadow and line.strip():
            _draw_shadow(
                image,
                style,
                lambda shape, shift: ImageDraw.Draw(shape).text(
                    (center[0], center[1] + shift), line, font=font, fill=255, anchor="mm"
                ),
            )
        draw.text(center, line, font=font, fill=style.color, anchor="mm")
        return

    # 絵文字は文字と別に描くので、左から順に置く場所を決める。絵文字の縦の中央は、漢字の中央に合わせる
    _, kanji_top, _, kanji_bottom = font.getbbox("国", anchor="lm")
    middle = center[1] + (kanji_top + kanji_bottom) / 2
    x = center[0] - _line_width(line, font, style) / 2
    placed: list[tuple[float, str, Image.Image | None]] = []
    boxes: list[tuple[float, float, float, float]] = []
    for piece, is_emoji in pieces:
        picture = emoji.picture(piece, style.size) if is_emoji else None
        placed.append((x, piece, picture))
        if picture:
            top = middle - picture.height / 2
            boxes.append((x, top, x + picture.width, top + picture.height))
            x += picture.width
        else:
            if piece.strip():
                boxes.append(draw.textbbox((x, center[1]), piece, font=font, anchor="lm"))
            x += font.getlength(piece)
    if style.highlight:
        lefts, tops, rights, bottoms = zip(*boxes)
        _draw_band(draw, (min(lefts), min(tops), max(rights), max(bottoms)), style)
    if style.shadow:

        def draw_shape(shape: Image.Image, shift: float) -> None:
            # 絵文字の影は、画面のプレビュー（CSS の text-shadow）と同じく、絵の輪郭の形にする
            for x, piece, picture in placed:
                if picture:
                    at = (max(round(x), 0), max(round(middle - picture.height / 2 + shift), 0))
                    shape.paste(255, at, picture.getchannel("A"))
                else:
                    ImageDraw.Draw(shape).text((x, center[1] + shift), piece, font=font, fill=255, anchor="lm")

        _draw_shadow(image, style, draw_shape)
    for x, piece, picture in placed:
        if picture:
            image.alpha_composite(picture, (max(round(x), 0), max(round(middle - picture.height / 2), 0)))
        else:
            draw.text((x, center[1]), piece, font=font, fill=style.color, anchor="lm")


def _draw_band(draw: ImageDraw.ImageDraw, box: tuple[float, float, float, float], style: TextStyle) -> None:
    """1行の文字（box の範囲）の後ろに、角の丸い帯を敷く。"""
    left, top, right, bottom = box
    pad_x, pad_y = _band_padding(style)
    draw.rounded_rectangle(
        (left - pad_x, top - pad_y, right + pad_x, bottom + pad_y), radius=round(style.size * 0.2), fill=style.highlight
    )


# 文字の影。(下へのずれ, ぼかしの広がり) を、文字の大きさの何倍かで書く。まわりを薄く囲む影と、すぐ下の濃い影の2つを重ねる。
# 画面の modules/layoutPreview.ts の SHADOWS と同じ値（CSS の text-shadow のぼかしは、ガウスぼかしの標準偏差の2倍）
_SHADOWS = ((0, 0.25), (0.04, 0.125))
_SHADOW_COLOR = (0, 0, 0)


def _shadow_spread(style: TextStyle) -> int:
    """影が、文字の外に広がる幅（ピクセル）。これより外では、ほとんど見えない。"""
    return round(style.size * 0.45)


def _draw_shadow(image: Image.Image, style: TextStyle, draw_shape: Callable[[Image.Image, float], None]) -> None:
    """1行の文字の下に、ぼかした黒い影を敷く。

    draw_shape(型, ずれ) は、影の形を、文字を描くところからずれの分だけ下げて、型（白黒の絵）に白く描く関数。
    """
    clear = Image.new("L", image.size, 0)
    for shift, blur in _SHADOWS:
        shape = clear.copy()
        draw_shape(shape, style.size * shift)
        shape = shape.filter(ImageFilter.GaussianBlur(style.size * blur / 2))
        shadow = Image.new("RGBA", image.size, (*_SHADOW_COLOR, 0))
        shadow.putalpha(shape)
        image.alpha_composite(shadow)


def _pieces(line: str, style: TextStyle) -> list[tuple[str, bool]]:
    """1行を、続いた文字と、1つずつの絵文字に分ける。それぞれ (中身, 絵文字か) で返す。"""
    pieces: list[tuple[str, bool]] = []
    for part, is_emoji in _split(line, style):
        if pieces and not is_emoji and not pieces[-1][1]:
            pieces[-1] = (pieces[-1][0] + part, False)
        else:
            pieces.append((part, is_emoji))
    return pieces


def _split(text: str, style: TextStyle) -> list[tuple[str, bool]]:
    try:
        return emoji.split(text, lambda char: _has_glyph(char, style.family, style.bold))
    except OSError as exc:
        raise LayoutError("絵文字のフォントが見つかりません。「設定」の「困ったとき」を見て、アプリを作り直してください") from exc


@lru_cache(maxsize=1024)
def _has_glyph(char: str, family: FontFamily, bold: bool) -> bool:
    """文字のフォントにその文字があるか。無い文字は、決して無い文字（U+10FFFF）と同じ「□」の絵になる。"""
    font = _font(TextStyle(size=40, color="#FFFFFF", family=family, bold=bold))
    return bytes(font.getmask(char)) != bytes(font.getmask("\U0010ffff"))


def _line_width(line: str, font: ImageFont.FreeTypeFont, style: TextStyle) -> float:
    """1行の幅。"""
    return sum(
        emoji.picture(piece, style.size).width if is_emoji else font.getlength(piece)
        for piece, is_emoji in _pieces(line, style)
    )


def _wrap(text: str, style: TextStyle, max_width: int, name: str) -> list[str]:
    """文字を、幅に収まるよう折り返した行にする。改行は保ち、行数が max_lines を超えれば LayoutError。

    日本語は単語の区切りが無いので、1文字ずつ足して幅を超えたところで折り返す。
    絵文字は、いくつかの文字でできていても1つ分として扱い、途中で分けない。
    英語の単語は途中で切らないよう、空白の位置で折り返せるならそこで折り返す。
    句読点や閉じかっこなど行の頭に置かない文字は、次の行に送らず、行の末尾にはみ出して置く（ぶら下げ）。
    """
    font = _font(style)
    lines: list[str] = []
    for paragraph in text.strip().splitlines():
        line = ""
        for char, _ in _split(paragraph.rstrip(), style):
            if _line_width(line + char, font, style) <= max_width or (line and char in _NO_LINE_START):
                line += char
                continue
            # 幅を超えた。空白があればそこで切り、続きは次の行に回す
            cut = line.rfind(" ")
            if char != " " and cut > 0:
                lines.append(line[:cut])
                line = line[cut + 1 :] + char
            else:
                lines.append(line)
                line = "" if char == " " else char
        lines.append(line)
    # 前後の空行は詰める（途中の空行は、段落の区切りとして残す）
    while lines and not lines[0].strip():
        lines.pop(0)
    while lines and not lines[-1].strip():
        lines.pop()
    if len(lines) > style.max_lines:
        raise LayoutError(
            f"{name}が長すぎます（折り返して{len(lines)}行、{style.max_lines}行まで）。"
            "文字を減らすか、文字を小さくしてください（字幕の細かい設定、または layout.toml の max_lines）"
        )
    return lines


# 行の頭に置かない文字（禁則処理）。句読点、閉じかっこ、長音、小さい仮名など
_NO_LINE_START = set("、。，．,.:;!?！？）)」』】〕〉》]｝}ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ・…‥")


def _font(style: TextStyle) -> ImageFont.FreeTypeFont:
    name = _FONT_FILES[(style.family, style.bold)]
    try:
        # どのファイルも index 0 が日本語（Noto Sans / Serif CJK JP）
        return ImageFont.truetype(str(_FONT_DIR / name), style.size, index=0)
    except OSError as exc:
        raise LayoutError(f"フォント（{name}）が見つかりません。「設定」の「困ったとき」を見て、アプリを作り直してください") from exc
