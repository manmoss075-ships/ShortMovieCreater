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

`-d` を付けて起動した場合、バックエンドのログは次のコマンドで流れて見えます。台本作成の進み具合（開始、使うモデル、AIの応答、完了・失敗）が出ます。

```bash
docker compose logs -f backend
```

さらに詳しく（AIへの依頼文と応答まで）見たいときは、`backend/.env` に `LOG_LEVEL=DEBUG` を書いて `docker compose restart backend` します。

停止は `Ctrl+C`、コンテナの削除は `docker compose down` です。

## 使い方

画面の上部のタブは「動画を作成」「タスク」「素材」の3つです。「動画を作成」の中で、さらに「台本を作る」「YouTubeから取り込む」を切り替えます。
時間のかかる処理（動画の作成・修正、YouTubeからの取り込み、縦型の組み立て）は裏で進み、「タスク」に並びます。

### 台本を作る（AIを使う）

1. テーマなどを入れて「台本を作成」を押す。
2. 出てきた台本を確かめる。各欄（タイトル、場面ごとの長さ・ナレーション・映像）は直接書き換えられ、場面の追加・削除もできる。
   AIに直してもらうときは「AIに台本を直してもらう」に指示を書いて押す（空のまま押すと、同じ条件で別の案を作る）。
   手で直した内容は、AIの書き直しにも動画の作成にもそのまま渡る。
3. 台本の下に出る「動画を作る」で、動画用の設定を選んで「動画を作成」を押す。
   - 向き: 縦型（9:16・1080×1920）か横型（16:9・1920×1080）
   - ナレーターの声: 女性か男性
   - 字幕: 入れると、ナレーションの文章がそのまま画面に出る

「参考にする画像・動画（任意）」では、「新しくアップロード」か「保存済みから選ぶ」（`backend/data/assets/` にある素材）を選べます。
参考は台本と動画の両方に、同じ番号で渡ります。

### YouTubeから取り込んで縦型（9:16）の動画にする（AIを使わない）

YouTube の動画の一部を、AI を通さずに Instagram 向けの縦型動画（1080×1920）に仕上げます。APIキーは要りません。

1. 「新しく取り込む」か「取り込み済みを使う」を選ぶ。
   - 新しく取り込む: 動画の URL（`youtube.com/watch?v=…`、`youtu.be/…`、`youtube.com/shorts/…`）を入れて「読み込む」を押す。
     埋め込みプレーヤーとシークバーが出るので、つまみを動かして範囲（60秒まで）を決め、「この範囲を取り込む」を押す。
     「タスク」に移り、取り込みが進む。取れる最高画質でダウンロードし、mp4（H.264・AAC）に変換して `backend/data/assets/` に保存する。4K の動画だと、60秒で数分かかる。
   - 取り込み済みを使う: `backend/data/assets/` にある動画から「この動画を使う」で選ぶ。
2. 「縦型動画にする」（新しく取り込んだときは、取り込みが終わったタスクの画面に、取り込み済みを使うときは、この画面の下に出る）に、タイトル・アーティスト名（取り込んだ動画なら、YouTube のタイトルとチャンネル名が入る）と、下部の文字（歌詞・字幕・楽曲情報など）を入れて「縦型動画を作成」を押す。
3. 上部にタイトルとアーティスト名、中央に動画（幅いっぱい）、下部に文字を置いた動画ができる。下部の文字は動画の間ずっと出る。

- 非公開・メンバー限定・年齢制限・地域制限・ライブ配信中の動画は取り込めない（理由は画面に出る）。
- 「字幕を細かく設定」を入れると、タイトル・アーティスト名・下部の文字ごとに、文字の大きさ・文字の色・文字の背景（帯）の色・フォント（ゴシック体・明朝体と、それぞれの太字）をその動画だけ変えられる。初期値は `backend/layout.toml` の値。
- 上部の高さ、背景色、文字の見た目の既定値、行数の上限などは `backend/layout.toml` で変えられる（全動画で共通。書き換えたら次の組み立てから反映される）。
- 文字が収まらないときは、組み立てを始める前に理由が出る。
- できた動画は `backend/data/videos/` に保存される。

### 設定

画面右上の「設定」では、バックエンドとの接続状況を確かめられます（つながらないときは「設定」ボタンに赤い印が出ます）。
また、台本を作るAI（OpenAI か Gemini）を選んで保存できます。保存した値は `backend/data/settings.json` に残り、次に台本を作るときから使われます。
保存していなければ、`backend/.env` の `LLM_PROVIDER`（既定は openai）を使います。動画を作るAIは常に Gemini です。

### 素材

保存してある素材（アップロードした画像・動画と、YouTube から取り込んだ動画）を一覧し、「台本を作る」の参考に選んだり外したりできます。

### 注意

- 台本は OpenAI か Gemini、動画は Gemini（Gemini Omni Flash）で作るので、動画まで作るには `GEMINI_API_KEY` が必要です。
- 1回で作れる動画は3〜15秒です。台本の長さも15秒までにしてあります。
- 作った動画（mp4）は `backend/data/videos/` に保存されます。

## AIのAPIキー

`backend/.env.example` を `backend/.env` にコピーし、使うプロバイダーのAPIキーを書きます。

```
OPENAI_API_KEY=sk-...
GEMINI_API_KEY=...
```

書き換えたら `docker compose restart backend` で読み直します。`backend/.env` は git に含まれません。
使うモデルも同じファイルで変更できます。

### AWS Secrets Manager から取得する場合

`backend/.env` のAPIキーが空のプロバイダーは、AWS Secrets Manager から取得します。
手元の `~/.aws` の認証情報を使うので、`default` 以外のプロファイルを使う場合は指定して起動します。

```bash
AWS_PROFILE=プロファイル名 docker compose up --build
```

シークレットの名前とリージョンも `backend/.env` で変更できます。

## 構成

| ディレクトリ | 内容 |
| --- | --- |
| `backend/` | Python 3.13 + FastAPI。依存関係は uv で管理（`pyproject.toml` / `uv.lock`） |
| `frontend/` | TypeScript + Vue + Vite。依存関係は npm で管理（`package.json` / `package-lock.json`） |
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
