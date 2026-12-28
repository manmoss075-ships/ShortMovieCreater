from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.config import Provider
from app.schemas.app_settings import ScriptLanguage
from app.schemas.asset import ASSET_ID_PATTERN, MAX_ASSETS
from app.schemas.orientation import VideoOrientation


# Scene と Script は、AIに渡す出力形式（JSON Schema）としても使う。
# OpenAI・Gemini の両方が強制できる書き方だけを使うこと:
#   - 全項目を必須にする（既定値を付けない）。無くてもよい項目は `str | None` と書く
#   - 数値の範囲は ge / le、配列の件数は min_length / max_length（gt / lt や文字数の制限は
#     Gemini 側で無視される）
#   - 項目の説明（description）はAIへの指示になるので必ず書く
# 守れているかは tests/test_script_schema.py が確かめる。


# 場面が動画全体の中で担う役割。並び順や、全部を使うかは内容に合わせて選ぶ
ScenePurpose = Literal["hook", "introduction", "development", "climax", "ending"]


class Character(BaseModel):
    """複数の場面に出る人物（や、見た目をそろえたい物）の共通の設定。"""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(description="台本の中での呼び名（例: 主人公、店主）。場面の subject からこの名前で指す")
    appearance: str = Field(
        description="見た目の固定の説明。年齢感・体格・髪型・服装・持ち物など、どの場面でも変わらない特徴を具体的に書く"
    )


class Scene(BaseModel):
    """台本の1場面。動画生成AIが1カットとして作れるよう、映像の中身まで決めておく。"""

    # 定義にない項目を禁止する（JSON Schema の additionalProperties: false）
    model_config = ConfigDict(extra="forbid")

    seconds: float = Field(ge=1, description="この場面の長さ（秒）")
    scene_purpose: ScenePurpose = Field(
        description="この場面の役割。hook（興味を引く）・introduction（テーマや状況を示す）・development（展開する）・"
        "climax（いちばん印象的な山場）・ending（締めと余韻）"
    )
    narration: str = Field(description="ナレーターが読み上げる文章")
    subtitle: str = Field(description="字幕ありの動画で、この場面のあいだ画面に出す文字。ふつうは narration と同じ文")
    visual_description: str = Field(description="この場面の映像全体の具体的な描写。画面に何がどんな状態で映っているか")
    subject: str = Field(description="主役・被写体。外見・服装・特徴など、映像の中で見分けられる情報")
    action: str = Field(description="被写体がこの場面で行う、1つの主な動作")
    environment: str = Field(description="場所・背景・時間帯・天候・周りの物・照明")
    camera: str = Field(description="構図とカメラの動き（例: ローアングルからのゆっくりしたドリーイン）。動きは1つまで")
    visual_style: str = Field(description="この場面の映像の雰囲気・画風・照明・色調。動画全体の visual_style とそろえる")
    video_prompt: str = Field(
        description="動画生成AIにそのまま渡す、この場面の完成したプロンプト（英語）。被写体・動作・環境・カメラ・"
        "スタイル・照明を、場面の長さに合った動きで、自然な文章にまとめる"
    )


class Script(BaseModel):
    """ショート動画の台本。動画全体で共有する設定と、場面の一覧。"""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(description="動画のタイトル")
    theme: str = Field(description="動画全体のテーマ。伝えたいことを1文で")
    visual_style: str = Field(
        description="動画全体の映像のスタイル（画風・リアルさ・照明・色調・質感・時代背景・世界観）。各場面はこれにそろえる"
    )
    characters: list[Character] = Field(
        description="複数の場面に出る人物などの共通の設定。いなければ空。場面をまたいで見た目を変えない"
    )
    scenes: list[Scene] = Field(min_length=1, description="場面の一覧。再生順")

    @property
    def total_seconds(self) -> float:
        """全場面の長さの合計（秒）。"""
        return sum(scene.seconds for scene in self.scenes)


# 詳細設定の1項目の長さの上限
MAX_DETAIL_LENGTH = 300


class ScriptDetails(BaseModel):
    """台本の詳細設定（任意）。どれも空でよく、書いたものだけを台本を作るAIに渡す。"""

    characters: str = Field(default="", max_length=MAX_DETAIL_LENGTH, description="登場人物")
    setting: str = Field(default="", max_length=MAX_DETAIL_LENGTH, description="背景（場所・時間帯など）")
    tone: str = Field(default="", max_length=MAX_DETAIL_LENGTH, description="口調")
    visual_style: str = Field(default="", max_length=MAX_DETAIL_LENGTH, description="映像の見た目")
    opening: str = Field(default="", max_length=MAX_DETAIL_LENGTH, description="始まり")
    ending: str = Field(default="", max_length=MAX_DETAIL_LENGTH, description="終わり方")

    def lines(self) -> list[tuple[str, str]]:
        """書いてある項目の (名前, 内容) を、決まった順に返す。"""
        labels = {
            "characters": "登場人物",
            "setting": "背景",
            "tone": "口調",
            "visual_style": "映像の見た目",
            "opening": "始まり",
            "ending": "終わり方",
        }
        return [(label, getattr(self, name).strip()) for name, label in labels.items() if getattr(self, name).strip()]


class ScriptRequest(BaseModel):
    """台本の作成依頼。current_script を付けると、その台本の書き直しの依頼になる。"""

    theme: str = Field(min_length=1, max_length=500, description="動画のテーマ")
    # 上限は、動画生成モデルが1回で作れる長さ（schemas/video.py の MAX_VIDEO_SECONDS）に合わせている。
    # これより長い台本は書けても動画にできない
    duration_seconds: int = Field(default=15, ge=5, le=15, description="動画全体の長さ（秒）")
    orientation: VideoOrientation = Field(
        default=VideoOrientation.VERTICAL, description="動画の向き。場面の構図をこの向きの画面に合わせて書かせる"
    )
    instructions: str = Field(default="", max_length=1000, description="台本への追加の指示（口調、入れたい内容など）")
    details: ScriptDetails = Field(default_factory=ScriptDetails, description="詳細設定（登場人物・背景・口調など）")
    provider: Provider | None = Field(default=None, description="使うAIプロバイダー。省略時は設定の既定値")
    language: ScriptLanguage | None = Field(default=None, description="台本を書く言語。省略時は設定の値")
    current_script: Script | None = Field(
        default=None,
        description="書き直してもらう今の台本（画面で手直しした内容を含む）。新しく作るときは null",
    )
    revision_instructions: str = Field(
        default="",
        max_length=1000,
        description="今の台本をどう直すかの指示。current_script があって空なら、同じ条件で別の案を作る",
    )
    scene_index: int | None = Field(
        default=None,
        ge=0,
        description="場面だけを作り直すときの、その場面の位置（0から）。current_script が要る。ほかの場面と秒数はそのまま残す",
    )
    asset_ids: list[Annotated[str, Field(pattern=ASSET_ID_PATTERN)]] = Field(
        default_factory=list,
        max_length=MAX_ASSETS,
        description="参考にする素材（画像・動画）のID。並び順が「参考1」「参考2」…の番号になる",
    )

    @model_validator(mode="after")
    def check_scene_index(self) -> "ScriptRequest":
        if self.scene_index is None:
            return self
        if self.current_script is None:
            raise ValueError("場面だけを作り直すときは、今の台本（current_script）を付けてください")
        if self.scene_index >= len(self.current_script.scenes):
            raise ValueError(f"場面{self.scene_index + 1}はありません（今の台本は{len(self.current_script.scenes)}場面）")
        return self
