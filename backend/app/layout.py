"""縦型（9:16）レイアウトの設定と、文字のレイヤーの描画。Pillow を使う。

動画は上から「上部（タイトル・アーティスト名）」「中央（切り抜いた動画）」「下部（歌詞・字幕など）」の
3つのレイヤーに分ける。上部と下部は、ここで透明な背景の上に絵（PNG）として描き、
中央の動画と重ねるのは media.compose_layers（ffmpeg）が行う。

設定は backend/layout.toml から読む。書いていない項目は、下のクラスの既定値を使う。
ファイルは組み立てのたびに読み直すので、書き換えたら次の組み立てから反映される。
"""

import tomllib
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw, ImageFont
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

# 動画全体の大きさ。Instagram のリールに合わせた 9:16
CANVAS_WIDTH = 1080
CANVAS_HEIGHT = 1920
# 中央のレイヤーの大きさ。16:9 の動画を幅いっぱいに置く（1080×9/16 = 607.5 を、H.264 が扱える偶数にする）
VIDEO_HEIGHT = 608

_FONT_DIR = Path("/usr/share/fonts/opentype/noto")


class LayoutError(Exception):
    """レイアウトを組めない（設定の誤り、文字が収まらないなど）。文面は利用者にそのまま見せる。"""


def _check_color(value: str) -> str:
    """色として読めるか確かめる。下の設定のクラスが既定値を作るときにも使うので、先に定義する。"""
    try:
        ImageColor.getrgb(value)
    except ValueError as exc:
        raise ValueError(f"色として読めません: {value!r}。#RRGGBB の形で書いてください") from exc
    return value


class TextStyle(BaseModel):
    """文字の見た目。"""

    model_config = ConfigDict(extra="forbid")

    size: int = Field(ge=8, le=300, description="文字の大きさ（ピクセル）")
    color: str = Field(description="文字の色。#RRGGBB など")
    bold: bool = Field(default=False, description="太字にするか")
    max_lines: int = Field(default=2, ge=1, le=30, description="折り返したときの最大の行数")

    @field_validator("color")
    @classmethod
    def check_color(cls, value: str) -> str:
        return _check_color(value)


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


class LayoutSettings(BaseModel):
    """レイアウトの設定。backend/layout.toml の中身。"""

    model_config = ConfigDict(extra="forbid")

    top: TopLayer = TopLayer()
    center: CenterLayer = CenterLayer()
    bottom: BottomLayer = BottomLayer()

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


def render_top(settings: TopLayer, title: str, artist: str) -> Image.Image:
    """上部のレイヤーを描く。タイトルとアーティスト名を、上下左右の中央に置く。"""
    width = CANVAS_WIDTH - settings.padding_x * 2
    blocks = [
        (_wrap(title, settings.title, width, "タイトル"), settings.title),
        (_wrap(artist, settings.artist, width, "アーティスト名"), settings.artist),
    ]
    blocks = [(lines, style) for lines, style in blocks if lines]
    return _render(
        CANVAS_WIDTH, settings.height, settings.background, blocks, settings.line_spacing, settings.gap, "上部"
    )


def render_bottom(settings: LayoutSettings, text: str) -> Image.Image:
    """下部のレイヤーを描く。文字を上下左右の中央に置く。"""
    bottom = settings.bottom
    width = CANVAS_WIDTH - bottom.padding_x * 2
    lines = _wrap(text, bottom.text, width, "下部の文字")
    blocks = [(lines, bottom.text)] if lines else []
    image = _render(
        CANVAS_WIDTH,
        settings.bottom_height,
        bottom.background,
        blocks,
        bottom.line_spacing,
        0,
        "下部",
        padding_y=bottom.padding_y,
    )
    return image


def _render(
    width: int,
    height: int,
    background: str,
    blocks: list[tuple[list[str], TextStyle]],
    line_spacing: float,
    gap: int,
    name: str,
    *,
    padding_y: int = 0,
) -> Image.Image:
    """背景を塗り、文字のかたまりを上から順に、全体として上下の中央に置いて描く。収まらなければ LayoutError。"""
    image = Image.new("RGBA", (width, max(height, 1)), background)
    line_heights = [[round(style.size * line_spacing)] * len(lines) for lines, style in blocks]
    total = sum(sum(heights) for heights in line_heights) + gap * max(len(blocks) - 1, 0)
    if total > height - padding_y * 2:
        raise LayoutError(
            f"{name}に文字が収まりません（必要な高さ{total}px、使える高さ{max(height - padding_y * 2, 0)}px）。"
            "文字を減らすか、layout.toml で文字の大きさや高さを変えてください"
        )

    draw = ImageDraw.Draw(image)
    y = (height - total) / 2
    for (lines, style), heights in zip(blocks, line_heights, strict=True):
        font = _font(style)
        for line, line_height in zip(lines, heights, strict=True):
            # 行の高さの中央に、文字の縦の中央（anchor の "m"）を合わせる
            draw.text((width / 2, y + line_height / 2), line, font=font, fill=style.color, anchor="mm")
            y += line_height
        y += gap
    return image


def _wrap(text: str, style: TextStyle, max_width: int, name: str) -> list[str]:
    """文字を、幅に収まるよう折り返した行にする。改行は保ち、行数が max_lines を超えれば LayoutError。

    日本語は単語の区切りが無いので、1文字ずつ足して幅を超えたところで折り返す。
    英語の単語は途中で切らないよう、空白の位置で折り返せるならそこで折り返す。
    句読点や閉じかっこなど行の頭に置かない文字は、次の行に送らず、行の末尾にはみ出して置く（ぶら下げ）。
    """
    font = _font(style)
    lines: list[str] = []
    for paragraph in text.strip().splitlines():
        line = ""
        for char in paragraph.rstrip():
            if font.getlength(line + char) <= max_width or (line and char in _NO_LINE_START):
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
            "文字を減らすか、layout.toml で max_lines や文字の大きさを変えてください"
        )
    return lines


# 行の頭に置かない文字（禁則処理）。句読点、閉じかっこ、長音、小さい仮名など
_NO_LINE_START = set("、。，．,.:;!?！？）)」』】〕〉》]｝}ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ・…‥")


def _font(style: TextStyle) -> ImageFont.FreeTypeFont:
    name = "NotoSansCJK-Bold.ttc" if style.bold else "NotoSansCJK-Regular.ttc"
    try:
        # index 0 が日本語（Noto Sans CJK JP）
        return ImageFont.truetype(str(_FONT_DIR / name), style.size, index=0)
    except OSError as exc:
        raise LayoutError(f"フォント（{name}）が見つかりません。docker compose up --build で作り直してください") from exc
