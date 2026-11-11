"""台本を作るエージェント。

今は「台本を書く」1工程だけ。見直しや書き直しの工程を足すときは、
ノードを追加して add_edge でつなぐ。
"""

from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from app.llm import get_chat_model
from app.schemas.script import Script, ScriptRequest

SYSTEM_PROMPT = """\
あなたはInstagram向けショート動画の台本作家です。
与えられたテーマで、指定された長さに収まる台本を日本語で書いてください。

- 最初の場面で視聴者の関心をつかむ
- 1場面は短く、ナレーションは話し言葉にする
- 全場面の秒数の合計を、指定された長さに合わせる
"""


class ScriptWriterState(TypedDict, total=False):
    request: ScriptRequest
    script: Script


def write_script(state: ScriptWriterState) -> ScriptWriterState:
    request = state["request"]
    model = get_chat_model(request.provider).with_structured_output(Script)
    script = model.invoke(
        [
            ("system", SYSTEM_PROMPT),
            ("human", f"テーマ: {request.theme}\n長さ: {request.duration_seconds}秒"),
        ]
    )
    return {"script": script}


def build_script_writer():
    graph = StateGraph(ScriptWriterState)
    graph.add_node("write_script", write_script)
    graph.add_edge(START, "write_script")
    graph.add_edge("write_script", END)
    return graph.compile()


script_writer = build_script_writer()
