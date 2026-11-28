"""ビートを作る画面に同梱する音（frontend/public/beat-samples/*.wav）を合成して書き出す。

他人の音源を使わず、ここで音を一から合成するので、配布しても権利の心配がない。
音を作り直したいときだけ実行する（できた WAV はコミットしてあるので、ふだんは実行しなくてよい）。

    docker run --rm -v "$PWD:/work" -w /work python:3.13-slim \\
        python backend/tools/make_beat_samples.py frontend/public/beat-samples

標準ライブラリだけで動く。
"""

import math
import random
import struct
import sys
import wave
from pathlib import Path

RATE = 44100
# 書き出す音の最大の大きさ（-1dB）。音どうしのバランスは画面の音量で取る
PEAK = 0.89

# 音程のある音を、どの高さで作るか。画面（frontend/src/modules/beat.ts の INSTRUMENTS）の root と合わせる
BASS_808_HZ = 65.406  # C2
AIR_HORN_HZ = 523.251  # C5
PIANO_HZ = 261.626  # C4
SYNTH_HZ = 261.626  # C4


def seconds(length: float) -> range:
    return range(int(length * RATE))


def noise(length: float, seed: int) -> list[float]:
    rng = random.Random(seed)
    return [rng.uniform(-1.0, 1.0) for _ in seconds(length)]


def biquad(samples: list[float], kind: str, freq: float, q: float) -> list[float]:
    """2次のフィルター（RBJ の式）。kind は lowpass / highpass / bandpass。"""
    w = 2 * math.pi * freq / RATE
    alpha = math.sin(w) / (2 * q)
    cos = math.cos(w)
    if kind == "lowpass":
        b = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
    elif kind == "highpass":
        b = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
    else:
        b = [alpha, 0.0, -alpha]
    a = [1 + alpha, -2 * cos, 1 - alpha]
    b = [x / a[0] for x in b]
    a1, a2 = a[1] / a[0], a[2] / a[0]
    out = []
    x1 = x2 = y1 = y2 = 0.0
    for x in samples:
        y = b[0] * x + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, x, y1, y
        out.append(y)
    return out


def normalize(samples: list[float]) -> list[float]:
    """最大の大きさを PEAK にそろえ、最後の 5ms を絞ってプツッと鳴らないようにする。"""
    peak = max(abs(x) for x in samples) or 1.0
    out = [x * PEAK / peak for x in samples]
    fade = int(0.005 * RATE)
    for i in range(fade):
        out[-1 - i] *= i / fade
    return out


def kick_drum(length: float, low: float, sweep: float, sweep_tau: float, decay: float, click_gain: float, drive: float, seed: int) -> list[float]:
    """キックの作り方。高い音（low + sweep）から low へ一気に下がるサイン波に、叩いた瞬間のカチッという音を足す。"""
    out = []
    phase = 0.0
    click = biquad(noise(0.004, seed=seed), "highpass", 3000, 0.7)
    for i in seconds(length):
        t = i / RATE
        freq = low + sweep * math.exp(-t / sweep_tau)
        phase += 2 * math.pi * freq / RATE
        attack = min(1.0, t / 0.001)
        body = math.sin(phase) * math.exp(-t / decay) * attack
        tick = click[i] * click_gain if i < len(click) else 0.0
        out.append(math.tanh(drive * (body + tick)))
    return normalize(out)


def kick() -> list[float]:
    """キック（標準）。"""
    return kick_drum(0.6, low=45, sweep=115, sweep_tau=0.035, decay=0.2, click_gain=0.35, drive=1.6, seed=1)


def kick_punch() -> list[float]:
    """キック（パンチ）。高めから速く下げて短く切り、強く歪ませた、アタックの立つ音。"""
    return kick_drum(0.35, low=58, sweep=220, sweep_tau=0.018, decay=0.09, click_gain=0.7, drive=3.0, seed=11)


def kick_boom() -> list[float]:
    """キック（ブーム）。低いところで長く伸びる、808 らしい重い音。"""
    return kick_drum(1.3, low=42, sweep=90, sweep_tau=0.05, decay=0.55, click_gain=0.2, drive=1.8, seed=12)


def kick_acoustic() -> list[float]:
    """キック（生ドラム）。短い胴鳴りに、ビーターが皮を叩くパタッという雑音を足す。"""
    beater = biquad(noise(0.05, seed=13), "lowpass", 4000, 0.7)
    beater = biquad(beater, "highpass", 600, 0.7)
    out = []
    phase = 0.0
    for i in seconds(0.45):
        t = i / RATE
        freq = 55 + 70 * math.exp(-t / 0.012)
        phase += 2 * math.pi * freq / RATE
        attack = min(1.0, t / 0.001)
        body = (math.sin(phase) + 0.3 * math.sin(1.6 * phase)) * math.exp(-t / 0.13) * attack
        tick = beater[i] * 0.8 * math.exp(-t / 0.01) if i < len(beater) else 0.0
        out.append(math.tanh(1.4 * (body + tick)))
    return normalize(out)


