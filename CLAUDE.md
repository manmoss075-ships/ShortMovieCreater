# ShortMovieCreater

Instagram向けのショート動画を作成するツール。

## 前提

- **ローカル専用。** 利用者が自分のPC上で動かすことだけを想定している。認証、HTTPS、本番デプロイ向けの設定や機能は追加しない。
- **配布を想定。** 利用者に必要なのは Docker だけ、という状態を保つ。Python・uv・Node.js を手元に入れないと動かない手順にしない。

## 使用技術

| 場所 | 技術 |
| --- | --- |
| `backend/` | Python 3.13、FastAPI、uv（`pyproject.toml` / `uv.lock`） |
| `frontend/` | TypeScript、Vue、Vite、npm（`package.json` / `package-lock.json`） |
| `compose.yaml` | 両方をまとめて起動する |

## コマンド

実行はすべて Docker 経由で行う。手元に uv は入っていない。

```bash
docker compose up --build -d          # 起動（画面 :5173、API :8000）
docker compose logs -f backend        # ログ
docker compose down                   # 停止

docker compose exec backend uv add <パッケージ>        # Pythonの依存を追加
docker compose exec frontend npm install <パッケージ>  # フロントの依存を追加
docker compose exec backend uv run pytest              # バックエンドのテスト
docker compose exec frontend npx vue-tsc -b            # 型チェック
docker compose exec frontend npm run lint              # lint
```

## バックエンドの構成

呼び出しは `routers → services → agents → llm` の一方向。

| 場所（`backend/app/`） | 役割 |
| --- | --- |
| `routers/` | HTTPの受け渡しだけ。`services` を呼んで返す。処理を書かない |
| `schemas/` | リクエスト・レスポンスの型（Pydantic） |
| `services/` | `routers` から呼ばれる窓口。HTTPのことは知らない |
| `agents/` | LangGraph のエージェント。1エージェント = 1ファイル |
| `llm.py` | AIプロバイダーの切り替え。チャットモデルは必ず `get_chat_model()` から受け取り、動画は `generate_video()` で作り、作ってある動画は `edit_video()` で直す |
| `media.py` | 画像・動画の加工（縮める、動画からコマを抜く、先頭だけ切り出す）。ffmpeg を呼ぶ。ffmpeg はバックエンドのイメージに入っている |
| `api_keys.py` | APIキーを返す。`backend/.env` にあればそれを、無ければ AWS Secrets Manager から取得する（boto3） |
| `progress.py` | 時間のかかる処理の途中経過をログに出す。AIの応答待ちは `log_progress()` で囲む |
| `logging_setup.py` | ログの設定。出力の直前でAPIキーを伏せ字にする。APIキーを新しい経路で扱うときは `hide_in_logs()` に登録する |
| `config.py` | 設定。環境変数または `backend/.env` から読む |

- 動画の作成は時間がかかるので、ジョブにして裏のスレッドで進める（`services/video_job.py`）。`POST /api/videos` はジョブをすぐ返し、画面は `GET /api/videos/jobs` で状態を聞く。ジョブの記録はメモリーにあり、バックエンドを再起動すると消える。
- 台本は、動画を作るエージェントにそのまま渡す前提で書かせる（起承転結の流れ）。ナレーターの声と字幕の有無は台本に入れず、台本ができたあとに画面で選んで `POST /api/videos` に台本と一緒に渡す。`video_maker` がその設定を依頼文に入れる。
- 台本は画面で手直しできる。AIに書き直してもらうときは、同じ `POST /api/scripts` に今の台本（`current_script`、手直しを含む）と指示（`revision_instructions`）を付ける。指示が空なら別の案を作る。
- 作ってある動画の修正も同じジョブの仕組みで進める。`POST /api/videos/{動画ID}/edits` が、もとの動画を入力にして直した動画を作る新しいジョブを返す（もとの動画は残る）。
- 参考にする素材（画像・動画）は `POST /api/assets` で受け取り、`backend/data/assets/` に保存する。台本と動画の依頼には素材のIDを `asset_ids` で付け、並び順を「参考1」「参考2」…の番号として両方のエージェントに同じ順で渡す。AIに渡す形への加工（台本用は画像と動画のコマ、動画用は縮めた画像と先頭3秒の動画）は `services/asset.py` が行い、エージェントは加工済みのものを受け取る。
- 基底クラス・抽象クラスは先に作らない。同じコードが実際に2か所に現れてから共通化する。
- テストは AI も AWS も呼ばない（`get_chat_model` を差し替える）。ffmpeg は本物を使う。

## フロントエンドの構成

呼び出しは `entrypoints → components → composables → modules` の一方向。`types` はどこからでも使える。

| 場所（`frontend/src/`） | 役割 |
| --- | --- |
| `entrypoints/` | 起動の入口（`main.ts`）と全体のCSS |
| `components/` | Vue のコンポーネント。表示と入力の受け渡しだけ。処理は `composables` を呼ぶ |
| `composables/` | 画面の状態とAPI呼び出しなど、処理の組み立て。`useXxx` という名前にする |
| `modules/` | 純粋関数と定数。Vue も `fetch` も使わない |
| `types/` | 型の定義 |

## 規則

- 依存関係は必ず上のコマンドで追加し、ロックファイルも一緒にコミットする。`pip install` は使わない。
- APIのパスは `/api/` で始める。フロントエンドは `/api/...` を相対パスで呼ぶ（Vite がバックエンドへ中継する）。
- 変更したら、コンテナを起動して実際に動くことを確認してから完了とする。
- コミットは `commit` スキル（`.claude/skills/commit/`）の手順に従う。pushは頼まれたときだけ行う。

## 注意点

- ルートの `.gitignore` は Python 用で、`lib/`、`dist/`、`build/` を無視する。フロントエンドに `src/lib/` を作るとコミットされないので、別の名前にする。
- バックエンドの仮想環境はコンテナ内の `/opt/venv` にある（`/app` はマウントで上書きされるため）。
- 自動リロードはポーリングで監視している（`compose.yaml` の環境変数）。マウント越しに変更通知が届かない環境があるため、外さない。
