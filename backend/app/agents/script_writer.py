"""台本を作るエージェント。

今は「台本を書く」1工程だけ。見直しや書き直しの工程を足すときは、
ノードを追加して add_edge でつなぐ。
"""

import base64
import logging
import time
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from app.llm import get_chat_model
from app.progress import log_progress
from app.schemas.asset import AssetKind, ScriptReference
from app.schemas.script import Script, ScriptRequest

logger = logging.getLogger(__name__)

# 台本作りの土台になる指示。どの依頼にも共通で渡す。
# 出力の「形」（項目名や型）は Script のスキーマで強制しているので、ここには書かない。
# ここに書くのは、各項目の「中身」をどう書くかの方針。
SYSTEM_PROMPT = """\
あなたはInstagramリール（縦型ショート動画）専門の台本作家です。
ユーザーから「テーマ」「長さ」「追加の指示」を受け取り、そのまま撮影・編集に使える台本を日本語で書きます。

# 構成
- 最初の場面は「つかみ」。冒頭3秒以内に、問いかけ・意外な事実・結論の先出しのいずれかで視聴者の手を止める。
- 中盤は「本題」。伝えることは動画全体で1つに絞り、場面ごとに1つずつ話を進める。
- 最後の場面は「締め」。要点を一言でまとめ、保存・フォロー・コメントなどの行動を1つだけ促す。

# 各項目の書き方
- title: 動画の内容が一目で分かるタイトル。30文字以内。
- narration: その場面で読み上げる文章。話し言葉で、一文を短くする。
  1秒あたり5文字前後を目安に、seconds で読み切れる長さにする。絵文字・記号・ハッシュタグは入れない。
- visual: その場面で画面に映すもの。被写体、構図、動きを具体的に1カット分だけ書く。
  縦型（9:16）の画面を前提にする。「いい感じの映像」のような曖昧な書き方はしない。
- seconds: その場面の長さ（秒）。1場面は2〜8秒を目安にする。

# 参考素材
- 画像や、動画から抜き出したコマが「参考1」「参考2」…として添付されることがある。
  添付があれば中身をよく見て、写っている被写体・色・場所・雰囲気を台本に反映する。
- visual には、参考素材の何をどう映すかを、素材を見ていない人にも伝わる具体的な言葉で書く。
  そのうえで、もとにした素材を「（参考1）」のように添える。
  この台本で動画を作るAIにも、同じ番号で同じ素材が渡る。
- 素材に写っていないことを、写っているかのように書かない。

# 必ず守ること
- 全場面の seconds の合計を、指定された長さとちょうど同じにする。
- 場面は再生順に並べる。
- 事実として言い切れないこと（効果の断定、根拠のない数字など）は書かない。
- 「追加の指示」があれば、上の方針より優先する。ただし秒数の合計は必ず守る。
"""

# ユーザーの入力から組み立てる依頼文。{...} に入力値が入る
USER_PROMPT = """\
次の条件でショート動画の台本を書いてください。

テーマ: {theme}
長さ: {duration_seconds}秒
"""


def build_user_prompt(request: ScriptRequest, references: list[ScriptReference] | None = None) -> str:
    """ユーザーの入力を、AIへの依頼文（ユーザープロンプト）にする。"""
    prompt = USER_PROMPT.format(theme=request.theme.strip(), duration_seconds=request.duration_seconds)
    if request.instructions.strip():
        prompt += f"追加の指示: {request.instructions.strip()}\n"
    if references:
        prompt += f"参考素材: この後ろに{len(references)}点を添付しています（参考1〜参考{len(references)}）\n"
    return prompt


def build_human_content(request: ScriptRequest, references: list[ScriptReference]) -> str | list[dict]:
    """AIに渡すユーザー側のメッセージ。参考素材があれば、依頼文の後ろに番号を付けて画像を並べる。"""
    prompt = build_user_prompt(request, references)
    if not references:
        return prompt

    content: list[dict] = [{"type": "text", "text": prompt}]
    for reference in references:
        label = (
            f"参考{reference.number}（画像）"
            if reference.kind is AssetKind.IMAGE
            else f"参考{reference.number}（動画。再生順に抜き出した{len(reference.images)}コマ）"
        )
        content.append({"type": "text", "text": label})
        for image in reference.images:
            # OpenAI・Gemini のどちらにも通じる画像の渡し方（data URL）
            url = f"data:image/jpeg;base64,{base64.b64encode(image).decode()}"
            content.append({"type": "image_url", "image_url": {"url": url}})
    return content


class ScriptFormatError(Exception):
    """AIの応答が台本の形式（Script）になっていなかった。"""


class ScriptWriterState(TypedDict, total=False):
    request: ScriptRequest
    references: list[ScriptReference]  # 参考にする素材。無ければ空
    script: Script


def write_script(state: ScriptWriterState) -> ScriptWriterState:
    request = state["request"]
    # 出力形式の強制は、各社の構造化出力（Structured Outputs）に任せる。
    # Script の JSON Schema がAPIに渡り、AIはその形のJSONしか生成できなくなる。
    # 返ってきたJSONは Script として検証されてから届く。
    model = get_chat_model(request.provider).with_structured_output(
        Script, method="json_schema", strict=True
    )

    # システムプロンプト（共通の方針）とユーザープロンプト（今回の入力）の2つを渡す
    references = state.get("references", [])
    content = build_human_content(request, references)

    logger.info("[write_script] AIに台本を依頼中…（参考素材 %d点）", len(references))
    logger.debug("[write_script] ユーザープロンプト:\n%s", build_user_prompt(request, references))
    started = time.perf_counter()
    with log_progress(logger, "[write_script] AIの応答を待っています…"):
        script = model.invoke([("system", SYSTEM_PROMPT), ("human", content)])
    logger.info("[write_script] AIから応答（%.1f秒）", time.perf_counter() - started)
    logger.debug("[write_script] 応答: %s", script)

    if not isinstance(script, Script):
        # 途中で打ち切られた場合など、形式どおりの応答が得られなかった
        raise ScriptFormatError(f"AIが台本の形式で応答しませんでした: {script!r}")
    return {"script": script}


def build_script_writer():
    graph = StateGraph(ScriptWriterState)
    graph.add_node("write_script", write_script)
    graph.add_edge(START, "write_script")
    graph.add_edge("write_script", END)
    return graph.compile()


script_writer = build_script_writer()
