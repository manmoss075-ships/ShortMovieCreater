from enum import StrEnum


class VideoOrientation(StrEnum):
    """動画の向き。"""

    VERTICAL = "vertical"  # 縦型。Instagramリール、TikTok、YouTubeショート向け
    HORIZONTAL = "horizontal"  # 横型。通常のYouTube動画など

    @property
    def aspect_ratio(self) -> str:
        return _SIZES[self][0]

    @property
    def width(self) -> int:
        return _SIZES[self][1]

    @property
    def height(self) -> int:
        return _SIZES[self][2]


# 向きごとの (縦横比, 幅, 高さ)。どちらもフルHD（1080p）
_SIZES = {
    VideoOrientation.VERTICAL: ("9:16", 1080, 1920),
    VideoOrientation.HORIZONTAL: ("16:9", 1920, 1080),
}
