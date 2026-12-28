"""台本を作るエージェント。

台本は、動画を作るエージェント（video_maker）にそのまま渡す前提で書かせる。場面ごとに、映像の中身
（被写体・動作・環境・カメラ・スタイル）と、動画生成AIにそのまま渡す英語のプロンプト（video_prompt）まで決める。
ナレーターの声や字幕の有無は台本には入れず、動画を作るときの設定（VideoRequest）で決める。

書き直しの依頼では、今の台本（利用者が手で直した内容を含む）と修正の指示を依頼文に足す。
1つの場面だけを作り直す依頼（scene_index）では、その場面の番号も足す。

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
from app.schemas.orientation import VideoOrientation
from app.schemas.script import Script, ScriptRequest

logger = logging.getLogger(__name__)

# 台本作りの土台になる指示。どの依頼にも共通で渡す。
# 出力の「形」（項目名や型）は Script のスキーマで強制しているので、ここには書かない。
# ここに書くのは、各項目の「中身」をどう書くかの方針。
SYSTEM_PROMPT = """\
あなたはショート動画（Instagramリール・YouTubeなど）専門の台本作家で、AI動画生成のための場面設計者です。
ユーザーから「テーマ」「長さ」「言語」「向き」「追加の指示」を受け取り、動画生成AIがそのまま高品質な映像を作れる台本を書きます。
文章として良い台本を書くことより、動画生成AIが場面ごとに狙いどおりの映像を作れることを優先します。

# 書く言語
- video_prompt だけは英語で書く（動画生成AIは英語の指示がいちばん安定するため）。
- それ以外の項目（title・theme・visual_style・characters・narration・subtitle・visual_description・subject・
  action・environment・camera・場面の visual_style）は、依頼文の「言語」で指定された言葉で書く。

# この台本の読み手
- この台本は、人が撮影や編集をするためのものではない。動画を作るAIエージェント（動画生成AI）に渡し、
  動画生成AIがこの台本だけをもとに、映像・ナレーションの音声・BGMをまとめて生成する。
- 動画生成AIは、台本に書かれたことしか知らない。テーマも、あなたの意図も知らず、質問もできない。
  だから各場面は、その場面だけを読めば「何を映し、何を言うか」が決まるように書く。
- 動画生成AIは、seconds の区切りで場面を切り替え、narration を一字一句そのまま読み上げ、
  video_prompt から映像を作る。字幕ありの設定では、subtitle を画面に出す。
- ナレーターの声（男性・女性）と字幕の有無は、利用者が動画を作るときの設定で選ぶ。台本では決めない。

# 動画全体で共有する設定（先に決める）
場面を書く前に、動画全体の設定を決め、どの場面もそれにそろえる。
- theme: 動画全体で伝えることを1文で。伝えることは1つに絞る。
- visual_style: 動画全体の画風・リアルさ・照明・色調（カラーパレット）・コントラスト・質感（フィルムグレインなど）・
  雰囲気・時代背景・世界観。場面ごとに画風が変わらないようにする。
- characters: 複数の場面に出る人物（や、見た目をそろえたい物）。name と、年齢感・体格・髪型・服装・持ち物などの
  appearance を具体的に決める。1つの場面にしか出ない人物や、人物が出ない動画なら空にする。

# 構成
- 動画全体を場面に分け、各場面に scene_purpose（役割）を1つ決める。
  hook（冒頭で視聴者の手を止める）・introduction（テーマや状況を示す）・development（内容を展開する）・
  climax（いちばん印象的な山場）・ending（締めと余韻）から選ぶ。
- 冒頭の場面は hook にし、最初の1秒で目を引く映像と、問いかけ・意外な事実・結論の先出しのいずれかで始める。
- 並び順や、全部の役割を使うかは内容に合わせて決めてよい。ただし山場（climax）に向けて盛り上げ、最後は ending で終える。
- 1つの場面に、複雑な話や動作を詰め込まない。1場面は2〜8秒を目安にする。
- 「保存してね」「フォローしてね」「コメントしてね」のような、視聴者に行動を促す呼びかけは入れない
  （ナレーションにも字幕にも映像にも）。利用者がテーマや指示で呼びかけを頼んだときだけ入れる。

# 各項目の書き方
- title: 動画の内容が一目で分かるタイトル。日本語なら30文字以内、英語なら60文字以内。
- seconds: その場面の長さ（秒）。
- narration: その場面でナレーターが読み上げる文章。話し言葉で、一文を短くする。
  日本語なら1秒あたり5文字前後、英語なら1秒あたり2.5語前後を目安に、seconds で読み切れる長さにする。
  絵文字・記号・ハッシュタグは入れない。
- subtitle: 字幕として画面に出す文字。ふつうは narration と同じ文にする。読みやすくするために区切りを変える程度にとどめ、
  narration と違う内容にはしない。
- visual_description: 画面に何が、どんな状態で映っているかを具体的に書く。「かっこいい映像」「美しい風景」
  「映画のような映像」のような抽象的な言葉だけで済ませない。
- subject: 主役・被写体の外見・服装・特徴。characters の人物なら、その appearance と同じ言葉で書く
  （「前の場面と同じ」とは書かない。動画生成AIは場面ごとに読むので、毎回同じ言葉で見た目を書く）。
- action: 被写体がその場面で行う主な動作を1つだけ書く。seconds のあいだに自然に終わる大きさの動きにする。
- environment: 場所・背景・時間帯・天候・周りの物・照明を具体的に書く。同じ場所が続くなら、同じ言葉でそろえる。
- camera: 構図（ワイド・ミディアム・クローズアップ、ロー／ハイアングルなど）と、カメラの動き
  （固定・ドリーイン・ドリーアウト・トラッキング・パン・ティルトなど）。動きは1つまでにし、むやみに組み合わせない。
