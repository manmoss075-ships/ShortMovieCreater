"""台本APIの配線を、AIもAWSも呼ばずに確かめる。"""

import pytest
from fastapi.testclient import TestClient
from langchain_core.runnables import RunnableLambda

from app.agents import script_writer
from app.api_keys import ApiKeyUnavailableError
from app.main import app
from app.schemas.script import Script

client = TestClient(app)


def scene(seconds=5, **changes):
    fields = {
        "seconds": seconds,
        "scene_purpose": "hook",
        "narration": "朝、体が重くないですか？",
        "subtitle": "朝、体が重くないですか？",
        "visual_description": "朝日の差す寝室で、ベッドの上の女性が伸びをしている",
        "subject": "灰色のスウェットを着た30代の女性",
        "action": "両腕を上げて伸びをする",
        "environment": "朝日の差す寝室。白いシーツのベッド",
        "camera": "ミディアムショット、固定",
        "visual_style": "やわらかい自然光、明るい色調",
        "video_prompt": "A woman in her 30s in a grey sweatshirt stretches her arms up on a bed. Medium static shot.",
    }
    return {**fields, **changes}


def script(scenes=None, **changes):
    return {
        "title": "朝5分のストレッチ",
        "theme": "朝のストレッチで体が軽くなる",
        "visual_style": "明るい自然光、リアル",
        "characters": [{"name": "女性", "appearance": "灰色のスウェットを着た30代の女性"}],
        "scenes": [scene()] if scenes is None else scenes,
        **changes,
    }


FAKE_SCRIPT = Script.model_validate(script())


class FakeChatModel:
    """get_chat_model の代わり。受け取った入力を記録し、固定の台本を返す。"""

    def __init__(self):
        self.calls = []
        # 返す台本。テストで差し替えられる
        self.response = FAKE_SCRIPT

    def with_structured_output(self, schema, **kwargs):
        assert schema is Script
        self.structured_output_options = kwargs

        def respond(messages):
            self.calls.append(messages)
            return self.response

        return RunnableLambda(respond)


@pytest.fixture
def fake_model(monkeypatch):
    fake = FakeChatModel()
    providers = []

    def get_chat_model(provider=None):
        providers.append(provider)
        return fake

    monkeypatch.setattr(script_writer, "get_chat_model", get_chat_model)
    fake.providers = providers
    return fake


def test_台本を作って返す(fake_model):
    response = client.post("/api/scripts", json={"theme": "朝のストレッチ", "duration_seconds": 10})

    assert response.status_code == 200
    assert response.json() == FAKE_SCRIPT.model_dump()
    human_message = fake_model.calls[0][1][1]
    assert "朝のストレッチ" in human_message
    assert "10秒" in human_message


def test_システムプロンプトとユーザープロンプトの2つを渡す(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "duration_seconds": 10, "language": "en"})

    (system_role, system_prompt), (user_role, user_prompt) = fake_model.calls[0]
    assert (system_role, system_prompt) == ("system", script_writer.SYSTEM_PROMPT)
    assert user_role == "human"
    assert user_prompt == "次の条件でショート動画の台本を書いてください。\n\nテーマ: 朝のストレッチ\n長さ: 10秒\n言語: 英語（English）\n向き: 縦型（9:16。スマートフォンで縦に見る画面）\n"


def test_テーマに波かっこが入っていてもそのまま渡す(fake_model):
    client.post("/api/scripts", json={"theme": "{duration_seconds} と {x} の話"})

    assert "テーマ: {duration_seconds} と {x} の話\n" in fake_model.calls[0][1][1]


def test_出力形式はJSONSchemaで厳密に強制する(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ"})

    assert fake_model.structured_output_options == {"method": "json_schema", "strict": True}


def test_横型を選ぶと依頼文の向きが横型になる(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "orientation": "horizontal"})

    assert "向き: 横型（16:9。横長のワイド画面）\n" in fake_model.calls[0][1][1]


def test_おかしな向きは422(fake_model):
    response = client.post("/api/scripts", json={"theme": "朝のストレッチ", "orientation": "square"})

    assert response.status_code == 422


def test_追加の指示がAIへの依頼文に入る(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "instructions": "関西弁で"})

    assert "追加の指示: 関西弁で" in fake_model.calls[0][1][1]


def test_追加の指示が無ければ依頼文に項目を出さない(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ"})

    assert "追加の指示" not in fake_model.calls[0][1][1]


def test_詳細設定は書いた項目だけを決まった順に依頼文に入れる(fake_model):
    client.post(
        "/api/scripts",
        json={"theme": "朝のストレッチ", "details": {"ending": "保存を促す", "characters": "30代の女性トレーナー", "tone": "  "}},
    )

    prompt = fake_model.calls[0][1][1]
    assert "詳細設定（台本に反映してください）:\n- 登場人物: 30代の女性トレーナー\n- 終わり方: 保存を促す\n" in prompt
    assert "口調" not in prompt


def test_詳細設定が無ければ依頼文に項目を出さない(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "details": {}})

    assert "詳細設定" not in fake_model.calls[0][1][1]


def test_詳細設定の項目が長すぎれば422(fake_model):
    response = client.post("/api/scripts", json={"theme": "朝のストレッチ", "details": {"setting": "あ" * 301}})

    assert response.status_code == 422


CURRENT_SCRIPT = script(
    title="手で直した{タイトル}",
    scenes=[scene(4, narration="手で直したナレーション", video_prompt="手で直した映像")],
)


