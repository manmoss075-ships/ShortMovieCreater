# ShortMovieCreater

Instagram向けのショート動画を作成するツール。

## 前提

- **ローカル専用。** 利用者が自分のPC上で動かすことだけを想定している。認証、HTTPS、本番デプロイ向けの設定や機能は追加しない。
- **配布を想定。** 利用者に必要なのは Docker だけ、という状態を保つ。Python・uv・Node.js を手元に入れないと動かない手順にしない。

## 使用技術

| 場所 | 技術 |
| --- | --- |
| `backend/` | Python 3.13、FastAPI、uv（`pyproject.toml` / `uv.lock`） |
| `frontend/` | TypeScript、React、Vite、npm（`package.json` / `package-lock.json`） |
| `compose.yaml` | 両方をまとめて起動する |

## コマンド

実行はすべて Docker 経由で行う。手元に uv は入っていない。

```bash
docker compose up --build -d          # 起動（画面 :5173、API :8000）
docker compose logs -f backend        # ログ
docker compose down                   # 停止

docker compose exec backend uv add <パッケージ>        # Pythonの依存を追加
docker compose exec frontend npm install <パッケージ>  # フロントの依存を追加
docker compose exec frontend npx tsc -b                # 型チェック
docker compose exec frontend npm run lint              # lint
```

## 規則

- 依存関係は必ず上のコマンドで追加し、ロックファイルも一緒にコミットする。`pip install` は使わない。
- APIのパスは `/api/` で始める。フロントエンドは `/api/...` を相対パスで呼ぶ（Vite がバックエンドへ中継する）。
- 変更したら、コンテナを起動して実際に動くことを確認してから完了とする。
- コミットは `commit` スキル（`.claude/skills/commit/`）の手順に従う。pushは頼まれたときだけ行う。

## 注意点

- ルートの `.gitignore` は Python 用で、`lib/`、`dist/`、`build/` を無視する。フロントエンドに `src/lib/` を作るとコミットされないので、別の名前にする。
- バックエンドの仮想環境はコンテナ内の `/opt/venv` にある（`/app` はマウントで上書きされるため）。
- 自動リロードはポーリングで監視している（`compose.yaml` の環境変数）。マウント越しに変更通知が届かない環境があるため、外さない。
