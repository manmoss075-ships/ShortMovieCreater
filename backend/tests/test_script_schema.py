"""台本のスキーマが、AIに出力形式を強制できる書き方になっているか確かめる。

OpenAI の Structured Outputs（strict）は、次を満たさないスキーマをエラーにする。
  - すべてのオブジェクトが additionalProperties: false
  - すべての項目が required に入っている
  - 対応していないキーワードを使っていない
"""

import pytest
from pydantic import ValidationError

from app.schemas.narration import NarrationScript
from app.schemas.script import Script

# OpenAI の strict が受け付けない、または Gemini が黙って無視するキーワード
UNENFORCEABLE = {
    "allOf", "not", "if", "then", "else", "dependentRequired", "dependentSchemas",
    "minLength", "maxLength", "exclusiveMinimum", "exclusiveMaximum", "uniqueItems", "default",
}  # fmt: skip


def objects_in(schema: dict):
    """スキーマに含まれるオブジェクト定義をすべて返す。"""
    if schema.get("type") == "object":
        yield schema
    for child in (*schema.get("$defs", {}).values(), *schema.get("properties", {}).values()):
        yield from objects_in(child)
    if "items" in schema:
        yield from objects_in(schema["items"])


def keywords_in(node) -> set[str]:
    if isinstance(node, dict):
        found = set(node)
        for key, value in node.items():
            # properties と $defs の直下のキーは項目名なので、キーワードとして数えない
            children = value.values() if key in ("properties", "$defs") else [value]
            for child in children:
                found |= keywords_in(child)
        return found
    if isinstance(node, list):
        return set().union(*map(keywords_in, node)) if node else set()
    return set()


def test_すべてのオブジェクトが定義外の項目を禁止している():
    objects = list(objects_in(Script.model_json_schema()))

    assert len(objects) == 3  # Script と Character と Scene
    assert all(obj["additionalProperties"] is False for obj in objects)


def test_すべての項目が必須になっている():
    for obj in objects_in(Script.model_json_schema()):
        assert sorted(obj["required"]) == sorted(obj["properties"]), obj["title"]


def test_強制できないキーワードを使っていない():
    assert keywords_in(Script.model_json_schema()) & UNENFORCEABLE == set()


def test_すべての項目に説明がある():
    for obj in objects_in(Script.model_json_schema()):
        for name, prop in obj["properties"].items():
            assert prop.get("description"), f"{obj['title']}.{name}"


SCENE = {
    "seconds": 5,
    "scene_purpose": "hook",
    "narration": "a",
    "subtitle": "a",
    "visual_description": "b",
    "subject": "c",
    "action": "d",
    "environment": "e",
    "camera": "f",
    "visual_style": "g",
    "video_prompt": "h",
}
SCRIPT = {"title": "t", "theme": "u", "visual_style": "v", "characters": [], "scenes": [SCENE]}


def test_形式どおりの台本は受け取れる():
    script = Script.model_validate({**SCRIPT, "characters": [{"name": "主人公", "appearance": "黒いパーカーの男性"}]})

    assert script.characters[0].name == "主人公"
    assert script.total_seconds == 5


@pytest.mark.parametrize(
    "broken",
    [
        {**SCRIPT, "scenes": []},
        {**SCRIPT, "scenes": [{**SCENE, "seconds": 0}]},
        {**SCRIPT, "scenes": [{key: value for key, value in SCENE.items() if key != "video_prompt"}]},
        {**SCRIPT, "scenes": [{**SCENE, "extra": 1}]},
        {**SCRIPT, "scenes": [{**SCENE, "scene_purpose": "outro"}]},
        {key: value for key, value in SCRIPT.items() if key != "title"},
        {key: value for key, value in SCRIPT.items() if key != "characters"},
        {**SCRIPT, "characters": [{"name": "主人公"}]},
        # 前の形（映像の説明が visual の1つだけ）
        {"title": "t", "scenes": [{"narration": "a", "visual": "b", "seconds": 5}]},
    ],
)
def test_形式に合わない応答は受け取った側でも弾く(broken):
    with pytest.raises(ValidationError):
        Script.model_validate(broken)


def test_ナレーションの台本も出力形式を強制できる書き方になっている():
    schema = NarrationScript.model_json_schema()
    objects = list(objects_in(schema))

    assert len(objects) == 2  # NarrationScript と NarrationLine
    for obj in objects:
        assert obj["additionalProperties"] is False, obj["title"]
        assert sorted(obj["required"]) == sorted(obj["properties"]), obj["title"]
    assert keywords_in(schema) & UNENFORCEABLE == set()