def test_今の台本と修正の指示がAIへの依頼文に入る(fake_model):
    response = client.post(
        "/api/scripts",
        json={"theme": "朝のストレッチ", "current_script": CURRENT_SCRIPT, "revision_instructions": "つかみを{強く}"},
    )

    assert response.status_code == 200
    human_message = fake_model.calls[0][1][1]
    assert "# 今の台本\n" in human_message
    assert '"title": "手で直した{タイトル}"' in human_message
    assert '"narration": "手で直したナレーション"' in human_message
    assert human_message.endswith("# 今の台本への修正の指示\nつかみを{強く}\n")


def test_今の台本だけなら別の案を頼む(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "current_script": CURRENT_SCRIPT})

    human_message = fake_model.calls[0][1][1]
    assert '"video_prompt": "手で直した映像"' in human_message
    assert "今の台本への修正の指示" not in human_message
    assert human_message.endswith("今の台本とは別の案を、同じ条件で書いてください。\n")


def test_新しく作るときは今の台本の項目を出さない(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "revision_instructions": "無視される"})

    assert "今の台本" not in fake_model.calls[0][1][1]


def test_今の台本が形式に合わなければ422(fake_model):
    response = client.post(
        "/api/scripts", json={"theme": "朝のストレッチ", "current_script": script(scenes=[])}
    )

    assert response.status_code == 422
    assert fake_model.calls == []


def test_リクエストで指定したプロバイダーがモデル選択に渡る(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "provider": "gemini"})

    assert fake_model.providers == ["gemini"]


def test_長さを選ばなければ動画にできる上限の15秒(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ"})

    assert "長さ: 15秒" in fake_model.calls[0][1][1]


def test_動画にできない長さの台本は422(fake_model):
    response = client.post("/api/scripts", json={"theme": "朝のストレッチ", "duration_seconds": 16})

    assert response.status_code == 422
    assert fake_model.calls == []


def test_テーマが空なら422(fake_model):
    response = client.post("/api/scripts", json={"theme": ""})

    assert response.status_code == 422
    assert fake_model.calls == []


def test_未対応のプロバイダーは422(fake_model):
    response = client.post("/api/scripts", json={"theme": "朝のストレッチ", "provider": "unknown"})

    assert response.status_code == 422


def test_APIキーを取得できなければ503(monkeypatch):
    def get_chat_model(provider=None):
        raise ApiKeyUnavailableError("openai のAPIキーを取得できません")

    monkeypatch.setattr(script_writer, "get_chat_model", get_chat_model)

    response = client.post("/api/scripts", json={"theme": "朝のストレッチ"})

    assert response.status_code == 503
    assert "APIキー" in response.json()["detail"]


THREE_SCENES = script(
    scenes=[
        scene(3, narration="1つ目", scene_purpose="hook"),
        scene(5, narration="2つ目", scene_purpose="development"),
        scene(7, narration="3つ目", scene_purpose="ending"),
    ]
)


def test_場面だけを作り直すと_その場面だけを入れ替え_秒数とほかは今のまま(fake_model):
    # AIは、ほかの場面や全体の設定、秒数まで変えて返してきたとする
    rewritten = Script.model_validate(
        script(
            title="AIが変えたタイトル",
            scenes=[
                scene(4, narration="AIが変えた1つ目"),
                scene(2, narration="新しい2つ目", camera="ドリーイン", scene_purpose="climax"),
                scene(9, narration="AIが変えた3つ目"),
            ],
        )
    )
    fake_model.response = rewritten

    response = client.post(
        "/api/scripts",
        json={"theme": "朝のストレッチ", "current_script": THREE_SCENES, "scene_index": 1, "revision_instructions": "もっと動きを"},
    )

    assert response.status_code == 200
    result = response.json()
    assert result["title"] == "朝5分のストレッチ"
    assert [s["narration"] for s in result["scenes"]] == ["1つ目", "新しい2つ目", "3つ目"]
    assert [s["seconds"] for s in result["scenes"]] == [3, 5, 7]
    assert (result["scenes"][1]["camera"], result["scenes"][1]["scene_purpose"]) == ("ドリーイン", "climax")
    human_message = fake_model.calls[0][1][1]
    assert "# 作り直す場面\n場面2だけを作り直してください。" in human_message
    assert human_message.endswith("# 今の台本への修正の指示\nもっと動きを\n")


def test_場面だけを作り直す指示が無ければ_場面の番号だけを頼む(fake_model):
    client.post("/api/scripts", json={"theme": "朝のストレッチ", "current_script": THREE_SCENES, "scene_index": 0})

    human_message = fake_model.calls[0][1][1]
    assert human_message.endswith("場面1だけを作り直してください。ほかの場面と、場面1の seconds はそのまま残してください。\n")
    assert "別の案" not in human_message


@pytest.mark.parametrize(
    ("body", "message"),
    [
        ({"theme": "朝のストレッチ", "scene_index": 0}, "今の台本（current_script）を付けてください"),
        ({"theme": "朝のストレッチ", "current_script": THREE_SCENES, "scene_index": 3}, "場面4はありません"),
    ],
)
def test_作り直す場面がおかしければ422(fake_model, body, message):
    response = client.post("/api/scripts", json=body)

    assert response.status_code == 422
    assert message in response.text
    assert fake_model.calls == []
