"""文字の中の絵文字を、「□」にせずに描けることを確かめる。"""

import pytest
from PIL import Image

from app import emoji, layout

STYLE = layout.TextStyle(size=60, color="#FFFFFF", bold=True, highlight="", max_lines=3)
CANVAS = (1080, 400)
CAPTION = layout.Caption(size=60, margin_bottom=100, padding_x=80)
FAMILY = "👨\u200d👩\u200d👧"


def draw(text: str, **look):
    return layout.render_caption(CANVAS, CAPTION, text, "字幕", None, STYLE.model_copy(update=look))


def has_color(image) -> bool:
    """白い文字と黒の帯だけなら無い、色の付いた点があるか。"""
    return any(alpha > 200 and max(rgb) - min(rgb) > 60 for *rgb, alpha in image.get_flattened_data())


@pytest.mark.parametrize(
    "text",
    ["🍅", FAMILY, "👩\u200d🍳", "🇯🇵", "1\ufe0f\u20e3", "👍🏽", "☀\ufe0f"]
    # イングランドの旗
    + ["🏴\U000e0067\U000e0062\U000e0065\U000e006e\U000e0067\U000e007f"],
)
def test_絵文字は1つ分ずつ色付きで描く(text):
    assert layout._pieces(f"あ{text}い", STYLE) == [("あ", False), (text, True), ("い", False)]
    # 家族の絵文字は、このフォントでは白黒の絵柄
    assert has_color(draw(text)) or text == FAMILY
    # 画面のプレビューと同じく、幅は文字の大きさと同じ
    assert emoji.picture(text, 60).width == 60


@pytest.mark.parametrize("text", ["シェア畑 - 1日目", "※♪★☆〜…（笑）", "100% #1 *", "©2026 ™", "नमस्ते"])
def test_絵文字の無い文字は今までどおりに描く(text):
    assert not any(is_emoji for _, is_emoji in layout._pieces(text, STYLE))
    assert not has_color(draw(text))


def test_文字のフォントに無い記号は_絵文字があればそれで描く():
    assert not layout._has_glyph("🌶", "gothic", True)
    assert layout._pieces("🌶", STYLE) == [("🌶", True)]


@pytest.mark.parametrize("family", ["gothic", "mincho"])
def test_文字と並べても重ならず_真ん中にそろう(family):
    image = draw("畑🍅畑", family=family)

    left, _, right, _ = image.getbbox()
    assert (left + right) / 2 == pytest.approx(540, abs=4)
    assert right - left == pytest.approx(180, abs=12)
    # 両端の漢字には色が付かない
    assert not has_color(image.crop((0, 0, 540 - 31, 400)))
    assert not has_color(image.crop((540 + 31, 0, 1080, 400)))


def test_帯は絵文字の後ろまで敷く():
    left, _, right, _ = draw("🍅🍅", highlight="#000000B3").getbbox()

    pad = layout._band_padding(STYLE)[0]
    assert right - left == pytest.approx(120 + pad * 2, abs=3)


def test_折り返しで絵文字の途中を分けない():
    lines = layout._wrap(FAMILY * 5, STYLE, 130, "字幕")

    assert lines == [FAMILY * 2, FAMILY * 2, FAMILY]


@pytest.mark.parametrize("center", [(0, 0), (1, 1)])
def test_いちばん大きい絵文字を端に寄せても描ける(center):
    look = layout.CaptionStyle(size=layout.MAX_CAPTION_SIZE)

    image = layout.render_caption(CANVAS, CAPTION, "🍅🍅", "字幕", center, look)

    assert has_color(image)


@pytest.mark.parametrize("text", ["畑🍅畑", "🍅", "畑の畑"])
@pytest.mark.parametrize("highlight", ["", "#00FF00"])
def test_影は絵文字のある行にも付き_文字と絵文字は変えない(text, highlight):
    plain, shadowed = draw(text, highlight=highlight), draw(text, highlight=highlight, shadow=True)

    assert plain.tobytes() == draw(text, highlight=highlight, shadow=False).tobytes()
    assert plain.tobytes() != shadowed.tobytes()
    # 透けていないところ（文字と絵文字）は、影を付けても同じ色のまま。帯があれば、帯の上に影が付く
    if not highlight:
        solid = plain.getchannel("A").point(lambda alpha: 255 if alpha == 255 else 0)
        empty = Image.new("RGBA", plain.size)
        assert Image.composite(plain, empty, solid).tobytes() == Image.composite(shadowed, empty, solid).tobytes()


def test_絵文字の影は_絵の輪郭の形で絵の周りに付く():
    plain, shadowed = draw("🍅"), draw("🍅", shadow=True)

    left, top, right, bottom = plain.getbbox()
    wide = shadowed.getbbox()
    assert wide[0] < left and wide[1] < top and wide[2] > right and wide[3] > bottom
    # 影は左右で同じだけ広がる（位置がずれていない）
    assert left - wide[0] == pytest.approx(wide[2] - right, abs=3)
    # 絵の外にあるのは、色の無い黒い影だけ
    outside = shadowed.crop((wide[0], wide[1], left, wide[3]))
    assert {tuple(rgb) for *rgb, alpha in outside.get_flattened_data() if alpha} == {(0, 0, 0)}
