"""台本を作るエージェント。

台本は、動画を作るエージェント（video_maker）にそのまま渡す前提で書かせる。
ナレーターの声や字幕の有無は台本には入れず、動画を作るときの設定（VideoRequest）で決める。

書き直しの依頼では、今の台本（利用者が手で直した内容を含む）と修正の指示を依頼文に足す。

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
ユーザーから「テーマ」「長さ」「言語」「追加の指示」を受け取り、動画を生成するための台本を書きます。
台本の title・narration・visual は、依頼文の「言語」で指定された言葉で書きます。

# この台本の読み手
- この台本は、人が撮影や編集をするためのものではない。動画を作るAIエージェント（動画生成AI）に
  そのまま渡し、動画生成AIがこの台本だけをもとに、映像・ナレーションの音声・BGMをまとめて生成する。
- 動画生成AIは、台本に書かれたことしか知らない。テーマも、あなたの意図も知らず、質問もできない。
  だから各場面は、その場面だけを読めば「何を映し、何を言うか」が決まるように書く。
- 動画生成AIは、seconds の区切りで場面を切り替え、narration を一字一句そのまま読み上げ、
  visual の説明から映像を作る。
- ナレーターの声（男性・女性）と字幕の有無は、利用者が動画を作るときの設定で選ぶ。台本では決めない。
  字幕ありの設定では、narration がそのまま画面に字幕として出る。

# 構成（起承転結）
動画全体を起承転結の流れにする。場面は「起→承→転→結」の順に並べ、どの場面がどれに当たるかを決めてから書く。
- 起: つかみ。冒頭3秒以内に、問いかけ・意外な事実・結論の先出しのいずれかで視聴者の手を止め、何の話かを示す。
- 承: 起で示した話を受けて進める。場面ごとに1つずつ、具体的なことを見せる。
- 転: 見方が変わる一点。よくある思い込みの逆、意外な事実、いちばん見せたい瞬間など。動画の山場にする。
- 結: 転を受けた結論を一言でまとめ、余韻を残して終える。
  「保存してね」「フォローしてね」「コメントしてね」のような、視聴者に行動を促す呼びかけは入れない
  （ナレーションにも映像にも）。利用者がテーマや指示で呼びかけを頼んだときだけ入れる。
- 場面の数が少ないときは、隣り合う2つ（起と承、転と結など）を1つの場面にまとめてよい。順番は入れ替えない。
- 伝えることは動画全体で1つに絞る。
- 「起」「承」などの言葉や見出しは、台本のどの項目にも書かない。流れで表す。

# 各項目の書き方
- title: 動画の内容が一目で分かるタイトル。日本語なら30文字以内、英語なら60文字以内。
- narration: その場面でナレーターが読み上げる文章。話し言葉で、一文を短くする。
  日本語なら1秒あたり5文字前後、英語なら1秒あたり2.5語前後を目安に、seconds で読み切れる長さにする。
  そのまま読み上げられ、字幕にもなるので、絵文字・記号・ハッシュタグは入れない。
- visual: 動画生成AIへの、その場面の映像の指示。被写体（誰が・何が、どんな見た目か）、動き、場所、
  カメラ（寄り・引き、角度）、光や雰囲気を、1カット分だけ具体的に書く。
  縦型（9:16）の画面を前提にする。「いい感じの映像」のような曖昧な書き方はしない。
  - 同じ人物や物が複数の場面に出るときは、毎回同じ言葉で見た目を書く
    （動画生成AIが同じものだと分かり、場面をまたいで見た目がそろう）。「前の場面と同じ」とは書かない。
  - 文字・テロップ・字幕・ロゴを映す指示は書かない
    （動画生成AIは文字を正しく描くのが苦手で、字幕は設定に従って別に入る）。
- seconds: その場面の長さ（秒）。1場面は2〜8秒を目安にする。

# 参考素材
- 画像や、動画から抜き出したコマが「参考1」「参考2」…として添付されることがある。
  添付があれば中身をよく見て、写っている被写体・色・場所・雰囲気を台本に反映する。
- visual には、参考素材の何をどう映すかを、素材を見ていない人にも伝わる具体的な言葉で書く。
  そのうえで、もとにした素材を「（参考1）」のように添える。
  動画生成AIにも、同じ番号で同じ素材が渡る。
- 素材に写っていないことを、写っているかのように書かない。

# 今の台本が渡されたとき
- 依頼文に「今の台本」があれば、一度書いた台本の書き直しの依頼。今の台本には、利用者が画面で手直しした内容が入っている。
- 「今の台本への修正の指示」があるとき: 今の台本を土台にして、指示されたところだけを直す。
  指示に関係のない場面の narration・visual・seconds は、一字一句そのまま残す（利用者が手で直した箇所かもしれないため）。
  秒数の合計を合わせるのに必要な調整だけは、してよい。
- 修正の指示がなく「別の案」を頼まれたとき: 同じ条件で、つかみと山場を今の台本とは違う切り口にして書き直す。
  今の台本にある具体的な内容（固有名詞、言い回しの調子など）は、利用者の好みの手がかりとして生かす。
- どちらの場合も、直していない場面を含めた台本の全体を返す。
- 今の台本が「言語」と違う言葉で書かれていたら、内容を保ったまま「言語」の言葉に直して返す。

# 必ず守ること
- 全場面の seconds の合計を、指定された長さとちょうど同じにする。
- 場面は再生順に並べる。
- 事実として言い切れないこと（効果の断定、根拠のない数字など）は書かない。
- 「追加の指示」があれば、上の方針より優先する。「今の台本への修正の指示」は、さらにそれより優先する。
  ただし秒数の合計は必ず守る。
"""