def snare_drum(
    length: float, tones: tuple[float, float], tone_decay: float, rattle_band: tuple[float, float], rattle_decay: float, seed: int
) -> list[float]:
    """スネアの作り方。胴鳴りの2つの音（tones）と、響き線のシャーという雑音（rattle_band の間だけ残す）を混ぜる。"""
    rattle = biquad(noise(length, seed=seed), "highpass", rattle_band[0], 0.7)
    rattle = biquad(rattle, "lowpass", rattle_band[1], 0.7)
    out = []
    for i in seconds(length):
        t = i / RATE
        bend = 1 + 0.15 * math.exp(-t / 0.01)
        tone = (math.sin(2 * math.pi * tones[0] * bend * t) + 0.6 * math.sin(2 * math.pi * tones[1] * bend * t)) * math.exp(-t / tone_decay)
        out.append(0.5 * tone + 0.9 * rattle[i] * math.exp(-t / rattle_decay))
    return normalize(out)


def snare() -> list[float]:
    """スネア（標準）。"""
    return snare_drum(0.35, tones=(185, 330), tone_decay=0.05, rattle_band=(1800, 9000), rattle_decay=0.11, seed=2)


def snare_tight() -> list[float]:
    """スネア（タイト）。高く張った胴と、短く切れる響き線。トラップやドリルの、パシッと抜ける音。"""
    return snare_drum(0.2, tones=(260, 480), tone_decay=0.03, rattle_band=(3000, 11000), rattle_decay=0.05, seed=14)


def snare_fat() -> list[float]:
    """スネア（ファット）。低く太い胴と、長めに残る響き線。Boom Bap の、ドスッと重い音。"""
    return snare_drum(0.6, tones=(150, 270), tone_decay=0.09, rattle_band=(900, 6000), rattle_decay=0.2, seed=15)


def snare_lofi() -> list[float]:
    """スネア（ローファイ）。スネアを、帯域を狭め、粗い刻みに落として、古いサンプラーのようにざらつかせる。"""
    source = snare_drum(0.35, tones=(200, 350), tone_decay=0.06, rattle_band=(1500, 8000), rattle_decay=0.13, seed=16)
    source = biquad(biquad(source, "lowpass", 3800, 0.7), "highpass", 250, 0.7)
    # サンプリング周波数を 1/4 に落とし（同じ値を4回続ける）、大きさを 32 段に丸める
    levels = 16
    out = [round(source[i - i % 4] * levels) / levels for i in range(len(source))]
    return normalize(biquad(out, "lowpass", 7000, 0.7))


def clap() -> list[float]:
    """クラップ。少しずつずれた手拍子（短い雑音）を3回重ね、残響を足す。"""
    source = biquad(noise(0.4, seed=3), "bandpass", 1200, 1.1)
    out = []
    for i in seconds(0.4):
        t = i / RATE
        level = 0.0
        for start in (0.0, 0.011, 0.022):
            if t >= start:
                level = max(level, math.exp(-(t - start) / 0.006))
        if t >= 0.031:
            level = max(level, 0.6 * math.exp(-(t - 0.031) / 0.13))
        out.append(source[i] * level)
    return normalize(out)


def hihat(length: float, decay: float, seed: int) -> list[float]:
    """ハイハット。金属らしく聞こえる半端な高さの矩形波を6つ重ね、高い音だけを残す（TR-808 と同じ作り方）。"""
    freqs = (205.3, 304.4, 369.6, 522.7, 540.0, 800.0)
    metal = []
    for i in seconds(length):
        t = i / RATE
        metal.append(sum(1.0 if math.sin(2 * math.pi * f * 1.7 * t) >= 0 else -1.0 for f in freqs) / len(freqs))
    hiss = noise(length, seed)
    mixed = [m + 0.5 * h for m, h in zip(metal, hiss)]
    mixed = biquad(mixed, "bandpass", 10000, 0.9)
    mixed = biquad(mixed, "highpass", 7000, 0.7)
    return normalize([x * math.exp(-(i / RATE) / decay) for i, x in enumerate(mixed)])


