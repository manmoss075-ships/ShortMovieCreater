"""画像・動画・音声の加工。ffmpeg を呼ぶ（バックエンドのコンテナに入っている）。

AIに渡す前に、素材を小さくしたり、動画からコマを抜き出したりするのに使う。
"""

import json
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path

# 1回の加工を待つ上限（秒）
_TIMEOUT_SECONDS = 120
# 動画を丸ごと変換するときの上限（秒）。4K・90秒の動画で数分かかる
_CONVERT_TIMEOUT_SECONDS = 900
# 取り消しの合図を確かめる間隔（秒）
_CANCEL_CHECK_SECONDS = 0.5


@dataclass(frozen=True)
class Overlay:
    """動画に重ねる画像1枚。start・end を指定すると、その時間（秒）だけ表示する。"""

    image: Path
    y: int
    start: float | None = None
    end: float | None = None


class MediaError(Exception):
    """ffmpeg がファイルを読めなかった、または加工に失敗した。"""


def video_seconds(path: Path) -> float:
    """動画の長さ（秒）。動画として読めなければ MediaError。"""
    output = _run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]
    )
    try:
        return float(output.decode().strip())
    except ValueError as exc:
        raise MediaError(f"動画の長さを読み取れませんでした: {path.name}") from exc


def audio_seconds(path: Path) -> float:
    """音声の長さ（秒）。音声が入っていなければ MediaError。"""
    output = _run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type:format=duration"]
        + ["-of", "default=noprint_wrappers=1:nokey=1", str(path)]
    )
    lines = output.decode().split()
    if "audio" not in lines:
        raise MediaError(f"音声が入っていません: {path.name}")
    try:
        return float(lines[-1])
    except ValueError as exc:
        raise MediaError(f"音声の長さを読み取れませんでした: {path.name}") from exc


def to_jpeg(path: Path, *, max_side: int, at_seconds: float | None = None) -> bytes:
    """画像（または動画の at_seconds 秒目のコマ）を、長辺 max_side 以下の JPEG にして返す。"""
    seek = ["-ss", f"{at_seconds:.3f}"] if at_seconds is not None else []
    # 長辺が max_side を超えるときだけ、縦横比を保って縮める
    scale = f"scale='min({max_side},iw)':'min({max_side},ih)':force_original_aspect_ratio=decrease"
    image = _run(
        ["ffmpeg", "-v", "error", *seek, "-i", str(path), "-frames:v", "1", "-vf", scale, "-q:v", "3"]
        + ["-f", "image2", "-c:v", "mjpeg", "pipe:1"]
    )
    if not image:
        raise MediaError(f"画像を取り出せませんでした: {path.name}")
    return image


def clip_video(source: Path, destination: Path, *, seconds: float, max_height: int) -> None:
    """動画の先頭 seconds 秒を、音声なし・高さ max_height 以下の mp4 にして destination に書く。"""
    # 幅は -2 で、縦横比を保ったまま偶数にする（H.264 は奇数の幅を受け付けない）
    scale = f"scale=-2:'min({max_height},ih)'"
    _run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(source), "-t", f"{seconds:g}", "-an", "-vf", scale]
        + ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(destination)]
    )


def stream_starts(path: Path) -> dict[str, float]:
    """動画の映像（video）と音声（audio）が、それぞれ何秒目から始まるか。"""
    output = _run(
        ["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,start_time", "-of", "csv=p=0", str(path)]
    )
    starts: dict[str, float] = {}
    for line in output.decode().splitlines():
        kind, _, start = line.partition(",")
        if kind in ("video", "audio") and kind not in starts:
            try:
                starts[kind] = float(start)
            except ValueError:
                continue
    return starts


