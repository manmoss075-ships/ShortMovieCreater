"""文字の中の絵文字を見分けて、絵にする。文字のレイヤーの描画（layout.py）が使う。

文字のフォント（Noto CJK）に絵文字は無く、そのまま描くと「□」になる。カラー絵文字のフォント（Noto Color Emoji）は
決まった大きさの絵しか持たないので、絵文字を1つずつその大きさで描いてから、文字の大きさに合わせて縮める。
"""

import re
from collections.abc import Callable
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont

FONT_FILE = "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf"
# フォントが持っている絵の大きさ。これ以外では開けない
_FONT_SIZE = 109

# 異体字の指定（VS16）が無くても、絵文字として出す文字（Unicode の Emoji_Presentation のうち、U+FFFF まで）
_DEFAULT_EMOJI = re.compile(
    "[\u231a\u231b\u23e9-\u23ec\u23f0\u23f3\u25fd\u25fe\u2614\u2615\u2648-\u2653\u267f\u2693\u26a1\u26aa\u26ab"
    "\u26bd\u26be\u26c4\u26c5\u26ce\u26d4\u26ea\u26f2\u26f3\u26f5\u26fa\u26fd\u2705\u270a\u270b\u2728\u274c\u274e"
    "\u2753-\u2755\u2757\u2795-\u2797\u27b0\u27bf\u2b1b\u2b1c\u2b50\u2b55"
    "\U0001f300-\U0001f64f\U0001f680-\U0001f6ff\U0001f7e0-\U0001f7eb\U0001f900-\U0001faff]"
)
# 絵文字かもしれない記号。文字のフォントに無いときだけ絵文字にする（あれば、今までどおり文字として描く）
_SYMBOL = re.compile("[\u00a9\u00ae\u2000-\u2bff\u3030\u303d\u3297\u3299\U0001f000-\U0001faff]")

# 絵文字1つ分。国旗（地域の文字2つ）、囲み数字、肌の色や ZWJ でつないだもの（家族など）は、まとめて1つにする
_PART = "[^\u200d\ufe0e\ufe0f](?:\ufe0f|[\U0001f3fb-\U0001f3ff])?[\U000e0020-\U000e007f]*"
_FLAG = re.compile("[\U0001f1e6-\U0001f1ff]{2}")
_KEYCAP = re.compile("[0-9#*]\ufe0f?\u20e3")
_SEQUENCE = re.compile(f"{_PART}(?:\u200d{_PART})*")
_VS16 = "\ufe0f"


def split(text: str, in_text_font: Callable[[str], bool]) -> list[tuple[str, bool]]:
    """文字を、途中で分けられない単位に分ける。絵文字は1つ分ずつ、ほかは1文字ずつ。それぞれ (中身, 絵文字か) で返す。

    in_text_font は、その文字が文字のフォントにあるかを返す関数。
    """
    parts: list[tuple[str, bool]] = []
    at = 0
    while at < len(text):
        found = _FLAG.match(text, at) or _KEYCAP.match(text, at)
        if not found and (sequence := _SEQUENCE.match(text, at)) and _is_emoji(sequence[0], in_text_font):
            found = sequence
        part = found[0] if found else text[at]
        parts.append((part, found is not None))
        at += len(part)
    return parts


def _is_emoji(sequence: str, in_text_font: Callable[[str], bool]) -> bool:
    first = sequence[0]
    if not _in_emoji_font(first):
        return False
    if _DEFAULT_EMOJI.match(first) or sequence[1:2] == _VS16:
        return True
    return _SYMBOL.match(first) is not None and not in_text_font(first)


@lru_cache(maxsize=1)
def _font() -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_FILE, _FONT_SIZE)


@lru_cache(maxsize=1024)
def _in_emoji_font(char: str) -> bool:
    _, top, _, bottom = _font().getbbox(char)
    return bottom > top


@lru_cache(maxsize=256)
def picture(text: str, size: int) -> Image.Image:
    """絵文字1つ分を、幅が size の透明な絵にする（画面のプレビューの絵文字も、幅が文字の大きさと同じ）。"""
    font = _font()
    # 新しい組み合わせでフォントに無いものは、ばらばらの絵が横に並ぶので、その分だけ幅を広げる
    count = max(round(font.getlength(text) / font.getlength("😀")), 1)
    left, top, right, bottom = font.getbbox(text)
    image = Image.new("RGBA", (max(right - left, 1), max(bottom - top, 1)), (0, 0, 0, 0))
    ImageDraw.Draw(image).text((-left, -top), text, font=font, embedded_color=True)
    width = size * count
    return image.resize((width, max(round(image.height * width / image.width), 1)), Image.Resampling.LANCZOS)
