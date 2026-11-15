"""作ってある動画を、指示のとおりに直すエージェント。

今は「動画を直す」1工程だけ。直した結果を確かめる、もう一度直すなどの工程を
足すときは、ノードを追加して add_edge でつなぐ。
"""

import logging
import time
from pathlib import Path
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from app.llm import edit_video
from app.progress import log_progress
from app.schemas.video import VideoOrientation

logger = logging.getLogger(__name__)

# 修正の土台になる指示。どの依頼にも共通で渡す。
# 動画生成モデルは英語の指示が最も安定するため、英語で書いている（利用者の指示は書かれた言葉のまま渡す）。
SYSTEM_PROMPT = """\
You are editing the attached short-form social media video.

# Rules
- Apply only the change requested below. Keep everything else as it is: the shots and their timing,
  the people, objects and location, the camera work, the length and the aspect ratio.
- Keep the Japanese voice-over (the same narrator's voice), the background music and any subtitles already
  in the video unless the request says to change them.
- Do not add any new on-screen text, captions, subtitles, logos or watermarks unless the request asks for them.
"""

# ユーザーの入力から組み立てる依頼文。{...} に入力値が入る
USER_PROMPT = """\
# Requested change
{instructions}
"""


def build_prompt(instructions: str) -> str:
    """動画生成モデルに渡す文章の全体。共通の方針の後ろに、今回の修正の指示をつなげる。"""
    return f"{SYSTEM_PROMPT}\n{USER_PROMPT.format(instructions=instructions.strip())}"


class VideoEditorState(TypedDict, total=False):
    source: Path  # もとの動画（mp4）の場所
    orientation: VideoOrientation
    instructions: str
    video: bytes


def edit(state: VideoEditorState) -> VideoEditorState:
    prompt = build_prompt(state["instructions"])

    logger.info("[edit] AIに動画の修正を依頼中…（数十秒〜数分かかる）")
    logger.debug("[edit] 依頼文:\n%s", prompt)
    started = time.perf_counter()
    with log_progress(logger, "[edit] AIが動画を修正中…", interval=10):
        video = edit_video(state["source"], prompt, aspect_ratio=state["orientation"].aspect_ratio)
    logger.info("[edit] AIから動画を受信（%.1f秒、%.1fMB）", time.perf_counter() - started, len(video) / 1e6)
    return {"video": video}


def build_video_editor():
    graph = StateGraph(VideoEditorState)
    graph.add_node("edit", edit)
    graph.add_edge(START, "edit")
    graph.add_edge("edit", END)
    return graph.compile()


video_editor = build_video_editor()
