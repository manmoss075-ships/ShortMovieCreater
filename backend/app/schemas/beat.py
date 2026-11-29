from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.asset import ASSET_ID_PATTERN

# ビートのIDの形。ファイル名に使うので、これ以外は受け付けない
BEAT_ID_PATTERN = r"^[0-9a-f]{32}$"

# 1小節のマスの数（32分音符で32マス）。1マスは1拍の1/8
STEPS_PER_BAR = 32
STEPS_PER_BEAT = 8
# 1つのパターンの小節の数と、行（音）の数の上限
MAX_BARS = 4
MAX_ROWS = 16
# パターン・Timeline の Track・1つの Track に置ける Clip の数の上限
MAX_PATTERNS = 32
MAX_TRACKS = 16
MAX_CLIPS_PER_TRACK = 256
# Timeline 全体の長さの上限（秒）。画面の書き出しの上限（frontend/src/modules/beat.ts の MAX_EXPORT_SECONDS）と同じ
MAX_TIMELINE_SECONDS = 180

# パターン・Track・Clip のID。画面が決めて付ける。ほかから指すのに使うだけなので、短い英数字にする
PART_ID_PATTERN = r"^[A-Za-z0-9_-]{1,64}$"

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


class BeatRow(BaseModel):
    """パターンの1行。1つの音を、どのマスで鳴らすか。"""

    instrument: Instrument = Field(description="鳴らす音")
    volume: float = Field(ge=0, le=1, description="音量。0〜1")
    steps: list[BeatStep | None] = Field(description="マスごとの鳴らし方。鳴らさないマスは null")


class BeatPattern(BaseModel):
    """打ち込みのパターン。Timeline の Clip から pattern_id で指して置く。"""

    id: str = Field(pattern=PART_ID_PATTERN, description="パターンのID")
    name: str = Field(min_length=1, max_length=100, description="パターンの名前")
    bars: int = Field(ge=1, le=MAX_BARS, description="パターンの小節の数")
    rows: list[BeatRow] = Field(max_length=MAX_ROWS, description="行（音）の並び")

    @model_validator(mode="after")
    def _steps_match_bars(self) -> "BeatPattern":
        expected = self.bars * STEPS_PER_BAR
        for number, row in enumerate(self.rows, start=1):
            if len(row.steps) != expected:
                raise ValueError(
                    f"パターン「{self.name}」の{number}行目のマスの数が {len(row.steps)} です。{self.bars}小節なら {expected} にしてください"
                )
        return self


class BeatClip(BaseModel):
    """Timeline の Track の上に置いたもの。パターン（pattern_id）か音声の素材（asset_id）のどちらか1つを指す。"""

    id: str = Field(pattern=PART_ID_PATTERN, description="Clip のID")
    start_step: int = Field(ge=0, description="置いた位置。Timeline の頭からのマス（32分音符）の数")
    length_steps: int = Field(ge=1, description="長さ（マスの数）。パターンより長ければ、パターンを繰り返す")
    pattern_id: str | None = Field(default=None, description="置いたパターンのID。音声の Clip は null")
    asset_id: str | None = Field(default=None, pattern=ASSET_ID_PATTERN, description="置いた音声の素材のID。パターンの Clip は null")
    offset_seconds: float = Field(default=0, ge=0, description="音声の何秒目から使うか。パターンの Clip は 0")

    @model_validator(mode="after")
    def _one_source(self) -> "BeatClip":
        if (self.pattern_id is None) == (self.asset_id is None):
            raise ValueError("Clip には pattern_id と asset_id のどちらか一方だけを付けてください")
        if self.pattern_id is not None and self.offset_seconds != 0:
            raise ValueError("パターンの Clip の offset_seconds は 0 にしてください")
        return self

    @property
    def end_step(self) -> int:
        return self.start_step + self.length_steps


class BeatTrack(BaseModel):
    """Timeline の Track（Drums・Melody・Bass など）。Clip を横に並べる。"""

    id: str = Field(pattern=PART_ID_PATTERN, description="Track のID")
    name: str = Field(min_length=1, max_length=100, description="Track の名前（Drums・Melody・Bass など）")
    volume: float = Field(default=1, ge=0, le=1, description="音量。0〜1")
    muted: bool = Field(default=False, description="鳴らさない")
    solo: bool = Field(default=False, description="ソロ。どれかの Track がソロなら、ソロの Track だけを鳴らす")
    clips: list[BeatClip] = Field(default_factory=list, max_length=MAX_CLIPS_PER_TRACK, description="置いた Clip")


def steps_to_seconds(steps: int, bpm: int) -> float:
    """マスの数を、そのテンポでの秒数にする。"""
    return steps * 60 / bpm / STEPS_PER_BEAT


class BeatInput(BaseModel):
    """保存するビートの中身。パターンを作り、Timeline の Track の上に Clip として並べる。"""

    name: str = Field(min_length=1, max_length=100, description="ビートの名前")
    bpm: int = Field(ge=40, le=240, description="テンポ（1分間の拍の数）")
    genre: Genre | None = Field(default=None, description="選んだジャンル。選んでいない（前に保存した）ビートは null")
    patterns: list[BeatPattern] = Field(max_length=MAX_PATTERNS, description="パターンの一覧")
    tracks: list[BeatTrack] = Field(max_length=MAX_TRACKS, description="Timeline の Track の一覧")

    @model_validator(mode="after")
    def _consistent(self) -> "BeatInput":
        _check_unique("パターン", [pattern.id for pattern in self.patterns])
        _check_unique("Track", [track.id for track in self.tracks])
        _check_unique("Clip", [clip.id for track in self.tracks for clip in track.clips])
        pattern_ids = {pattern.id for pattern in self.patterns}
        for track in self.tracks:
            for clip in track.clips:
                if clip.pattern_id is not None and clip.pattern_id not in pattern_ids:
                    raise ValueError(f"Track「{track.name}」の Clip {clip.id} が指すパターン {clip.pattern_id} がありません")
        seconds = steps_to_seconds(self.length_steps, self.bpm)
        if seconds > MAX_TIMELINE_SECONDS:
            raise ValueError(
                f"Timeline の長さが {seconds:.1f} 秒です。{MAX_TIMELINE_SECONDS} 秒までにしてください（Clip を短くするか、減らしてください）"
            )
        return self

    @property
    def length_steps(self) -> int:
        """Timeline 全体の長さ（マスの数）。いちばん後ろの Clip の終わり。Clip が無ければ 0。"""
        return max((clip.end_step for track in self.tracks for clip in track.clips), default=0)

    def asset_ids(self) -> list[str]:
        """音声の Clip が指す素材のID（重なりなし、並び順のまま）。"""
        ids = [clip.asset_id for track in self.tracks for clip in track.clips if clip.asset_id is not None]
        return list(dict.fromkeys(ids))


def _check_unique(what: str, ids: list[str]) -> None:
    seen: set[str] = set()
    for item in ids:
        if item in seen:
            raise ValueError(f"{what}のID {item} が重なっています")
        seen.add(item)


class Beat(BeatInput):
    """保存してあるビート。"""

    id: str = Field(description="ビートのID")
    updated_at: datetime = Field(description="最後に保存した日時")


class BeatSummary(BaseModel):
    """保存してあるビートの一覧に出す項目。"""

    id: str
    name: str
    bpm: int
    genre: Genre | None = None
    length_steps: int = Field(description="Timeline 全体の長さ（マスの数）")
    seconds: float = Field(description="Timeline 全体の長さ（秒）")
    pattern_count: int = Field(description="パターンの数")
    track_count: int = Field(description="Track の数")
    updated_at: datetime
