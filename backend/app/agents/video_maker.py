"""台本から動画を作るエージェント。

今は「動画を生成する」1工程だけ。場面ごとに分けて作る、つなげるなどの工程を
足すときは、ノードを追加して add_edge でつなぐ。
"""

import logging
import time
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from app.llm import generate_video
from app.progress import log_progress
from app.schemas.asset import AssetKind, VideoReference
from app.schemas.video import VideoOrientation, VideoRequest

logger = logging.getLogger(__name__)

# 動画作りの土台になる指示。どの依頼にも共通で渡す。
# 動画の「形」（縦横比・解像度・長さ）はAPIのパラメーターで指定しているので、ここには書かない。
# ここに書くのは、映像と音の「中身」をどう作るかの方針。
# 動画生成モデルは英語の指示が最も安定するため、英語で書いている（ナレーションは日本語のまま渡す）。
SYSTEM_PROMPT = """\
You are creating a short-form social media video from a shot-by-shot script.

# Structure
- Follow the timeline exactly. Each timecode block is one shot; cut to the next shot at each boundary.
- The first shot must grab attention within the first second.

# Visuals
- Photorealistic, well lit, natural colors, steady camera unless the shot says otherwise.
- Keep the same people, objects and location looking consistent across shots.
- Keep the main subject in the center of the frame, away from the top and bottom edges.
- Do not render any on-screen text, captions, subtitles, logos or watermarks.

# Audio
- Each shot's voice-over is spoken in natural Japanese by one consistent narrator, exactly as written.
- Do not add any other dialogue. Soft background music is fine; keep it under the voice.
"""

# 向きごとの、構図についての指示
FRAMING = {
    VideoOrientation.VERTICAL: "Vertical 9:16 video for phones (Instagram Reels, TikTok, YouTube Shorts). "
    "Compose every shot for a tall frame.",
    VideoOrientation.HORIZONTAL: "Horizontal 16:9 widescreen video. Compose every shot for a wide frame.",
}

# ユーザーの入力から組み立てる依頼文。{...} に入力値が入る
USER_PROMPT = """\
# This video
Title: {title}
Format: {framing}
Total length: {duration_seconds} seconds

# Timeline
{timeline}
"""


# 参考素材を付けたときに足す説明。{...} に素材の一覧が入る
REFERENCE_PROMPT = """\
# Reference material
The attached files are visual references, in this order:
{references}
The timeline calls them 参考1, 参考2, ... with the same numbers.
Use them for how the subjects, products, places and overall style should look.
Do not copy any text, logos or watermarks from them, and do not use them as footage.
"""


def build_user_prompt(request: VideoRequest, references: list[VideoReference] | None = None) -> str:
    """ユーザーの入力（台本、向き、追加の指示、参考素材）を、動画生成モデルへの依頼文にする。"""
    # 場面を「[開始-終了s] 映像 / ナレーション」の形に並べる（モデルが解釈できる時刻の書き方）
    blocks = []
    start = 0.0
    for scene in request.script.scenes:
        end = start + scene.seconds
        blocks.append(
            f"[{start:g}-{end:g}s] Visual: {scene.visual.strip()}\n"
            f'Voice-over (Japanese): "{scene.narration.strip()}"'
        )
        start = end

    prompt = USER_PROMPT.format(
        title=request.script.title.strip(),
        framing=FRAMING[request.orientation],
        duration_seconds=request.duration_seconds,
        timeline="\n\n".join(blocks),
    )
    if references:
        lines = [
            f"- Reference {r.number} (参考{r.number}): {'image' if r.kind is AssetKind.IMAGE else 'video clip'}"
            for r in references
        ]
        prompt += "\n" + REFERENCE_PROMPT.format(references="\n".join(lines))
    if request.instructions.strip():
        prompt += f"\n# Additional instructions (these take priority)\n{request.instructions.strip()}\n"
    return prompt


def build_prompt(request: VideoRequest, references: list[VideoReference] | None = None) -> str:
    """動画生成モデルに渡す文章の全体。

    動画生成モデルはシステムプロンプトを別枠で受け取れないので、
    共通の方針（SYSTEM_PROMPT）の後ろに今回の依頼（ユーザープロンプト）をつなげて渡す。
    """
    return f"{SYSTEM_PROMPT}\n{build_user_prompt(request, references)}"


class VideoMakerState(TypedDict, total=False):
    request: VideoRequest
    references: list[VideoReference]  # 参考にする素材。無ければ空
    video: bytes


def make_video(state: VideoMakerState) -> VideoMakerState:
    request = state["request"]
    references = state.get("references", [])
    prompt = build_prompt(request, references)

    logger.info("[make_video] AIに動画を依頼中…（数十秒〜数分かかる。参考素材 %d点）", len(references))
    logger.debug("[make_video] 依頼文:\n%s", prompt)
    started = time.perf_counter()
    # 動画は数分かかることがあるので、台本より間隔を空けて出す
    with log_progress(logger, "[make_video] AIが動画を生成中…", interval=10):
        video = generate_video(
            prompt,
            aspect_ratio=request.orientation.aspect_ratio,
            duration_seconds=request.duration_seconds,
            # 参考素材が無いときは渡さない（素材なしの呼び出し方を変えない）
            **({"references": references} if references else {}),
        )
    logger.info("[make_video] AIから動画を受信（%.1f秒、%.1fMB）", time.perf_counter() - started, len(video) / 1e6)
    return {"video": video}


def build_video_maker():
    graph = StateGraph(VideoMakerState)
    graph.add_node("make_video", make_video)
    graph.add_edge(START, "make_video")
    graph.add_edge("make_video", END)
    return graph.compile()


video_maker = build_video_maker()
