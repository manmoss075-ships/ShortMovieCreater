"""画像・動画の加工。ffmpeg を呼ぶ（バックエンドのコンテナに入っている）。

AIに渡す前に、素材を小さくしたり、動画からコマを抜き出したりするのに使う。
"""

import subprocess
from pathlib import Path

# 1回の加工を待つ上限（秒）
_TIMEOUT_SECONDS = 120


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


def _run(command: list[str]) -> bytes:
    try:
        result = subprocess.run(command, capture_output=True, timeout=_TIMEOUT_SECONDS, check=False)
    except subprocess.TimeoutExpired as exc:
        raise MediaError(f"{command[0]} が{_TIMEOUT_SECONDS}秒待っても終わりませんでした") from exc
    if result.returncode != 0:
        # ffmpeg の説明は最後の行にまとまっている
        reason = result.stderr.decode(errors="replace").strip().splitlines()[-1:] or ["理由は不明"]
        raise MediaError(f"{command[0]} が失敗しました: {reason[0]}")
    return result.stdout