def to_h264_mp4(
    source: Path,
    destination: Path,
    *,
    start: float | None = None,
    duration: float | None = None,
    cancel: threading.Event | None = None,
) -> None:
    """動画を、どのブラウザーでも再生でき、AIにも渡せる mp4（映像 H.264・音声 AAC）にして destination に書く。

    start・duration を指定すると、その範囲だけをコマ単位で正確に切り出す（映像も音声も 0 秒から始まる）。
    解像度とフレームレートはそのまま。音声が無ければ映像だけにする。cancel が立ったら途中で止める。
    """
    # -i の前の -ss は、作り直すときはコマ単位で正確に切れる（手前の区切りのコマから読んで、開始位置までを捨てる）
    trim = (["-ss", f"{start:.3f}"] if start else []) + (["-t", f"{duration:.3f}"] if duration else [])
    _run(
        ["ffmpeg", "-v", "error", "-y", *trim, "-i", str(source), "-map", "0:v:0", "-map", "0:a:0?"]
        + ["-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p"]
        + ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(destination)],
        timeout=_CONVERT_TIMEOUT_SECONDS,
        cancel=cancel,
    )


def still_to_video(image: Path, destination: Path, *, seconds: float, cancel: threading.Event | None = None) -> None:
    """画像を、seconds 秒のあいだ出し続ける音声なしの mp4（H.264）にして destination に書く。"""
    # H.264 は奇数の幅・高さを受け付けないので、偶数に切り捨てる
    _run(
        ["ffmpeg", "-v", "error", "-y", "-loop", "1", "-framerate", str(_CONCAT_FPS), "-t", f"{seconds:.3f}"]
        + ["-i", str(image), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,format=yuv420p"]
        + ["-c:v", "libx264", "-preset", "fast", "-crf", "20", "-movflags", "+faststart", str(destination)],
        timeout=_CONVERT_TIMEOUT_SECONDS,
        cancel=cancel,
    )


def to_mp3(source: Path, destination: Path) -> None:
    """音声を mp3（192kbps）にして destination に書く。"""
    _run(["ffmpeg", "-v", "error", "-y", "-i", str(source), "-vn", "-c:a", "libmp3lame", "-b:a", "192k", str(destination)])


def compose_layers(
    video: Path,
    destination: Path,
    *,
    canvas: tuple[int, int],
    video_box: tuple[int, int, int],
    video_background: str,
    overlays: list[Overlay],
    audio: "BackgroundAudio | None" = None,
    full_screen: bool = False,
    framing: "Framing | None" = None,
    cancel: threading.Event | None = None,
) -> None:
    """動画を、縦横比を保って枠（video_box）に収め、画像のレイヤーを重ねた mp4 にして destination に書く。

    full_screen なら、枠は使わず、動画を全体（canvas）いっぱいに広げてはみ出した分を切る。
    framing があれば、枠（full_screen なら全体）を覆う大きさに広げて zoom 倍にし、その位置を切り抜く（framed_image_box）。

    canvas は全体の (幅, 高さ)。video_box は動画を置く枠の (幅, 高さ, 上端の y)。
    overlays は重ねる画像の並びで、この順に上へ重ねる。時間を指定した画像は、その間だけ表示する。
    音声はもとの動画のものを使う。audio を指定すると、その音声を動画の長さに合わせて重ねる
    （長ければ切り、終わりは消えていくようにする。もとの動画に音声が無ければ、その分は無音として扱う）。
    cancel が立ったら途中で止める。
    """
    width, height = canvas
    box_width, box_height, box_y = video_box
    color = video_background.replace("#", "0x")
    # 1. 動画を枠に収め、余りを塗る（16:9 なら余りは出ない）
    # 2. 全体の大きさに広げ、枠の位置に置く（枠の外は、あとで画像のレイヤーが覆う）
    # 3. 画像のレイヤーを順に重ねる
    if framing is not None:
        area = (width, height) if full_screen else (box_width, box_height)
        scaled_width, scaled_height, left, top = framed_image_box(video_size(video), area, framing)
        place = "" if full_screen else f",pad={width}:{height}:0:{box_y}:color={color}"
        filters = [
            f"[0:v]scale={scaled_width}:{scaled_height},crop={area[0]}:{area[1]}:{left}:{top},setsar=1{place}[layer0]"
        ]
    elif full_screen:
        filters = [
            f"[0:v]scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setsar=1[layer0]"
        ]
    else:
        filters = [
            f"[0:v]scale={box_width}:{box_height}:force_original_aspect_ratio=decrease,"
            f"pad={box_width}:{box_height}:(ow-iw)/2:(oh-ih)/2:color={color},"
            f"pad={width}:{height}:0:{box_y}:color={color},setsar=1[layer0]"
        ]
    for index, overlay in enumerate(overlays, start=1):
        # 静止画は最後のコマが出続けるので、時間を指定したものは enable で表示する間を絞る
        enable = "" if overlay.start is None else f":enable='between(t,{overlay.start:.3f},{overlay.end:.3f})'"
        filters.append(f"[layer{index - 1}][{index}:v]overlay=0:{overlay.y}{enable}[layer{index}]")
    filters.append(f"[layer{len(overlays)}]format=yuv420p[out]")

    inputs = ["-i", str(video)]
    for overlay in overlays:
        inputs += ["-i", str(overlay.image)]
    audio_map = ["-map", "0:a:0?"]
    if audio is not None:
        total = video_seconds(video)
        original = "[0:a]" if "audio" in stream_starts(video) else "anullsrc=r=48000:cl=stereo,"
        filters.append(f"{original}{_CONCAT_AUDIO},atrim=duration={total:.3f},asetpts=PTS-STARTPTS[srca]")
        inputs += _audio_input(audio)
        filters += _overlay_audio_filters("[srca]", len(overlays) + 1, audio, total)
        audio_map = ["-map", "[outa]"]
    _run(
        ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(filters)]
        + ["-map", "[out]", *audio_map, "-c:v", "libx264", "-preset", "fast", "-crf", "20"]
        + ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(destination)],
        timeout=_CONVERT_TIMEOUT_SECONDS,
        cancel=cancel,
    )


