from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

Provider = Literal["openai", "gemini"]


class Settings(BaseSettings):
    """環境変数（または backend/.env）から読む設定。"""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # ログに出す最低レベル: DEBUG / INFO / WARNING / ERROR
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"

    # 既定で使うAIプロバイダー。リクエストごとに上書きもできる
    llm_provider: Provider = "openai"
    openai_model: str = "gpt-6.1-sol"
    gemini_model: str = "gemini-2.0-flash"

    # 動画を生成するモデル（Gemini Omni Flash）。
    # チャット用のAPIでは呼べないので、上の gemini_model とは分けている
    gemini_video_model: str = "gemini-omni-1.2-flash"
    # 動画の解像度。1080p で縦型 1080×1920、横型 1920×1080 になる
    gemini_video_resolution: Literal["360p", "720p", "1080p", "4k"] = "1080p"
    # 動画の生成を待つ上限（秒）。超えたら打ち切って失敗にする
    gemini_video_timeout_seconds: int = 600
    # ナレーションの音声を作るモデル（Gemini の音声合成）。チャット用・動画用のモデルとは分けている
    gemini_tts_model: str = "gemini-2.5-flash-preview-tts"
    # 作った動画（mp4）の保存先。相対パスは backend/ から見た場所
    video_dir: Path = Path("data/videos")
    # 参考にする素材（アップロードされた画像・動画）の保存先
    asset_dir: Path = Path("data/assets")
    # 縦型レイアウトの設定ファイル（高さ、背景色、文字の大きさなど）。組み立てのたびに読み直す
    layout_file: Path = Path("layout.toml")
    # 画面で削除した素材の移し先。ファイルは消さずにここへ移すので、戻したいときはここから asset_dir へ戻す
    trash_dir: Path = Path("data/trash")
    # 画面の「設定」で選んだ値の保存先。ここにある値は、上の llm_provider などより優先する
    app_settings_file: Path = Path("data/settings.json")
    # 画面の「字幕を細かく設定」で保存した文字の見た目。ここにあれば layout.toml の文字の見た目より優先する
    layout_styles_file: Path = Path("data/layout_styles.json")
    # 画面の「ビートを作る」で保存したビート（マスの並び）の保存先
    beat_dir: Path = Path("data/beats")
    # 画面の「Script」で保存した台本の保存先
    script_dir: Path = Path("data/scripts")
    # 作品（いつでも続きから直せる、編集の中身）の保存先
    project_dir: Path = Path("data/projects")

    # APIキー。ここ（backend/.env）に書いてあればそれを使う。
    # 空のプロバイダーは、下の AWS Secrets Manager から取得する。
    # SecretStr なので、設定を丸ごと表示・ログ出力しても値は ********** になる
    openai_api_key: SecretStr = SecretStr("")
    gemini_api_key: SecretStr = SecretStr("")

    # APIキーの保存先（AWS Secrets Manager）。上が空のときだけ使う
    aws_region: str = "ap-northeast-1"
    openai_api_key_secret_id: str = "short-movie-creater/openai-api-key"
    gemini_api_key_secret_id: str = "short-movie-creater/gemini-api-key"


@lru_cache
def get_settings() -> Settings:
    return Settings()
