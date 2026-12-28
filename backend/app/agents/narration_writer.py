"""ナレーションの台本を作るエージェント。

読み上げる行を、読み始める時刻と読み方の指示（英語）を付けて書かせる。音声にするのは services/narration.py が
音声合成モデル（llm.synthesize_speech）で行う。もとにする台本（Scenario で保存したもの）があれば、
その場面の時刻とナレーションに合わせて書かせる。

今は「ナレーションを書く」1工程だけ。見直しなどの工程を足すときは、ノードを追加して add_edge でつなぐ。
"""

import logging
import time
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from app.llm import get_chat_model
from app.progress import log_progress
from app.schemas.narration import MAX_NARRATION_LINES, NarrationScript, NarrationScriptRequest

logger = logging.getLogger(__name__)

# ナレーション作りの土台になる指示。どの依頼にも共通で渡す。
# 出力の「形」は NarrationScript のスキーマで強制しているので、ここには各項目の「中身」の書き方を書く。
SYSTEM_PROMPT = f"""\
あなたはショート動画のナレーション専門の構成作家です。
ユーザーから「テーマ」「長さ」「言語」「追加の指示」（と、あれば「もとにする台本」）を受け取り、
音声合成AIがそのまま読み上げるナレーションの台本を書きます。

# この台本の読み手
- この台本は、音声合成AI（テキスト読み上げ）にそのまま渡す。行ごとに音声にし、start_seconds の時刻に置いて
  1本のナレーションの音声にする。できた音声は、あとから動画に重ねる。
- 音声合成AIは、text を一字一句そのまま読み上げる。読み方は voice_style と各行の delivery に従う。

# 書く言語
- voice_style と delivery は英語で書く（音声合成AIは英語の指示がいちばん安定するため）。
- title と text は、依頼文の「言語」で指定された言葉で書く。

# 各項目の書き方
- title: ナレーションの内容が一目で分かるタイトル。日本語なら30文字以内、英語なら60文字以内。
- voice_style: 話し手の人物像・トーン・速さを1〜2文で（例: "A warm, confident female narrator, medium pace"）。
  テーマと追加の指示に合わせる。
- lines: 読み上げる行。1行は1〜2文の短いまとまりにし、全部で{MAX_NARRATION_LINES}行まで。
  - start_seconds: その行を読み始める時刻（秒）。最初の行は 0〜0.5秒。早い順に並べる。
  - text: 話し言葉で、一文を短くする。絵文字・記号・ハッシュタグ・URL・ト書き（（笑）など）は入れない。
    数字や略語は、読み間違えないよう読みどおりに書く（日本語なら「3つ」「エーアイ」のように）。
  - delivery: その行の読み方。感情・強弱・速さ・前後の間を短い英語で（例: "curious, rising tone"）。
- 行の長さの目安: 日本語なら1秒あたり5文字前後、英語なら1秒あたり2.5語前後で読む。
  次の行の start_seconds までに読み切れる長さにし、行の間には0.3秒以上のゆとりを残す。
- 最後の行は「長さ」の秒数までに読み終わるようにする。
- 冒頭の行で聞き手の注意を引き（問いかけ・意外な事実・結論の先出しなど）、最後の行で締める。
- 「保存してね」「フォローしてね」のような、視聴者に行動を促す呼びかけは、ユーザーが頼んだときだけ入れる。
- 事実として言い切れないこと（効果の断定、根拠のない数字など）は書かない。

# もとにする台本が渡されたとき
- 依頼文に「もとにする台本」があれば、その動画に重ねるナレーションを書く。
- 場面ごとに、その場面の開始時刻（依頼文の [開始-終了s]）を start_seconds の目安にし、その場面の narration を
  土台にして書く。場面の長さに収まらなければ短くする。場面の映像の内容と食い違うことは言わない。
- 長さは、もとにする台本の合計の長さにする。

# 必ず守ること
- 「追加の指示」があれば、上の方針より優先する。ただし行の数の上限と長さは必ず守る。
"""