def video_size(path: Path) -> tuple[int, int]:
    """動画・画像の、見える向きでの (幅, 高さ)。読めなければ MediaError。

    スマートフォンの縦の動画のように、横に置いたコマに回転の情報（90度の倍数）が付いたものは、
    ffmpeg もブラウザーも回して見せるので、それに合わせて幅と高さを入れ替える。
    """
    output = _run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries"]
        + ["stream=width,height:stream_side_data=rotation", "-of", "json", str(path)]
    )
    try:
        stream = json.loads(output)["streams"][0]
        width, height = int(stream["width"]), int(stream["height"])
        rotation = next((float(data["rotation"]) for data in stream.get("side_data_list", []) if "rotation" in data), 0)
    except (ValueError, KeyError, IndexError) as exc:
        raise MediaError(f"動画の大きさを読み取れませんでした: {path.name}") from exc
    # 負の値（-90 など）も、割った余りは正になる
    return (height, width) if round(rotation) % 180 == 90 else (width, height)


# つなげた動画のフレームレートと、音声の形
_CONCAT_FPS = 30
_CONCAT_AUDIO = "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo"


@dataclass(frozen=True)
class Transition:
    """つなぎ目の効果。前の動画の終わりと次の動画の始まりを seconds 秒だけ重ねて切り替える。

    xfade は ffmpeg の xfade フィルターの transition の名前。
    effects は、切り替えている間だけ映像全体にかける ffmpeg のフィルター（ホイップパンのブレ、グリッチの色ずれなど）。
    """

    xfade: str
    seconds: float
    effects: tuple[str, ...] = ()


@dataclass(frozen=True)
class Framing:
    """画像・動画のどこを映すか。画面いっぱいに（余白なく）広げて zoom 倍にし、はみ出した分のうち
    左・上から x・y 割のところを映す（0.5 で真ん中）。"""

    zoom: float = 1
    x: float = 0.5
    y: float = 0.5


