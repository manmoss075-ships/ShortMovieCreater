from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.config import Provider
from app.schemas.app_settings import ScriptLanguage
from app.schemas.asset import Asset
from app.schemas.job import REQUEST_ID_PATTERN, JobStatus
from app.schemas.script import Script

# ナレーション全体の長さの上限（秒）。Movie の動画にも重ねられるよう、AI動画の長さより長くしてある
MAX_NARRATION_SECONDS = 180
# 1つのナレーションの行の数の上限。行ごとに音声合成モデルを呼ぶので、料金と時間が行の数だけ増える
MAX_NARRATION_LINES = 40


# NarrationLine と NarrationScript は、AIに渡す出力形式（JSON Schema）としても使う。
# schemas/script.py の Script と同じく、OpenAI・Gemini の両方が強制できる書き方だけを使うこと
# （全項目を必須にする、数値の範囲は ge / le、項目の説明はAIへの指示になるので必ず書く）。


class NarrationLine(BaseModel):
    """ナレーションの1行。start_seconds 秒目から読み始める。"""

    model_config = ConfigDict(extra="forbid")

    start_seconds: float = Field(ge=0, le=MAX_NARRATION_SECONDS, description="この行を読み始める時刻（秒。動画の頭から）")
    text: str = Field(description="読み上げる文章。この文章がそのまま音声になる")
    delivery: str = Field(
        description="この行の読み方の指示（英語）。調子・感情・速さ・間など。例: excited and fast, with a short pause at the end"
    )


class NarrationScript(BaseModel):
    """ナレーションの台本。読み上げる行を時刻の順に並べたもの。"""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(description="ナレーションのタイトル。音声の素材の名前になる")
    voice_style: str = Field(
        description="ナレーション全体の声の調子の指示（英語）。話し手の人物像・トーン・速さ。例: a calm, warm documentary narrator"
    )
    lines: list[NarrationLine] = Field(
        min_length=1, max_length=MAX_NARRATION_LINES, description="読み上げる行の一覧。start_seconds の早い順"
    )


class NarrationScriptRequest(BaseModel):
    """ナレーションの台本の作成依頼。テーマか、もとにする台本（scenario）のどちらかが要る。"""

    theme: str = Field(default="", max_length=500, description="ナレーションのテーマ")
    duration_seconds: int = Field(
        default=15, ge=3, le=MAX_NARRATION_SECONDS, description="ナレーション全体の長さ（秒）。scenario があればその長さを使う"
    )
    instructions: str = Field(default="", max_length=1000, description="追加の指示（口調、入れたい内容など）")
    scenario: Script | None = Field(
        default=None,
        description="もとにする台本（Scenario で保存したもの）。あれば、場面の時刻とナレーションに合わせて書く",
    )
    provider: Provider | None = Field(default=None, description="使うAIプロバイダー。省略時は設定の既定値")
    language: ScriptLanguage | None = Field(default=None, description="ナレーションの言語。省略時は設定の値")

    @model_validator(mode="after")
    def check_source(self) -> "NarrationScriptRequest":
        if not self.theme.strip() and self.scenario is None:
            raise ValueError("テーマを入れるか、もとにする台本を選んでください")
        return self


class NarrationVoice(StrEnum):
    """ナレーションの声（Gemini の音声合成の声）。値は Gemini の声の名前の小文字。"""

    KORE = "kore"  # 女性・落ち着いた
    AOEDE = "aoede"  # 女性・軽やか
    LEDA = "leda"  # 女性・若々しい
    ZEPHYR = "zephyr"  # 女性・明るい
    CHARON = "charon"  # 男性・語りかける
    ORUS = "orus"  # 男性・落ち着いた
    PUCK = "puck"  # 男性・元気
    FENRIR = "fenrir"  # 男性・熱っぽい

    @property
    def gemini_name(self) -> str:
        """Gemini に渡す声の名前（Kore など）。"""
        return self.value.capitalize()


class NarrationRequest(BaseModel):
    """ナレーションの音声の作成依頼。できた音声は音声の素材として保存する。"""

    script: NarrationScript = Field(description="読み上げるナレーションの台本（画面で手直しした内容を含む）")
    voice: NarrationVoice = Field(default=NarrationVoice.KORE, description="声")
    request_id: str | None = Field(
        default=None,
        pattern=REQUEST_ID_PATTERN,
        description="画面が付ける、この依頼の番号。できた音声の情報にも残し、あとから結果を受け取れるようにする",
    )

    @model_validator(mode="after")
    def check_lines(self) -> "NarrationRequest":
        if any(not line.text.strip() for line in self.script.lines):
            raise ValueError("読み上げる文章が空の行があります")
        return self


class NarrationJob(BaseModel):
    """ナレーションの音声を作るジョブ。行ごとに音声合成モデルを呼ぶので時間がかかる。依頼にはこれをすぐ返し、裏で進める。"""

    id: str = Field(description="ジョブのID")
    kind: Literal["narration"] = Field(
        default="narration", description="ジョブの種類。タスクの一覧で、ほかの種類のジョブと見分ける"
    )
    status: JobStatus = Field(description="状態")
    title: str = Field(description="ナレーションのタイトル")
    voice: NarrationVoice = Field(description="声")
    line_count: int = Field(description="読み上げる行の数")
    created_at: datetime = Field(description="依頼を受けた日時")
    elapsed_seconds: int = Field(description="依頼からの経過秒数。終わったジョブは、かかった秒数")
    asset: Asset | None = Field(default=None, description="できた音声の素材。終わるまでは null")
    error: str | None = Field(default=None, description="失敗の理由。失敗していなければ null")
