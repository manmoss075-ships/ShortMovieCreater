from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

# ビートのIDの形。ファイル名に使うので、これ以外は受け付けない
BEAT_ID_PATTERN = r"^[0-9a-f]{32}$"

# 1小節のマスの数（32分音符で32マス）
STEPS_PER_BAR = 32
MAX_BARS = 4
MAX_TRACKS = 16

# 同梱の音。画面（frontend/src/modules/beat.ts の INSTRUMENTS）と同じ値
Instrument = Literal[
    "kick",
    "kick_punch",
    "kick_boom",
    "kick_acoustic",
    "snare",
    "snare_tight",
    "snare_fat",
    "snare_lofi",
    "clap",
    "hihat_closed",
    "hihat_tight",
    "hihat_soft",
    "hihat_half",
    "hihat_open",
    "tom_low",
    "tom_high",
    "rimshot",
    "crash",
    "bass_808",
    "air_horn",
    "piano",
    "synth",
]

# ジャンル。画面（frontend/src/modules/beat.ts の GENRES）と同じ値
Genre = Literal["boom_bap", "trap", "drill", "reggae", "dancehall"]


class BeatStep(BaseModel):
    """鳴らすマス。音程のある音（808ベース・エアホーン・ピアノ・シンセ）は note に高さを持つ。"""

    note: str | None = Field(
        default=None,
        pattern=r"^[A-G]#?[0-8]$",
        description="音の高さ（C2、A#1 など）。ドラムは null",
    )


class BeatTrack(BaseModel):
    """ビートの1行。1つの音を、どのマスで鳴らすか。"""

    instrument: Instrument = Field(description="鳴らす音")
    volume: float = Field(ge=0, le=1, description="音量。0〜1")
    steps: list[BeatStep | None] = Field(description="マスごとの鳴らし方。鳴らさないマスは null")


class BeatInput(BaseModel):
    """保存するビートの中身。"""

    name: str = Field(min_length=1, max_length=100, description="ビートの名前")
    bpm: int = Field(ge=40, le=240, description="テンポ（1分間の拍の数）")
    bars: int = Field(ge=1, le=MAX_BARS, description="パターンの小節の数")
    genre: Genre | None = Field(default=None, description="選んだジャンル。選んでいない（前に保存した）ビートは null")
    tracks: list[BeatTrack] = Field(max_length=MAX_TRACKS, description="行（音）の並び")

    @model_validator(mode="after")
    def _steps_match_bars(self) -> "BeatInput":
        expected = self.bars * STEPS_PER_BAR
        for number, track in enumerate(self.tracks, start=1):
            if len(track.steps) != expected:
                raise ValueError(f"{number}行目のマスの数が {len(track.steps)} です。{self.bars}小節なら {expected} にしてください")
        return self


class Beat(BeatInput):
    """保存してあるビート。"""

    id: str = Field(description="ビートのID")
    updated_at: datetime = Field(description="最後に保存した日時")


class BeatSummary(BaseModel):
    """保存してあるビートの一覧に出す項目。"""

    id: str
    name: str
    bpm: int
    bars: int
    genre: Genre | None = None
    updated_at: datetime