@dataclass(frozen=True)
class Clip:
    """つなげる1本。動画か画像。画像は still_seconds 秒だけ止まった絵として出す。

    動画は start 秒目から seconds 秒だけ使う（seconds が None なら終わりまで）。画像では使わない。
    framing は画像・動画のどこを映すか。None なら、縦横比を保って全体を収め、余りを黒で埋める。
    volume は、この動画の音の音量の倍率（0 で消す）。None なら、つなげる全体の音量に合わせる。
    """

    path: Path
    still_seconds: float | None = None
    start: float = 0
    seconds: float | None = None
    framing: Framing | None = None
    volume: float | None = None


def framed_image_box(image: tuple[int, int], canvas: tuple[int, int], framing: Framing) -> tuple[int, int, int, int]:
    """framing で画像・動画を置くときの、広げた大きさの (幅, 高さ) と、そこから切り抜く左上の (x, y)。

    image（もとの大きさ）を、画面（canvas）を余白なく覆う大きさにし、さらに zoom 倍にする。はみ出した幅・高さのうち、
    framing.x・y 割のところから画面の大きさだけ切り抜く。画面の modules/movie.ts の framedImageBox と同じ計算。
    """
    image_width, image_height = image
    width, height = canvas
    scale = max(width / image_width, height / image_height) * framing.zoom
    # 丸めで画面より小さくならないようにする
    scaled_width = max(width, round(image_width * scale))
    scaled_height = max(height, round(image_height * scale))
    left = round(framing.x * (scaled_width - width))
    top = round(framing.y * (scaled_height - height))
    return scaled_width, scaled_height, left, top


@dataclass(frozen=True)
class PlacedAudio:
    """つなげた動画の at 秒目から鳴らす音声。音声の start 秒目から seconds 秒だけ、volume 倍の音量で鳴らす。

    repeat 回だけ、その seconds 秒を続けて繰り返す。
    fade_out なら、鳴り終わり（全体より長ければ全体の終わり）の _AUDIO_FADE_OUT_SECONDS 秒で消していく。
    """

    path: Path
    at: float
    start: float
    seconds: float
    volume: float = 1.0
    repeat: int = 1
    fade_out: bool = False


@dataclass(frozen=True)
class BackgroundAudio:
    """動画に重ねる音声（曲など）。

    volume は音量の倍率（1 でそのまま）。keep_original が False なら、もとの動画の音は消して、この音声だけにする。
    loop が True なら、動画より短い音声を繰り返す（False なら、終わったあとは無音）。
    start は、音声の何秒目から使うか（曲の前奏を飛ばすときなど）。
    """

    path: Path
    volume: float = 1.0
    keep_original: bool = True
    loop: bool = False
    start: float = 0


# 重ねた音声を、動画の終わり（置いた音声は、その鳴り終わり）で消していく長さ（秒）
_AUDIO_FADE_OUT_SECONDS = 1.0
# 置いた音声の頭と終わりを絞る長さ（秒）。切れ目でプツッと鳴らないようにする
_PLACED_AUDIO_FADE_SECONDS = 0.02