def hihat_soft() -> list[float]:
    """ハイハット（ソフト）。金属の矩形波を使わず、雑音だけを柔らかく残した、軽く刻むための音。"""
    hiss = biquad(noise(0.15, seed=17), "highpass", 6000, 0.7)
    hiss = biquad(hiss, "lowpass", 11000, 0.7)
    return normalize([x * min(1.0, (i / RATE) / 0.002) * math.exp(-(i / RATE) / 0.035) for i, x in enumerate(hiss)])


def bass_808() -> list[float]:
    """808ベース。C2 の長く伸びるサイン波。少し歪ませて、スマホのスピーカーでも聞こえる倍音を足す。"""
    out = []
    phase = 0.0
    for i in seconds(1.6):
        t = i / RATE
        freq = BASS_808_HZ * (1 + 0.5 * math.exp(-t / 0.025))
        phase += 2 * math.pi * freq / RATE
        attack = min(1.0, t / 0.002)
        level = math.exp(-t / 0.75) * attack
        out.append(math.tanh(2.2 * math.sin(phase) * level) / math.tanh(2.2))
    return normalize(out)


def air_horn() -> list[float]:
    """エアホーン。少し下から持ち上がる、ずらして重ねたノコギリ波を、歪ませて大きく鳴らす。"""
    # (高さの倍率, 大きさ)。長3度上と、1オクターブ下を重ねて、ラッパを何本も鳴らしたような厚みにする
    voices = ((1.0, 1.0), (1.006, 0.8), (0.994, 0.8), (1.26, 0.55), (0.5, 0.35))
    length = 1.2
    phases = [0.0] * len(voices)
    out = []
    for i in seconds(length):
        t = i / RATE
        # 吹き始めは2半音低く、40ms で正しい高さに上がる
        bend = 2 ** (-2 * math.exp(-t / 0.04) / 12)
        # 少しだけ揺らす
        wobble = 1 + 0.004 * math.sin(2 * math.pi * 6 * t)
        value = 0.0
        for n, (ratio, gain) in enumerate(voices):
            freq = AIR_HORN_HZ * ratio * bend * wobble
            phases[n] += 2 * math.pi * freq / RATE
            # ナイキスト周波数を超えない倍音だけを足したノコギリ波（折り返しの雑音を出さない）
            harmonics = int((RATE / 2 - 1000) / freq)
            value += gain * sum(math.sin(k * phases[n]) / k for k in range(1, harmonics + 1))
        attack = min(1.0, t / 0.015)
        release = min(1.0, (length - t) / 0.15)
        out.append(math.tanh(0.9 * value) * attack * release)
    out = biquad(out, "lowpass", 4500, 0.7)
    out = biquad(out, "highpass", 180, 0.7)
    return normalize(out)


def tom(base_hz: float, seed: int) -> list[float]:
    """タム。叩いた瞬間に少し高く、すぐ落ち着くサイン波に、皮を叩いた雑音を少し足す。"""
    hit = biquad(noise(0.03, seed), "bandpass", base_hz * 6, 1.0)
    out = []
    phase = 0.0
    for i in seconds(0.7):
        t = i / RATE
        freq = base_hz * (1 + 0.6 * math.exp(-t / 0.02))
        phase += 2 * math.pi * freq / RATE
        attack = min(1.0, t / 0.001)
        body = (math.sin(phase) + 0.25 * math.sin(2.1 * phase)) * math.exp(-t / 0.22) * attack
        tick = hit[i] * 0.4 * math.exp(-t / 0.008) if i < len(hit) else 0.0
        out.append(math.tanh(1.3 * (body + tick)))
    return normalize(out)


def rimshot() -> list[float]:
    """リムショット。ふちを叩いた、短く硬いカンという音。高めの2つの音と雑音をすぐ消す。"""
    click = biquad(noise(0.1, seed=6), "bandpass", 3500, 1.5)
    out = []
    for i in seconds(0.1):
        t = i / RATE
        tone = (math.sin(2 * math.pi * 1700 * t) + 0.7 * math.sin(2 * math.pi * 820 * t)) * math.exp(-t / 0.012)
        out.append(0.6 * tone + 0.8 * click[i] * math.exp(-t / 0.006))
    return normalize(out)


def crash() -> list[float]:
    """クラッシュ。ハイハットと同じ金属の音を、低めまで残して長く響かせる。"""
    length = 2.0
    freqs = (205.3, 304.4, 369.6, 522.7, 540.0, 800.0)
    hiss = noise(length, seed=7)
    mixed = []
    for i in seconds(length):
        t = i / RATE
        metal = sum(1.0 if math.sin(2 * math.pi * f * 1.3 * t) >= 0 else -1.0 for f in freqs) / len(freqs)
        mixed.append(0.6 * metal + hiss[i])
    mixed = biquad(mixed, "highpass", 3500, 0.7)
    mixed = biquad(mixed, "lowpass", 13000, 0.7)
    return normalize([x * min(1.0, (i / RATE) / 0.002) * math.exp(-(i / RATE) / 0.7) for i, x in enumerate(mixed)])


