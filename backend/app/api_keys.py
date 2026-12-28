"""AIプロバイダーのAPIキーを返す。backend/.env に書いてあればそれを、無ければ AWS Secrets Manager から取得する。"""

import logging
from functools import lru_cache

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.config import Provider, get_settings
from app.logging_setup import hide_in_logs

logger = logging.getLogger(__name__)


class ApiKeyUnavailableError(Exception):
    """APIキーを取得できなかった（AWSの認証情報がない、シークレットが未登録など）。"""


@lru_cache
def get_api_key(provider: Provider) -> str:
    """プロバイダーのAPIキーを返す。成功した結果はプロセス内で使い回す。

    返す値は必ずログの伏せ字対象に登録する。キーそのものをログに書かないこと。
    """
    api_key = _find_api_key(provider)
    hide_in_logs(api_key)
    return api_key


def _find_api_key(provider: Provider) -> str:
    settings = get_settings()

    env_key = {
        "openai": settings.openai_api_key,
        "gemini": settings.gemini_api_key,
    }[provider].get_secret_value().strip()
    if env_key:
        logger.info("%s のAPIキー: backend/.env の値を使う", provider)
        return env_key

    secret_id = {
        "openai": settings.openai_api_key_secret_id,
        "gemini": settings.gemini_api_key_secret_id,
    }[provider]

    logger.info("%s のAPIキー: Secrets Manager（%s）から取得する", provider, secret_id)
    try:
        client = boto3.client("secretsmanager", region_name=settings.aws_region)
        secret = client.get_secret_value(SecretId=secret_id)
    except (BotoCoreError, ClientError) as exc:
        raise ApiKeyUnavailableError(
            f"{provider} のAPIキーがありません。backend/.env の {provider.upper()}_API_KEY に"
            f"書いてバックエンドを再起動するか、Secrets Manager（{secret_id}）に登録してください: {exc}"
        ) from exc

    # シークレットの値は、APIキーそのものを文字列で入れておく想定
    return secret["SecretString"].strip()