def concat_videos(
    clips: list[Clip],
    destination: Path,
    *,
    canvas: tuple[int, int],
    transitions: list[Transition | None] | None = None,
    placed_audio: list[PlacedAudio] | None = None,
    original_volume: float = 1.0,
    overlays: list[Overlay] | None = None,
    cancel: threading.Event | None = None,
) -> None:
    """動画・画像を並びの順に1本につなげ、mp4（映像 H.264・音声 AAC）にして destination に書く。

    どの動画・画像も、縦横比を保って canvas（幅, 高さ）に収め、余りは黒で埋める（framing があれば、余白なく広げて切り抜く）。
    フレームレートはそろえる。
    音声の無い動画と画像は、その長さだけ無音にする。cancel が立ったら途中で止める。
    transitions は、つなぎ目ごとの効果（つなぎ目の数 len(clips) - 1 だけのリスト。None のつなぎ目はカット）。
    効果のつなぎ目は前後を重ねて切り替えるので、重ねた分だけ全体は短くなる。省けばすべてカット。
    placed_audio の音声は、それぞれ決めた位置から鳴らす（全体より後ろにはみ出す分は切る）。
    original_volume は、もとの動画の音の音量の倍率（0 で消す）。1本ごとの volume があれば、その1本にはそちらを使う。
    overlays は、つなげた映像の上に重ねる画像（字幕など）。左端をそろえ、時間を指定したものはその間だけ出す。
    時間は、できあがる動画の頭からの秒（つなぎ目を重ねて短くなった分は、呼ぶ側で引いておく）。
    """
    width, height = canvas
    durations = [_clip_seconds(clip) for clip in clips]
    # 1本でも音量を決めてあれば、つなぐ前に1本ずつ変える。無ければ、つないだあとに全体をまとめて変える
    volume_per_clip = any(clip.volume is not None for clip in clips)
    filters = []
    inputs: list[str] = []
    for index, (clip, seconds) in enumerate(zip(clips, durations, strict=True)):
        if clip.still_seconds is None:
            seek = ["-ss", f"{clip.start:.3f}"] if clip.start > 0 else []
            inputs += [*seek, "-i", str(clip.path)]
        else:
            # 画像は1枚を繰り返して、指定の長さの映像にする
            inputs += ["-loop", "1", "-framerate", str(_CONCAT_FPS), "-t", f"{seconds:.3f}", "-i", str(clip.path)]
        # 映像も音声も、ちょうど seconds 秒にそろえる（映像が先に終わる動画は最後のコマで埋める）。
        # つなぎ目の位置を長さから計算するので、ずれないように
        filters.append(
            f"[{index}:v]{_fit_filter(clip, canvas)},setsar=1,format=yuv420p,"
            f"tpad=stop_mode=clone:stop_duration=1,trim=duration={seconds:.3f},setpts=PTS-STARTPTS,"
            # xfade はフレームレートが決まっていないと動かないので、fps は trim のあとに置く
            f"fps={_CONCAT_FPS}[v{index}]"
        )
        has_audio = clip.still_seconds is None and "audio" in stream_starts(clip.path)
        source = f"[{index}:a]{_CONCAT_AUDIO}" if has_audio else "anullsrc=r=48000:cl=stereo"
        volume = original_volume if clip.volume is None else clip.volume
        level = f"volume={volume:.3f}," if volume_per_clip and has_audio and volume != 1.0 else ""
        filters.append(f"{source},{level}apad,atrim=duration={seconds:.3f},asetpts=PTS-STARTPTS[a{index}]")

    joins = transitions if transitions is not None else [None] * (len(clips) - 1)
    if len(joins) != len(clips) - 1:
        raise ValueError("つなぎ目の効果は、つなぎ目の数だけ指定してください")
    if all(join is None for join in joins):
        segments = "".join(f"[v{index}][a{index}]" for index in range(len(clips)))
        filters.append(f"{segments}concat=n={len(clips)}:v=1:a=1[outv][joineda]")
    else:
        filters += _transition_filters(durations, joins)

    joined = "[joineda]"
    if original_volume != 1.0 and not volume_per_clip:
        filters.append(f"{joined}volume={original_volume:.3f}[origa]")
        joined = "[origa]"
    if placed_audio:
        # つなぎ目を重ねた分だけ、全体は短くなる
        total = sum(durations) - sum(transition_overlaps(durations, joins))
        filters += _placed_audio_filters(joined, len(clips), placed_audio, total)
        inputs += [arg for placed in placed_audio for arg in _placed_audio_input(placed)]
        joined = "[placeda]"

    filters.append(f"{joined}anull[outa]")

    video = "[outv]"
    if overlays:
        first = len(clips) + len(placed_audio or [])
        for number, overlay in enumerate(overlays):
            inputs += ["-i", str(overlay.image)]
            # 静止画は最後のコマが出続けるので、時間を指定したものは enable で表示する間を絞る
            enable = "" if overlay.start is None else f":enable='between(t,{overlay.start:.3f},{overlay.end:.3f})'"
            filters.append(f"{video}[{first + number}:v]overlay=0:{overlay.y}{enable}[over{number}]")
            video = f"[over{number}]"
        filters.append(f"{video}format=yuv420p[subv]")
        video = "[subv]"

    _run(
        ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(filters)]
        + ["-map", video, "-map", "[outa]", "-c:v", "libx264", "-preset", "fast", "-crf", "20"]
        + ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(destination)],
        timeout=_CONVERT_TIMEOUT_SECONDS,
        cancel=cancel,
    )


