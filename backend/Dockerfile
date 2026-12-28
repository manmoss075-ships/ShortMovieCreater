FROM python:3.13-slim

COPY --from=ghcr.io/astral-sh/uv:0.13.7 /uv /uvx /bin/
# deno は、yt-dlp が YouTube の動画を取得するときに使う（無いと取れる形式が限られ、最高画質を選べない）
COPY --from=denoland/deno:bin-2.5.6 /deno /usr/local/bin/deno

# 仮想環境は /app の外に置く。compose で ./backend を /app にマウントしても隠れない。
ENV UV_PROJECT_ENVIRONMENT=/opt/venv \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1

# ffmpeg は、参考にする素材（画像・動画）を縮めたり、動画からコマを抜き出したりするのに使う
# fonts-noto-cjk（Noto Sans JP を含む）は、縦型レイアウトの動画に日本語の文字を描くのに使う
# fonts-noto-color-emoji は、その文字の中の絵文字を描くのに使う
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg fonts-noto-cjk fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-install-project

COPY app ./app

EXPOSE 8000

# uv run は起動時に pyproject.toml / uv.lock との差分を同期する
# --timeout-graceful-shutdown は、コードを読み直すときに、開いたままの接続（画面で読み込み中の動画など）を待つ秒数。
# 決めないと、画面が接続を閉じるまでずっと待ち、その間 API が応答しなくなる
CMD ["uv", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload", "--timeout-graceful-shutdown", "3"]