def piano() -> list[float]:
    """ピアノ。C4 の倍音を、高い倍音ほど早く消えるように重ねる。弦の硬さで倍音を少しずつ高くずらし、
    わずかにずらした2本の弦で揺らぎを出す。打鍵の瞬間に軽い雑音を足す。"""
    length = 2.5
    hammer = biquad(noise(0.02, seed=8), "lowpass", 2500, 0.7)
    inharmonicity = 0.0004
    partials = [(k, 1.0 / k**1.3) for k in range(1, 13)]
    out = []
    for i in seconds(length):
        t = i / RATE
        value = 0.0
        for k, gain in partials:
            freq = PIANO_HZ * k * math.sqrt(1 + inharmonicity * k * k)
            if freq > RATE / 2 - 1000:
                break
            decay = math.exp(-t * (0.9 + 0.55 * k))
            value += gain * decay * (math.sin(2 * math.pi * freq * t) + math.sin(2 * math.pi * freq * 1.0012 * t)) / 2
        attack = min(1.0, t / 0.002)
        tick = hammer[i] * 0.15 * math.exp(-t / 0.005) if i < len(hammer) else 0.0
        out.append(value * attack + tick)
    return normalize(out)


def synth() -> list[float]:
    """シンセ。C4 の少しずつずらしたノコギリ波を3つ重ね、鳴り始めに開いたフィルターを閉じていく（シンセリード）。"""
    length = 1.2
    detunes = (1.0, 1.007, 0.993)
    phases = [0.0] * len(detunes)
    raw = []
    for i in seconds(length):
        t = i / RATE
        value = 0.0
        for n, ratio in enumerate(detunes):
            freq = SYNTH_HZ * ratio
            phases[n] += 2 * math.pi * freq / RATE
            harmonics = int((RATE / 2 - 1000) / freq)
            value += sum(math.sin(k * phases[n]) / k for k in range(1, harmonics + 1))
        attack = min(1.0, t / 0.005)
        release = min(1.0, (length - t) / 0.2)
        raw.append(value * attack * release * (0.55 + 0.45 * math.exp(-t / 0.4)))
    # 鳴り始めの明るい音から、丸い音へフィルターを閉じていく（1サンプルごとに高さを変えられる状態変数フィルター）
    out = []
    low = band = 0.0
    damping = 1 / 0.9
    for i, x in enumerate(raw):
        cutoff = 900 + 4000 * math.exp(-(i / RATE) / 0.15)
        f = 2 * math.sin(math.pi * cutoff / RATE)
        low += f * band
        high = x - low - damping * band
        band += f * high
        out.append(low)
    return normalize(out)


SAMPLES = {
    "kick.wav": kick,
    "snare.wav": snare,
    "clap.wav": clap,
    "hihat-closed.wav": lambda: hihat(0.12, 0.025, seed=4),
    "hihat-open.wav": lambda: hihat(0.6, 0.22, seed=5),
    "kick-punch.wav": kick_punch,
    "kick-boom.wav": kick_boom,
    "kick-acoustic.wav": kick_acoustic,
    "snare-tight.wav": snare_tight,
    "snare-fat.wav": snare_fat,
    "snare-lofi.wav": snare_lofi,
    "hihat-tight.wav": lambda: hihat(0.06, 0.01, seed=18),
    "hihat-soft.wav": hihat_soft,
    "hihat-half.wav": lambda: hihat(0.3, 0.08, seed=19),
    "808.wav": bass_808,
    "air-horn.wav": air_horn,
    "tom-low.wav": lambda: tom(98, seed=9),
    "tom-high.wav": lambda: tom(165, seed=10),
    "rimshot.wav": rimshot,
    "crash.wav": crash,
    "piano.wav": piano,
    "synth.wav": synth,
}


def write_wav(path: Path, samples: list[float]) -> None:
    with wave.open(str(path), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes(b"".join(struct.pack("<h", round(max(-1.0, min(1.0, x)) * 32767)) for x in samples))


def main() -> None:
    out_dir = Path(sys.argv[1] if len(sys.argv) > 1 else "frontend/public/beat-samples")
    out_dir.mkdir(parents=True, exist_ok=True)
    for name, make in SAMPLES.items():
        write_wav(out_dir / name, make())
        print(f"{out_dir / name}")


if __name__ == "__main__":
    main()