def _fit_filter(clip: Clip, canvas: tuple[int, int]) -> str:
    """1本を画面の大きさにするフィルター。framing があれば広げて切り抜き、無ければ全体を収めて余りを黒で埋める。"""
    width, height = canvas
    if clip.framing is None:
        return (
            f"scale={width}:{height}:force_original_aspect_ratio=decrease,"
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black"
        )
    scaled_width, scaled_height, left, top = framed_image_box(video_size(clip.path), canvas, clip.framing)
    return f"scale={scaled_width}:{scaled_height},crop={width}:{height}:{left}:{top}"


def _clip_seconds(clip: Clip) -> float:
    """つなげる1本の長さ（秒）。動画は、使う範囲の長さ。"""
    if clip.still_seconds is not None:
        return clip.still_seconds
    if clip.seconds is not None:
        return clip.seconds
    return max(video_seconds(clip.path) - clip.start, 0)


def _placed_audio_input(placed: PlacedAudio) -> list[str]:
    """置いた音声を読む ffmpeg の入力の指定。使う範囲だけを読む。"""
    seek = ["-ss", f"{placed.start:.3f}"] if placed.start > 0 else []
    return [*seek, "-t", f"{placed.seconds:.3f}", "-i", str(placed.path)]


def _placed_audio_filters(
    original: str, first_index: int, placed_audio: list[PlacedAudio], total: float
) -> list[str]:
    """first_index 番目から並べた入力の音声を、それぞれの位置から鳴らして original に重ね、[placeda] にするフィルター。

    長さは original（total 秒）に合わせる（はみ出す分は切る）。
    """
    filters, labels = [], []
    for number, placed in enumerate(placed_audio):
        delay = round(placed.at * 1000)
        fade_out = max(placed.seconds - _PLACED_AUDIO_FADE_SECONDS, 0)
        # 繰り返すときは、1回分（頭と終わりを絞ったもの）を aloop で続ける。size は1回分のサンプル数（48000Hz にそろえてある）
        repeat = (
            f"aloop=loop={placed.repeat - 1}:size={round(placed.seconds * 48000)},asetpts=N/SR/TB,"
            if placed.repeat > 1
            else ""
        )
        filters.append(
            f"[{first_index + number}:a]{_CONCAT_AUDIO},volume={placed.volume:.3f},"
            f"atrim=duration={placed.seconds:.3f},asetpts=PTS-STARTPTS,"
            f"afade=t=in:d={_PLACED_AUDIO_FADE_SECONDS},afade=t=out:st={fade_out:.3f}:d={_PLACED_AUDIO_FADE_SECONDS},"
            f"{repeat}{_ending_fade(placed, total)}adelay={delay}:all=1[pa{number}]"
        )
        labels.append(f"[pa{number}]")
    # normalize=0 で、重ねても互いの音量を下げない。duration=first で、長さはもとの音声（全体の長さ）に合わせる
    filters.append(f"{original}{''.join(labels)}amix=inputs={len(labels) + 1}:duration=first:normalize=0[placeda]")
    return filters


def _ending_fade(placed: PlacedAudio, total: float) -> str:
    """置いた音声の鳴り終わりを消していくフィルター（後ろにカンマを付ける）。消さないなら空。

    繰り返しをつなげたあと、置く位置までずらす前にかけるので、時間は鳴り始めからの秒。
    """
    sounding = min(placed.seconds * placed.repeat, total - placed.at)
    if not placed.fade_out or sounding <= 0:
        return ""
    # 1秒より短い音声は、鳴っている間ずっとかけて消す
    fade = min(_AUDIO_FADE_OUT_SECONDS, sounding)
    return f"afade=t=out:st={sounding - fade:.3f}:d={fade:.3f},"


