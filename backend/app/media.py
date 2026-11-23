"""画像・動画の加工。ffmpeg を呼ぶ（バックエンドのコンテナに入っている）。

AIに渡す前に、素材を小さくしたり、動画からコマを抜き出したりするのに使う。
"""

import subprocess
from pathlib import Path

# 1回の加工を待つ上限（秒）
_TIMEOUT_SECONDS = 120
# 動画を丸ごと変換するときの上限（秒）。4K・60秒の動画で数分かかる
_CONVERT_TIMEOUT_SECONDS = 900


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


def to_h264_mp4(source: Path, destination: Path) -> None:
    """動画を、どのブラウザーでも再生でき、AIにも渡せる mp4（映像 H.264・音声 AAC）にして destination に書く。

    解像度とフレームレートはそのまま。音声が無ければ映像だけにする。
    """
    _run(
        ["ffmpeg", "-v", "error", "-y", "-i", str(source), "-map", "0:v:0", "-map", "0:a:0?"]
        + ["-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p"]
        + ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(destination)],
        timeout=_CONVERT_TIMEOUT_SECONDS,
    )


def compose_layers(
    video: Path,
    destination: Path,
    *,
    canvas: tuple[int, int],
    video_box: tuple[int, int, int],
    video_background: str,
    overlays: list[tuple[Path, int]],
) -> None:
    """動画を、縦横比を保って枠（video_box）に収め、画像のレイヤーを重ねた mp4 にして destination に書く。

    canvas は全体の (幅, 高さ)。video_box は動画を置く枠の (幅, 高さ, 上端の y)。
    overlays は (画像, 上端の y) の並びで、この順に上へ重ねる。音声はもとの動画のものを使う。
    """
    width, height = canvas
    box_width, box_height, box_y = video_box
    color = video_background.replace("#", "0x")
    # 1. 動画を枠に収め、余りを塗る（16:9 なら余りは出ない）
    # 2. 全体の大きさに広げ、枠の位置に置く（枠の外は、あとで画像のレイヤーが覆う）
    # 3. 画像のレイヤーを順に重ねる
    filters = [
        f"[0:v]scale={box_width}:{box_height}:force_original_aspect_ratio=decrease,"
        f"pad={box_width}:{box_height}:(ow-iw)/2:(oh-ih)/2:color={color},"
        f"pad={width}:{height}:0:{box_y}:color={color},setsar=1[layer0]"
    ]
    for index, (_, y) in enumerate(overlays, start=1):
        filters.append(f"[layer{index - 1}][{index}:v]overlay=0:{y}[layer{index}]")
    filters.append(f"[layer{len(overlays)}]format=yuv420p[out]")

    inputs = ["-i", str(video)]
    for image, _ in overlays:
        inputs += ["-i", str(image)]
    _run(
        ["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(filters)]
        + ["-map", "[out]", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "fast", "-crf", "20"]
        + ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(destination)],
        timeout=_CONVERT_TIMEOUT_SECONDS,
    )


def _run(command: list[str], *, timeout: int = _TIMEOUT_SECONDS) -> bytes:
    try:
        result = subprocess.run(command, capture_output=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired as exc:
        raise MediaError(f"{command[0]} が{timeout}秒待っても終わりませんでした") from exc
    if result.returncode != 0:
        # ffmpeg の説明は最後の行にまとまっている
        reason = result.stderr.decode(errors="replace").strip().splitlines()[-1:] or ["理由は不明"]
        raise MediaError(f"{command[0]} が失敗しました: {reason[0]}")
    return result.stdout
