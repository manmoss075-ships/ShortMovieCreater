"""台本から動画を作るエージェント。

台本の場面ごとの video_prompt（英語）を時刻表に並べ、動画全体のスタイルと人物の設定を添えて、1回で動画にする。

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
from app.schemas.video import NarratorVoice, VideoOrientation, VideoRequest

logger = logging.getLogger(__name__)

# 動画作りの土台になる指示。どの依頼にも共通で渡す。
# 動画の「形」（縦横比・解像度・長さ）はAPIのパラメーターで指定しているので、ここには書かない。
# ここに書くのは、映像と音の「中身」をどう作るかの方針。
# 依頼ごとに変わる設定（言語、ナレーターの声、字幕の有無）は、USER_PROMPT の側に書く。
# 動画生成モデルは英語の指示が最も安定するため、英語で書いている（ナレーションは台本の言葉のまま渡す）。
SYSTEM_PROMPT = """\
You are creating a short-form social media video from a shot-by-shot script.
The script was written for you by a script-writing agent. Together with the settings under "This video",
it is your complete brief: build the whole video from it.

# Structure
- Follow the timeline exactly. Each timecode block is one shot; cut to the next shot at each boundary.
- The first shot must grab attention within the first second.
- The shots follow the Japanese four-part arc kishotenketsu (起承転結), in order: introduction, development,
  twist, conclusion. Build the pacing and energy toward the twist, then let the last shot land as a clear ending.

# Visuals
- Each shot's "Shot" text is a complete prompt for that shot: follow its subject, action, setting, camera and style.
- Apply the "Visual style" under "This video" to every shot, so the whole video looks like one piece.
- Keep every character under "Characters" looking exactly as described (age, build, hair, clothes) in every shot.
- Keep the same objects and locations looking consistent across shots.
- Keep the main subject in the center of the frame, away from the top and bottom edges.

# Audio
- Follow the "Narrator" setting under "This video".
- When it names a narrator, each shot's voice-over is spoken in the language given in the settings,
  naturally and exactly as written, by that narrator. Use that one voice for every shot.
- When it says "None", do not generate any voice-over, narration, speech or singing at all:
  a separate narration track is added afterwards.
- Do not add any other dialogue. Soft background music and ambient sound are fine; keep them under the voice.

# On-screen text
- Follow the "Subtitles" setting. Apart from what it asks for, do not render any on-screen text, captions,
  logos or watermarks, even if a shot description mentions them.
"""

# 向きごとの、構図についての指示
FRAMING = {
    VideoOrientation.VERTICAL: "Vertical 9:16 video for phones (Instagram Reels, TikTok, YouTube Shorts). "
    "Compose every shot for a tall frame.",
    VideoOrientation.HORIZONTAL: "Horizontal 16:9 widescreen video. Compose every shot for a wide frame.",
}

# ナレーターの声ごとの指示
NARRATOR = {
    NarratorVoice.FEMALE: "Female voice. One adult woman narrates every shot.",
    NarratorVoice.MALE: "Male voice. One adult man narrates every shot.",
}

# 字幕あり・なしの指示。字幕は、ナレーションの文章をそのまま画面に出す
SUBTITLES = {
    True: "On. Burn in subtitles in the narration language: while each shot's voice-over is spoken, "
    "show that shot's subtitle text on screen, character for character as written in the timeline (do not translate, paraphrase, shorten or add words). "
    "Large bold white sans-serif text with a dark outline, centered in the lower third and clear of the bottom "
    "edge, at most two lines at a time. Change the subtitle when the shot changes.",
    False: "Off. Do not render any subtitles or captions.",
}

# 読み上げさせないとき（ナレーションの音声を別に重ねるなど）の、ナレーターの指示
EXTERNAL_NARRATION = "None. A separate narration track is added afterwards; do not generate any speech."

# ナレーションの言語の名前
LANGUAGE_NAMES = {"en": "English", "ja": "Japanese"}

# ユーザーの入力から組み立てる依頼文。{...} に入力値が入る
USER_PROMPT = """\
# This video
Title: {title}
Theme: {theme}
Visual style: {visual_style}
Format: {framing}
Total length: {duration_seconds} seconds
Language: {language}
Narrator: {narrator}
Subtitles: {subtitles}

{characters}# Timeline
{timeline}
"""


# 参考素材を付けたときに足す説明。{...} に素材の一覧が入る
REFERENCE_PROMPT = """\
# Reference material
The attached files are visual references, in this order:
{references}
The timeline calls them Reference 1, Reference 2, ... (or 参考1, 参考2, ...) with the same numbers.
Use them for how the subjects, products, places and overall style should look.
Do not copy any text, logos or watermarks from them, and do not use them as footage.
"""


def build_user_prompt(request: VideoRequest, references: list[VideoReference] | None = None) -> str:
    """ユーザーの入力（台本、向き・声・字幕の設定、追加の指示、参考素材）を、動画生成モデルへの依頼文にする。"""
    # 場面を「[開始-終了s] 映像のプロンプト / ナレーション / 字幕」の形に並べる（モデルが解釈できる時刻の書き方）
    # 言語の指定が無い依頼（サービスを通さない呼び出し）は、設定の既定と同じ英語にする
    script = request.script
    # ナレーションの音声を別に重ねるときと、声の無い動画を頼まれたときは、AIに読み上げさせない
    speaks = request.narration_asset_id is None and request.voice_over
    language = LANGUAGE_NAMES[request.language or "en"]
    blocks = []
    start = 0.0
    for scene in script.scenes:
        end = start + scene.seconds
        block = f"[{start:g}-{end:g}s] Shot: {scene.video_prompt.strip()}"
        # 読み上げさせないときは、読み上げる文を渡さない（AIが読み上げてしまわないように）
        if speaks:
            block += f'\nVoice-over ({language}): "{scene.narration.strip()}"'
        if request.subtitles:
            block += f'\nSubtitle: "{scene.subtitle.strip()}"'
        blocks.append(block)
        start = end
    characters = ""
    if script.characters:
        lines = [f"- {character.name.strip()}: {character.appearance.strip()}" for character in script.characters]
        characters = "# Characters\n" + "\n".join(lines) + "\n\n"

    prompt = USER_PROMPT.format(
        title=script.title.strip(),
        theme=script.theme.strip(),
        visual_style=script.visual_style.strip(),
        characters=characters,
        framing=FRAMING[request.orientation],
        duration_seconds=request.duration_seconds,
        language=language,
        narrator=NARRATOR[request.narrator_voice] if speaks else EXTERNAL_NARRATION,
        subtitles=SUBTITLES[request.subtitles],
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