def _audio_input(audio: BackgroundAudio) -> list[str]:
    """重ねる音声を読む ffmpeg の入力の指定。"""
    # 繰り返すときは、入力そのものを繰り返して読む（長さはフィルターの atrim で切る）
    loop = ["-stream_loop", "-1"] if audio.loop else []
    seek = ["-ss", f"{audio.start:.3f}"] if audio.start > 0 else []
    return [*loop, *seek, "-i", str(audio.path)]


def _overlay_audio_filters(original: str, index: int, audio: BackgroundAudio, total: float) -> list[str]:
    """index 番目の入力の音声（audio）を、ちょうど total 秒にして original の音声に重ね、[outa] にするフィルター。

    original は、もとの音声のフィルターの出口の名前（[joineda] など）。
    """
    fade_start = max(total - _AUDIO_FADE_OUT_SECONDS, 0)
    filters = [
        f"[{index}:a]{_CONCAT_AUDIO},volume={audio.volume:.3f},apad,atrim=duration={total:.3f},"
        f"asetpts=PTS-STARTPTS,afade=t=out:st={fade_start:.3f}:d={_AUDIO_FADE_OUT_SECONDS}[bga]"
    ]
    if audio.keep_original:
        # normalize=0 で、重ねても互いの音量を下げない
        filters.append(f"{original}[bga]amix=inputs=2:duration=first:normalize=0[outa]")
    else:
        filters.append(f"{original}anullsink;[bga]anull[outa]")
    return filters


@dataclass(frozen=True)
class SpokenLine:
    """ナレーションの1行の音声。path は符号付き16ビット・モノラルの PCM（rate はサンプリング周波数）で、at 秒目から鳴らす。"""

    path: Path
    rate: int
    at: float


def arrange_speech(lines: list[SpokenLine], destination: Path, *, cancel: threading.Event | None = None) -> None:
    """ナレーションの行の音声を、それぞれの時刻に置いて1本の mp3（192kbps）にし、destination に書く。

    行と行の間は無音になる。全体の長さは、いちばん後ろの行の終わりまで。
    """
    if not lines:
        raise MediaError("並べる音声がありません")
    inputs: list[str] = []
    filters: list[str] = []
    for index, line in enumerate(lines):
        inputs += ["-f", "s16le", "-ar", str(line.rate), "-ac", "1", "-i", str(line.path)]
        delay = round(line.at * 1000)
        filters.append(f"[{index}:a]{_CONCAT_AUDIO},adelay={delay}:all=1[line{index}]")
    labels = "".join(f"[line{index}]" for index in range(len(lines)))
    # normalize=0 で、重ねても互いの音量を下げない（行は時刻をずらしてあるので、ふつうは重ならない）
    filters.append(f"{labels}amix=inputs={len(lines)}:duration=longest:normalize=0[outa]")
    _run(
        ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(filters)]
        + ["-map", "[outa]", "-c:a", "libmp3lame", "-b:a", "192k", str(destination)],
        cancel=cancel,
    )


def add_audio(video: Path, destination: Path, audio: BackgroundAudio, *, cancel: threading.Event | None = None) -> None:
    """動画に音声（ナレーションなど）を重ねた mp4 を destination に書く。映像は作り直さずにそのまま使う。

    音声は動画の長さに合わせる（長ければ切り、終わりは消えていくようにする。短ければ残りは無音）。
    もとの動画に音声が無ければ、その分は無音として扱う。
    """
    total = video_seconds(video)
    original = "[0:a]" if "audio" in stream_starts(video) else "anullsrc=r=48000:cl=stereo,"
    filters = [f"{original}{_CONCAT_AUDIO},atrim=duration={total:.3f},asetpts=PTS-STARTPTS[srca]"]
    filters += _overlay_audio_filters("[srca]", 1, audio, total)
    _run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(video), *_audio_input(audio), "-filter_complex", ";".join(filters)]
        + ["-map", "0:v:0", "-map", "[outa]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k"]
        + ["-movflags", "+faststart", str(destination)],
        timeout=_CONVERT_TIMEOUT_SECONDS,
        cancel=cancel,
    )