# ユーザーの入力から組み立てる依頼文。{...} に入力値が入る
USER_PROMPT = """\
次の条件でナレーションの台本を書いてください。

テーマ: {theme}
長さ: {duration_seconds}秒
言語: {language}
"""

# 依頼文に書く、言語の名前
LANGUAGE_NAMES = {"en": "英語（English）", "ja": "日本語"}


def duration_of(request: NarrationScriptRequest) -> int:
    """ナレーション全体の長さ（秒）。もとにする台本があればその合計の長さ、無ければ依頼の長さ。"""
    if request.scenario is not None:
        return max(round(request.scenario.total_seconds), 1)
    return request.duration_seconds


def build_user_prompt(request: NarrationScriptRequest) -> str:
    """ユーザーの入力を、AIへの依頼文（ユーザープロンプト）にする。"""
    theme = request.theme.strip() or (request.scenario.theme.strip() if request.scenario else "")
    # 利用者の文章に波かっこがあっても崩れないよう、format ではなく置き換えで入れる
    prompt = (
        USER_PROMPT.replace("{theme}", theme)
        .replace("{duration_seconds}", str(duration_of(request)))
        # 言語の指定が無い依頼（サービスを通さない呼び出し）は、設定の既定と同じ英語にする
        .replace("{language}", LANGUAGE_NAMES[request.language or "en"])
    )
    if request.instructions.strip():
        prompt += f"追加の指示: {request.instructions.strip()}\n"
    if request.scenario is not None:
        prompt += "\n# もとにする台本\n" + _scenario_timeline(request)
    return prompt


def _scenario_timeline(request: NarrationScriptRequest) -> str:
    """もとにする台本を「[開始-終了s] 映像の描写 / ナレーション」の形に並べる。"""
    assert request.scenario is not None
    blocks = [f"タイトル: {request.scenario.title.strip()}"]
    start = 0.0
    for scene in request.scenario.scenes:
        end = start + scene.seconds
        blocks.append(f"[{start:g}-{end:g}s] 映像: {scene.visual_description.strip()}\nナレーション: {scene.narration.strip()}")
        start = end
    return "\n\n".join(blocks) + "\n"


class NarrationFormatError(Exception):
    """AIの応答がナレーションの台本の形式（NarrationScript）になっていなかった。"""


class NarrationWriterState(TypedDict, total=False):
    request: NarrationScriptRequest
    script: NarrationScript


def write_narration(state: NarrationWriterState) -> NarrationWriterState:
    request = state["request"]
    # 出力形式の強制は、各社の構造化出力（Structured Outputs）に任せる
    model = get_chat_model(request.provider).with_structured_output(NarrationScript, method="json_schema", strict=True)
    prompt = build_user_prompt(request)

    logger.info("[write_narration] AIにナレーションの台本を依頼中…")
    logger.debug("[write_narration] ユーザープロンプト:\n%s", prompt)
    started = time.perf_counter()
    with log_progress(logger, "[write_narration] AIの応答を待っています…"):
        script = model.invoke([("system", SYSTEM_PROMPT), ("human", prompt)])
    logger.info("[write_narration] AIから応答（%.1f秒）", time.perf_counter() - started)
    logger.debug("[write_narration] 応答: %s", script)

    if not isinstance(script, NarrationScript):
        raise NarrationFormatError(f"AIがナレーションの台本の形式で応答しませんでした: {script!r}")
    # AIが時刻の順を崩して返しても、読み上げる順は時刻に合わせる
    lines = sorted(script.lines, key=lambda line: line.start_seconds)
    return {"script": script.model_copy(update={"lines": lines})}


def build_narration_writer():
    graph = StateGraph(NarrationWriterState)
    graph.add_node("write_narration", write_narration)
    graph.add_edge(START, "write_narration")
    graph.add_edge("write_narration", END)
    return graph.compile()


narration_writer = build_narration_writer()
