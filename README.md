# ShortMovieCreater
This is short movie creator for instagram 

## 想定している使い方

このリポジトリは、自分のPC上（ローカル）で動かすことだけを想定しています。
サーバーに置いてインターネットに公開する使い方は想定していません。

- 起動するのは開発用サーバーで、ログインなどの認証はありません。
- 公開サーバーで必要になる設定（HTTPS、アクセス制限など）は含まれていません。

## 必要なもの

- Docker（Docker Desktop、Colima など。`docker compose` が使えること）

Python、uv、Node.js を手元にインストールする必要はありません。

## 起動

```bash
docker compose up --build
```

| 用途 | URL |
| --- | --- |
| 画面（フロントエンド） | http://localhost:5173 |
| API（バックエンド） | http://localhost:8000/api/health |
| APIドキュメント | http://localhost:8000/docs |

停止は `Ctrl+C`、コンテナの削除は `docker compose down` です。

## AIのAPIキー

OpenAI と Gemini のAPIキーは、AWS Secrets Manager から取得します。
手元の `~/.aws` の認証情報を使うので、`default` 以外のプロファイルを使う場合は指定して起動します。

```bash
AWS_PROFILE=プロファイル名 docker compose up --build
```

シークレットの名前、リージョン、使うモデルは `backend/.env.example` を `backend/.env` にコピーして変更できます。

## 構成

| ディレクトリ | 内容 |
| --- | --- |
| `backend/` | Python 3.13 + FastAPI。依存関係は uv で管理（`pyproject.toml` / `uv.lock`） |
| `frontend/` | TypeScript + React + Vite。依存関係は npm で管理（`package.json` / `package-lock.json`） |
| `compose.yaml` | 上の2つをまとめて起動する設定 |

`backend/` と `frontend/` はコンテナにマウントされるので、ファイルを保存するとそのまま反映されます。
フロントエンドから `/api/...` へのリクエストは、Vite がバックエンドへ中継します。

## パッケージの追加

```bash
# バックエンド
docker compose exec backend uv add パッケージ名

# フロントエンド
docker compose exec frontend npm install パッケージ名
```

どちらも手元の `pyproject.toml` / `uv.lock`、`package.json` / `package-lock.json` が更新されます。