def transition_overlaps(durations: list[float], joins: list[Transition | None]) -> list[float]:
    """つなぎ目ごとに、前後を重ねる長さ（秒）。カットのつなぎ目は 0。

    前後のつなぎ目の切り替えが重ならないよう、前後の動画の短いほうの半分までに縮める。
    """
    return [
        0.0 if join is None else min(join.seconds, durations[index] / 2, durations[index + 1] / 2)
        for index, join in enumerate(joins)
    ]


def _transition_filters(durations: list[float], joins: list[Transition | None]) -> list[str]:
    """[v0][a0]… を、つなぎ目ごとに joins の効果で切り替えながら [outv][joineda] にまとめるフィルター。

    joins[i] は i 本目と i+1 本目のつなぎ目の効果で、None ならそのつなぎ目は重ねずにそのままつなぐ（カット）。
    """
    filters = []
    overlaps = transition_overlaps(durations, joins)
    # 効果（ブレや色ずれ）ごとの、切り替えている時間帯
    windows: dict[tuple[str, ...], list[str]] = {}
    video, audio, end = "[v0]", "[a0]", durations[0]
    for index, join in enumerate(joins, start=1):
        if join is None:
            # concat は時間の単位を変えるので、続く xfade と合うよう、フレームレートの単位に戻す
            filters.append(f"{video}[v{index}]concat=n=2:v=1:a=0,settb=1/{_CONCAT_FPS}[xv{index}]")
            filters.append(f"{audio}[a{index}]concat=n=2:v=0:a=1[xa{index}]")
            video, audio, end = f"[xv{index}]", f"[xa{index}]", end + durations[index]
            continue
        overlap = overlaps[index - 1]
        # 切り替えは、ここまでつないだ映像の終わりの overlap 秒で行う
        offset = end - overlap
        filters.append(
            f"{video}[v{index}]xfade=transition={join.xfade}:duration={overlap:.3f}:offset={offset:.3f}[xv{index}]"
        )
        filters.append(f"{audio}[a{index}]acrossfade=d={overlap:.3f}:c1=tri:c2=tri[xa{index}]")
        if join.effects:
            windows.setdefault(join.effects, []).append(f"between(t,{offset:.3f},{offset + overlap:.3f})")
        video, audio, end = f"[xv{index}]", f"[xa{index}]", offset + durations[index]

    # 効果は切り替えている間だけかける
    chain = [
        f"{effect}:enable='{'+'.join(times)}'" for effects, times in windows.items() for effect in effects
    ]
    filters.append(f"{video}{','.join([*chain, 'format=yuv420p'])}[outv]")
    filters.append(f"{audio}anull[joineda]")
    return filters


def _run(command: list[str], *, timeout: int = _TIMEOUT_SECONDS, cancel: threading.Event | None = None) -> bytes:
    """コマンドを実行して標準出力を返す。cancel が立ったら、途中でも止めて MediaError。"""
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    deadline = time.monotonic() + timeout
    while True:
        try:
            stdout, stderr = process.communicate(timeout=_CANCEL_CHECK_SECONDS)
            break
        except subprocess.TimeoutExpired:
            if cancel is not None and cancel.is_set():
                _stop(process)
                raise MediaError(f"{command[0]} を取り消しました") from None
            if time.monotonic() > deadline:
                _stop(process)
                raise MediaError(f"{command[0]} が{timeout}秒待っても終わりませんでした") from None
    if process.returncode != 0:
        # ffmpeg の説明は最後の行にまとまっている
        reason = stderr.decode(errors="replace").strip().splitlines()[-1:] or ["理由は不明"]
        raise MediaError(f"{command[0]} が失敗しました: {reason[0]}")
    return stdout


def _stop(process: subprocess.Popen) -> None:
    process.kill()
    process.communicate()