# ユーザーの入力から組み立てる依頼文。{...} に入力値が入る
USER_PROMPT = """\
次の条件でショート動画の台本を書いてください。

テーマ: {theme}
長さ: {duration_seconds}秒
言語: {language}
"""

# 依頼文に書く、言語の名前
LANGUAGE_NAMES = {"en": "英語（English）", "ja": "日本語"}

# 書き直しのときに足す、今の台本。{...} に台本（JSON）が入る
CURRENT_SCRIPT_PROMPT = """
# 今の台本
利用者が画面で手直しした内容を含みます。
{script}
"""

# 書き直しのときの依頼。指示があればそれを、無ければ別の案を頼む
REVISION_PROMPT = """
# 今の台本への修正の指示
{instructions}
"""
ALTERNATIVE_PROMPT = """
# 依頼
今の台本とは別の案を、同じ条件で書いてください。
"""


def build_user_prompt(request: ScriptRequest, references: list[ScriptReference] | None = None) -> str:
    """ユーザーの入力を、AIへの依頼文（ユーザープロンプト）にする。"""
    prompt = USER_PROMPT.format(
        theme=request.theme.strip(),
        duration_seconds=request.duration_seconds,
        # 言語の指定が無い依頼（サービスを通さない呼び出し）は、設定の既定と同じ英語にする
        language=LANGUAGE_NAMES[request.language or "en"],
    )
    if request.instructions.strip():
        prompt += f"追加の指示: {request.instructions.strip()}\n"
    if references:
        prompt += f"参考素材: この後ろに{len(references)}点を添付しています（参考1〜参考{len(references)}）\n"
    if request.current_script is not None:
        # 利用者の文章に波かっこがあっても崩れないよう、format ではなく置き換えで入れる
        prompt += CURRENT_SCRIPT_PROMPT.replace("{script}", request.current_script.model_dump_json(indent=2))
        revision = request.revision_instructions.strip()
        prompt += REVISION_PROMPT.replace("{instructions}", revision) if revision else ALTERNATIVE_PROMPT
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
