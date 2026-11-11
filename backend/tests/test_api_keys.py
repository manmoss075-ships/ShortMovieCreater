"""APIキーの取得元の切り替えを、AWSを呼ばずに確かめる。"""

import pytest
from botocore.exceptions import NoCredentialsError

from app import api_keys
from app.config import Settings


@pytest.fixture
def use_settings(monkeypatch):
    """backend/.env の中身に左右されないよう、設定を差し替える。"""

    def use(**values):
        settings = Settings(_env_file=None, **values)
        monkeypatch.setattr(api_keys, "get_settings", lambda: settings)

    api_keys.get_api_key.cache_clear()
    yield use
    api_keys.get_api_key.cache_clear()


def test_envにキーがあればAWSを呼ばずにそれを返す(use_settings, monkeypatch):
    use_settings(openai_api_key=" sk-test ")

    def no_aws(*args, **kwargs):
        raise AssertionError("AWSを呼んではいけない")

    monkeypatch.setattr(api_keys.boto3, "client", no_aws)

    assert api_keys.get_api_key("openai") == "sk-test"


def test_envが空ならSecretsManagerから取得する(use_settings, monkeypatch):
    use_settings(openai_api_key="", gemini_api_key_secret_id="my/gemini")

    class FakeSecretsManager:
        def get_secret_value(self, SecretId):
            assert SecretId == "my/gemini"
            return {"SecretString": "from-aws\n"}

    monkeypatch.setattr(api_keys.boto3, "client", lambda *args, **kwargs: FakeSecretsManager())

    assert api_keys.get_api_key("gemini") == "from-aws"


def test_どこにも無ければenvへの書き方を案内する(use_settings, monkeypatch):
    use_settings()

    def no_credentials(*args, **kwargs):
        raise NoCredentialsError()

    monkeypatch.setattr(api_keys.boto3, "client", no_credentials)

    with pytest.raises(api_keys.ApiKeyUnavailableError, match="OPENAI_API_KEY"):
        api_keys.get_api_key("openai")