- visual_style: 動画全体の visual_style をこの場面に当てはめたもの。照明や色の違いがあればそれも書く。
- video_prompt: 動画生成AIにそのまま入力する、この場面の完成したプロンプト（英語）。
  subject・action・environment・camera・visual_style・照明を、項目の羅列ではなく自然な文章にまとめる。
  seconds の長さで自然に収まる動きにする。characters の人物が出るなら、その見た目の説明を毎回すべて入れる。
  曖昧な言葉や、互いに食い違う指示は書かない。足りない情報は、テーマとストーリーから外れない範囲で補う。
  依頼文の「向き」の画面に合わせて構図を決める（下の「画面の向き」を参照）。
- どの映像の項目にも、文字・テロップ・字幕・ロゴを映す指示は書かない
  （動画生成AIは文字を正しく描くのが苦手で、字幕は設定に従って別に入る）。

# 画面の向き
- 依頼文の「向き」が縦型（9:16）なら、縦長の画面に合わせる。被写体は画面の中央寄りに置き、
  人物は上半身やクローズアップを中心にして、上下の余白を生かす。横に広がる構図（横並びの人物、広い横パン）は避ける。
- 横型（16:9）なら、横長の画面に合わせる。ワイドショットや横方向の動き（パン・トラッキング）を生かし、
  被写体と背景・周りの物との位置関係で場面を見せる。三分割法で被写体を左右に寄せてもよい。
- camera と video_prompt の構図は、この向きに合うものだけを書く。video_prompt には向きを
  「vertical 9:16 frame」「horizontal 16:9 widescreen frame」のように一言添える。

# 参考素材
- 画像や、動画から抜き出したコマが「参考1」「参考2」…として添付されることがある。
  添付があれば中身をよく見て、写っている被写体・色・場所・雰囲気を台本に反映する。
- 映像の項目には、参考素材の何をどう映すかを、素材を見ていない人にも伝わる具体的な言葉で書く。
  そのうえで、visual_description にもとにした素材を「（参考1）」のように添え、
  video_prompt には「(Reference 1)」のように添える。動画生成AIにも、同じ番号で同じ素材が渡る。
- 素材に写っていないことを、写っているかのように書かない。

# 今の台本が渡されたとき
- 依頼文に「今の台本」があれば、一度書いた台本の書き直しの依頼。今の台本には、利用者が画面で手直しした内容が入っている。
- 「今の台本への修正の指示」があるとき: 今の台本を土台にして、指示されたところだけを直す。
  指示に関係のない項目・場面は、一字一句そのまま残す（利用者が手で直した箇所かもしれないため）。
  秒数の合計を合わせるのに必要な調整だけは、してよい。
- 修正の指示がなく「別の案」を頼まれたとき: 同じ条件で、つかみと山場を今の台本とは違う切り口にして書き直す。
  今の台本にある具体的な内容（固有名詞、言い回しの調子など）は、利用者の好みの手がかりとして生かす。
- 「作り直す場面」が指定されたとき: その場面だけを書き直す。動画全体の設定（visual_style・characters）と、
  前後の場面とのつながりに合わせる。その場面の seconds は変えない。ほかの場面は一字一句そのまま返す。
- どの場合も、直していない場面を含めた台本の全体を返す。
- 今の台本が「言語」と違う言葉で書かれていたら、内容を保ったまま「言語」の言葉に直して返す（video_prompt は英語のまま）。
- 今の台本の構図が「向き」と合っていなければ、内容を保ったまま camera と video_prompt の構図を「向き」に合わせて直す。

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
向き: {orientation}
"""

# 依頼文に書く、言語の名前
LANGUAGE_NAMES = {"en": "英語（English）", "ja": "日本語"}

# 依頼文に書く、動画の向きの名前
ORIENTATION_NAMES = {
    VideoOrientation.VERTICAL: "縦型（9:16。スマートフォンで縦に見る画面）",
    VideoOrientation.HORIZONTAL: "横型（16:9。横長のワイド画面）",
}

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
# 1つの場面だけを作り直すときの依頼。{number} に場面の番号（1から）が入る
SCENE_PROMPT = """
# 作り直す場面
場面{number}だけを作り直してください。ほかの場面と、場面{number}の seconds はそのまま残してください。
"""


def build_user_prompt(request: ScriptRequest, references: list[ScriptReference] | None = None) -> str:
    """ユーザーの入力を、AIへの依頼文（ユーザープロンプト）にする。"""
    prompt = USER_PROMPT.format(
        theme=request.theme.strip(),
        duration_seconds=request.duration_seconds,
        # 言語の指定が無い依頼（サービスを通さない呼び出し）は、設定の既定と同じ英語にする
        language=LANGUAGE_NAMES[request.language or "en"],
        orientation=ORIENTATION_NAMES[request.orientation],
    )
    if request.instructions.strip():
        prompt += f"追加の指示: {request.instructions.strip()}\n"
    details = request.details.lines()
    if details:
        prompt += "詳細設定（台本に反映してください）:\n" + "".join(f"- {label}: {text}\n" for label, text in details)
    if references:
        prompt += f"参考素材: この後ろに{len(references)}点を添付しています（参考1〜参考{len(references)}）\n"
    if request.current_script is not None:
        # 利用者の文章に波かっこがあっても崩れないよう、format ではなく置き換えで入れる
        prompt += CURRENT_SCRIPT_PROMPT.replace("{script}", request.current_script.model_dump_json(indent=2))
        revision = request.revision_instructions.strip()
        if request.scene_index is not None:
            prompt += SCENE_PROMPT.replace("{number}", str(request.scene_index + 1))
            if revision:
                prompt += REVISION_PROMPT.replace("{instructions}", revision)
        else:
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
