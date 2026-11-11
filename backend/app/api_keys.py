"""AIプロバイダーのAPIキーを AWS Secrets Manager から取得する。"""

from functools import lru_cache

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.config import Provider, get_settings


class ApiKeyUnavailableError(Exception):
    """APIキーを取得できなかった（AWSの認証情報がない、シークレットが未登録など）。"""


@lru_cache
def get_api_key(provider: Provider) -> str:
    """プロバイダーのAPIキーを返す。成功した結果はプロセス内で使い回す。"""
    settings = get_settings()
    secret_id = {
        "openai": settings.openai_api_key_secret_id,
        "gemini": settings.gemini_api_key_secret_id,
    }[provider]

    try:
        client = boto3.client("secretsmanager", region_name=settings.aws_region)
        secret = client.get_secret_value(SecretId=secret_id)
    except (BotoCoreError, ClientError) as exc:
        raise ApiKeyUnavailableError(
            f"{provider} のAPIキーを Secrets Manager（{secret_id}）から取得できません: {exc}"
        ) from exc

    # シークレットの値は、APIキーそのものを文字列で入れておく想定
    return secret["SecretString"].strip()
