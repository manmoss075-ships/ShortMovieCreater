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
| `llm.py` | AIプロバイダーの切り替え。チャットモデルは必ず `get_chat_model()` から受け取り、動画は `generate_video()` で作り、作ってある動画は `edit_video()` で直し、読み上げの音声は `synthesize_speech()`（Gemini の TTS。モデルは `GEMINI_TTS_MODEL`）で作る |
| `media.py` | 画像・動画の加工（縮める、動画からコマを抜く、先頭だけ切り出す、mp4（H.264）に変換する）。ffmpeg を呼ぶ。ffmpeg はバックエンドのイメージに入っている |
| `layout.py` | 縦型（9:16）レイアウトの設定（`backend/layout.toml` を読む。書いていない項目は1項目単位で既定値）と、上部・下部の文字のレイヤーの描画（Pillow。帯・書体・禁則処理を含む）。動画ごとの文字の見た目（`TextStyles`）は `with_styles()` で設定に上書きする。中央の動画との重ね合わせは `media.py` が行う。フォント（Noto Sans CJK）はバックエンドのイメージに入っている |
| `youtube.py` | YouTube の動画の情報の取得と、範囲を指定したダウンロード。yt-dlp を呼ぶ。映像は作り直さずに切り出すため区切りのコマでしか切れないので、開始の15秒前から取り、`media.to_h264_mp4()` の変換で正確に切る（映像が遅れて始まれば、切れ目で作り直す取り方で取り直す）。失敗は種類を見分けて、利用者向けの文面の `YoutubeError` にする。yt-dlp が使う deno はバックエンドのイメージに入っている |
| `api_keys.py` | APIキーを返す。`backend/.env` にあればそれを、無ければ AWS Secrets Manager から取得する（boto3） |
| `progress.py` | 時間のかかる処理の途中経過をログに出す。AIの応答待ちは `log_progress()` で囲む |
| `logging_setup.py` | ログの設定。出力の直前でAPIキーを伏せ字にする。APIキーを新しい経路で扱うときは `hide_in_logs()` に登録する |
| `config.py` | 設定。環境変数または `backend/.env` から読む |

- ジョブが終わる（完了・失敗する）と、`JobRunner` が通知を足す（`services/notifications.py`。取り消したジョブは通知しない）。通知もメモリーにあり、再起動すると消える。画面は `GET /api/notifications` で一覧を取り、`POST /api/notifications/read` ですべて既読に、`DELETE /api/notifications` ですべて消す。
- ジョブは `DELETE /api/jobs/{ID}` で一覧から消せる（ファイルは消さない）。実行中なら `Job.cancelled` を立て、処理は区切りで `raise_if_cancelled()`、ffmpeg は `media` の `cancel` 引数で途中で止まる。止められない処理（動画生成AI）は終わるまで続き、結果は捨てる。素材は `DELETE /api/assets/{ID}` で `TRASH_DIR`（`backend/data/trash/assets/`）へ移す。
- 時間のかかる処理（動画の作成・修正、YouTubeからの取り込み、縦型の組み立て、Movie）は、ジョブにして裏のスレッドで進める。ジョブの土台は `services/job_runner.py` の `JobRunner` で、種類ごとに `services/video_job.py`・`services/youtube_import.py`・`services/layout_video.py`・`services/movie.py` が使う。開始・終了・失敗のログは土台がまとめて出すので、ジョブの中の処理は自分の仕事の詳細だけをログに出す。依頼の API はジョブをすぐ返し、画面は `GET /api/jobs`（全種類のジョブを新しい順に返す。種類は `kind` で見分ける）で状態を聞く。ジョブの記録はメモリーにあり、バックエンドを再起動すると消える。
- YouTube から取り込んだ動画は、AI を通さずに縦型（9:16）の動画に組み立てられる（`POST /api/videos/layouts`、`services/layout_video.py`）。上部（タイトル・アーティスト名）・中央（動画）・下部（固定表示の文字）の3つのレイヤーに分け、時間指定の字幕（`subtitles`）は字幕1つごとに透明な絵にして、ffmpeg の `enable` で指定した時間だけ重ねる。文字のレイヤーはジョブを始める前に描いて、収まらなければその場で 400 を返す。中央には素材の画像も置ける（依頼の `image_seconds` で動画の長さを決め、ジョブの中で `media.still_to_video()` で動画にしてから同じように組み立てる。画面のプレビューは `<img>` と、その長さの時計で進める `useLayoutPlayer(stillSeconds)` で見せる）。できた動画は Movie Editor の「できあがった動画」から使える。「画面いっぱいに使う」（依頼の `full_screen`）を点けると、中央の動画（画像）を 1080×1920 いっぱいに広げて（縦横比が違えばはみ出した分を切る）、上部・下部の文字は背景色を付けずに重ねる。縦長の素材を選ぶと最初から点く（`useLayoutForm` の `applySourceSize()`）。中央の動画（画像）の拡大率と上下・左右の位置（依頼の `framing`。Movie の写真と同じ `ImageFraming` で、枠（画面いっぱいなら全体）を覆って `zoom` 倍にし、はみ出した分の `x`・`y` 割のところを映す）は、編集画面のつまみか、プレビューを掴んで動かす・ホイールで変える（`composables/useLayoutFraming.ts`）。本番は `media.compose_layers()`、プレビューの1枚は `layout.compose_preview()`、画面は `framedImageBox()` で同じ計算をする。できた動画は AI の動画と同じく `backend/data/videos/` に置く。画面の編集画面（`components/LayoutForm.vue`）は、左で入力し、右の縦型のプレビュー（`components/LayoutPreview.vue`）に入力したそばから反映する。プレビューは `<video>` の上に CSS で文字を重ねたもので、位置と大きさは `GET /api/videos/layouts/styles` の `layout`（`layout.toml` の値）から、バックエンドと同じ式で決める（`modules/layoutPreview.ts`。式を変えるときは `layout.py` と両方を直す）。素材の音声（`audio`。`schemas/audio.py` の `OverlayAudio` で、音量・もとの音を残すか・繰り返すか・音声の何秒目から使うかを選べる）を重ねられ、プレビューでも動画と一緒に鳴らす（`composables/useOverlayAudioPreview.ts`）。重ねる音声を選ぶ欄は `components/OverlayAudioEditor.vue`（`composables/useOverlayAudio.ts`）で、アップロード・保存してある音声・Beat Editor で保存したビート（画面で WAV に書き出し、音声の素材として保存してから使う）から選ぶ。`POST /api/videos/layouts/preview` は同じ依頼に `at_seconds` を足して、その時刻のコマに文字のレイヤーを重ねた1枚（JPEG）を返す（材料は本番と同じ `_prepare()` で作るので、仕上がりと一致する）。
- 縦型の文字の見た目は、画面で保存できる（`GET`/`PUT`/`DELETE /api/videos/layouts/styles`、`services/layout_styles.py`、`backend/data/layout_styles.json`）。依頼に `styles` が無ければ、保存した見た目（無ければ `layout.toml`）で作る。
- 動画・画像・音声は、AI を通さずにタイムラインで組んで1本にできる（ヘッダーの「Movie」、`components/MoviePage.vue`・`components/MovieTimeline.vue`、`composables/useMovieEditor.ts`・`composables/useMoviePreview.ts`、計算は `modules/movie.ts`。依頼は `POST /api/movies`、`services/movie.py`）。映像のトラックは、作ってある動画・素材の画像・動画を隙間なく並べ（ドラッグで並べ替え、両端のドラッグで使う範囲を変え、再生位置で分ける）、音声のトラックは、音声の素材・保存したビート（アレンジ全体を1回分書き出して素材にする。`useOverlayAudio.ts` の `renderSavedBeat()`）を好きな位置に置く（重なる音声は段を分けて見せる）。音声の1回分は、もとの音声ファイルの長さを超えられず、その代わり繰り返す回数（`repeat`。ffmpeg の `aloop`）を選べる。向き（横 1920×1080・縦 1080×1920）と、動画のもとの音の音量（100%まで。Timeline の映像の見出しのフェーダーと消音のボタンで変える）と、映像のつなぎ目ごとの効果（映像のクリップの `transition` が、そのクリップの前のつなぎ目の効果。カット・フェード系・スライド系・ホイップパン・グリッチ。ffmpeg の `xfade` と `acrossfade` で前後を少し重ねて切り替え、ホイップパンのブレやグリッチの色ずれは切り替えている間だけ `enable` でかける。作り方は `services/movie.py` の `_media_transition()`。ボトムパネルの ✂ の横の ▾ で選ぶと、再生位置で分けてそこに入れる（再生位置がつなぎ目にあれば分けずに入れる。`splitWithTransition()`）。Timeline のつなぎ目の印 ◆ を押して選んでいれば、▾ でそのつなぎ目の効果を変える。▾ の一覧の上の「長さ」で切り替えの長さも選べる（分けて入れるときは先に長さを選んでから効果を選ぶ。つなぎ目を選んでいれば、押したときにその長さにする）。`media.concat_videos()` の `transitions` にリストで渡す。重ねた分だけ全体は短くなり、プレビューには出ない）を選べる。作るのは `media.concat_videos()` を、クリップの切り出し（`Clip` の `start`・`seconds`）と置いた音声（`PlacedAudio`。`adelay` で位置をずらして `amix`）に広げたもの。長さは600秒まで。Timeline の左クリックは、クリップを選ぶことと、押した位置に再生位置を置くことだけで（ドラッグしたときは再生位置を動かさない）、右クリックすると、その位置に対するメニュー（`components/MovieContextMenu.vue`。ここから再生・ここに動画・画像を挿入・ここに音声を置く・ここで分ける・切り替えを入れる・クリップを外す・動画を作る）を出す。挿入・音声を置くを選ぶと、足すものの一覧で選んだものをその位置に足す（`useMovieEditor` の `insertPlace`。映像はその位置でクリップを分けて入れ、「前後の切り替え」を選んでいれば入れた映像の前後2か所のつなぎ目にその切り替えを入れる。`Place` の `transition`）。足すものの一覧は、ボトムパネルの操作の行の左の、素材のアイコンのボタン（できあがった動画と素材の画像・動画。アイコンはヘッダーの素材のボタンと共通の `components/AssetsIcon.vue`）と ♪ のボタン（素材の音声と保存したビート）で開き、もう一度押すと閉じる。一覧から足したときは、続けて足せるよう、数値の欄が開いても一覧の見えている位置を保ち（`composables/useSourceListScroll.ts`）、Timeline のクリップを押すと数値の欄が見える位置に戻す。素材とできあがった動画は、見出しの行の切り替え（`components/MovieMediaSwitch.vue`）で片方だけを出す（最初は素材。1470×800 でカードが1段まるごと見えるように）。できあがった動画は、タスクの記録ではなく作った動画の一覧（`useVideoLibrary.ts`）から出す。素材は、切り替え・アップロード・画像を出す長さ・種類の切り替え・件数・「素材を整理する」・再読み込みを1行にまとめたすぐ下に並べる（`AssetGrid` の `head` スロットと、`.movie-sources` の CSS）。クリップが無いときは、プレビューの「素材を選ぶ」でもこの一覧を開ける。足したクリップが見えていなければ、見えるところまで Timeline を横にスクロールする（`useMovieEditor` の `addedKey`、`modules/movie.ts` の `scrollToShow()`。再生位置は動かさない）。「−」の隣の ⟷（全体を表示）で、中身の終わりまでが収まる倍率にする（`fitZoomPercent()`）。キーの ←→ で再生位置を0.1秒、Shift を付けると1秒動かす（ボタンにいるときも効き、入力欄・つまみ・選択欄では効かない）。画像は、一覧の「画像を出す長さ」で決めた秒数だけ出す（`useMovieEditor` の `imageSeconds`。既定は3秒で、置いたあとは両端のドラッグか数値の欄で変える）。タスクの画面の「この動画を Movie Editor に追加する」で、できあがった動画を映像のトラックの最後に足せる。映像のクリップを選ぶと、数値の欄の「つなぎ目の切り替え」で、そのクリップの前と後ろのつなぎ目の効果と長さ（`transition_seconds`。選ばなければ効果ごとの既定の長さで、最大5秒。前後の映像の短いほうの半分までに縮める。既定の長さは `services/movie.py` の `_default_transition()` と `modules/movie.ts` の `TRANSITION_DEFAULT_SECONDS` の両方に書く）も変えられる。タイムライン全体のクリアは、操作の行の右端の ⋯ のメニューにしまい、押すと確認を出す。写真・動画のクリップは、プレビューで掴んで動かすと映す位置が、ホイール（か数値の欄の「拡大」）で拡大率が変わる（`composables/useClipFraming.ts`。クリップの `framing`：画面いっぱいに広げて `zoom` 倍にし、はみ出した分の `x`・`y` 割のところを映す。null なら全体を収めて余りは黒。数値の欄の「画面いっぱいに広げる」で余白なく広げ、「全体を収める」で戻す）。できあがる動画とプレビューで同じ計算にするため、式は `media.framed_image_box()` と `modules/movie.ts` の `framedImageBox()` の両方にある（変えるときは両方を直す）。もとの大きさは `media.video_size()` が、回転の情報を見て、見える向きで返す。字幕のトラックには、操作の行の ✎（キーは T、右クリックのメニューの「ここに字幕を入れる」）で再生位置に字幕を入れ、数値の欄で文字・位置・長さを、Timeline のドラッグで位置と長さを変える（`modules/movie.ts` の `SubtitleClip`。依頼の `subtitles`）。字幕は時間が重なってはいけない（重なると赤い枠にし、作れない）。作るときは字幕1つごとに透明な絵にして（`layout.render_caption()`。向きごとの既定の大きさと位置は `services/movie.py` の `CAPTIONS` と `modules/movie.ts` の `MOVIE_CAPTION` の両方に書く）、`media.concat_videos()` の `overlays` で決めた時間だけ重ねる。つなぎ目を重ねて短くなった分は、字幕の時間も前にずらす（`media.transition_overlaps()`）。字幕の見た目（文字の大きさ・色・帯の色か帯なし）は動画全体で1つで、字幕を選んだときの欄の「すべての字幕の見た目」で変える（`useMovieEditor` の `captionStyle`、依頼の `caption_style`、`layout.py` の `CaptionStyle`）。大きさを選ばなければ向きごとの既定。大きさの範囲（20〜120）と帯の濃さ（70%）は `layout.py` と `modules/movie.ts` の両方に書く。プレビューは、再生位置の字幕を CSS で同じ位置・大きさに重ね、掴んで動かすとその字幕の置く場所（`position`。文字のかたまりの真ん中を画面の x・y 割のところに置く。null なら下寄りの真ん中。はみ出す分は内側に寄せる）が変わる（`composables/useCaptionDrag.ts`）。新しく入れる字幕は、すぐ前の字幕と同じ場所にする。編集の状態（クリップ・字幕と字幕の見た目・名前・向き・もとの音の音量。`modules/movieEdit.ts` の `MovieEdit`）は、変えるたびに少し待ってブラウザーの `localStorage` に保存し、画面を開いたときに戻す（`composables/useMovieDraft.ts`。読めない値は捨て、404 と分かった素材・動画のクリップは外して知らせる）。同じ状態を100回分控えて、⌘Z・⇧⌘Z（Ctrl+Z・Ctrl+Y）と操作の行の ↶・↷ で戻す・やり直す（`composables/useEditHistory.ts`。ドラッグや文字の入力は、画面の操作の切れ目で1回分にまとめる）。状態の項目を足すときは、`MovieEdit`・`parseMovieEdit()`・`useMovieEditor` の `readEdit()`・`writeEdit()` に足す。Timeline の映像のクリップの背景には、画像ならその画像を、動画なら使い始めの位置のコマを横に繰り返して出す。コマは画面の外の `<video>`（同時に2つまで）と canvas で小さく取り、もとの URL と秒ごとに使い回す（`composables/useClipThumbnails.ts`。左端をドラッグしている間は取り直さず、取れなければ名前だけにする）。プレビューは、再生位置にある映像のクリップを `<video>`（画像は `<img>`）で見せ、置いた音声を `<audio>` で一緒に鳴らす。
- ビートは、AI を通さずに画面で作る（ヘッダーの「Beats」→「Beat Editor」、`components/BeatMaker.vue`）。音を鳴らす・WAV に書き出すのは画面の Tone.js（`composables/useBeatAudio.ts`。書き出しは `Tone.Offline`。長さと形式は「出力」のボタンで開くダイアログで選ぶ）で、バックエンドはビート（マスの並び）の保存（`GET`/`POST`/`PUT`/`DELETE /api/beats`、`services/beat.py`、`backend/data/beats/<ID>.json`。削除は `TRASH_DIR` の `beats/` へ移す）と、WAV から mp3 への変換（`POST /api/beats/mp3`、`media.to_mp3()`）だけを受け持つ。同梱の音は `frontend/public/beat-samples/` にあり、`backend/tools/make_beat_samples.py` で合成したもの（他人の音源は使わない）。音程のある音（808ベース・エアホーン・ピアノ・シンセ）は、ファイルの高さ（`modules/beat.ts` の `INSTRUMENTS` の `root`。合成の高さと合わせる）から再生速度を変えて鳴らす。キック・スネア・ハイハットは種類がいくつもあり（`INSTRUMENTS` の `family`）、行の名前の横の ‹ › で、打ち込みを残したまま同じ仲間の別の種類に替えられる。行ごとのパッドは、押すかキー（`modules/beat.ts` の `PAD_KEYS`）で叩けて、先読みを待たずに鳴らす（`Tone.immediate()`）。「記録」を点けて再生中に叩くと、いちばん近いマスに打ち込む。1小節は32マス（32分音符）で、1小節16マスで保存してある前のビートは、読むときに1マスおきに置いて32マスにする（`services/beat.py` の `_upgrade()`）。ジャンル（Boom Bap・Trap・Drill・Reggae・Dancehall）を選ぶと、名前は残してそのジャンルの見本（テンポと1小節の打ち込み。`modules/beat.ts` の `GENRES`）に入れ替わり、ジャンルはビートと一緒に保存する（`genre`。前に保存したビートは null。One Drop の名前で保存したものは、読むときに Reggae にする）。
- Beat Editor の打ち込みは、画面の中央の Timeline（`components/BeatTimeline.vue`）の中で行う。上に小節・拍の目盛り、その下に行（音）ごとのレーンを並べ、マスは目盛りにそろえて置く。左の見出しの列（パッド・名前・‹ ›・音量・削除）は横にスクロールしても残る。横スクロールと拡大・縮小（− / +、Ctrl/⌘＋ホイール）ができ、1マスが細すぎる（`MIN_EDITABLE_STEP_PX` 未満）と見るだけになる。Timeline の長さは今は32小節（`DEFAULT_TIMELINE_BARS`）で、マスを押せるのはパターンの小節の範囲だけ、その先は点いたマスを薄く繰り返して見せる。小節・拍・秒・px の変換、目盛り、ズームは `modules/timeline.ts` の純粋関数で、スクロールとズームの状態は `composables/useTimelineView.ts` が持つ。レーンは `BeatTimeline` の `lanes` スロットで足す。
- Timeline の行（音）は、Drums・Bass・Melody・FX などの Track ごとにまとめて並べる。画面の状態は `pattern.rows`（音の行。どの Track に属すかを `trackId` で持つ）と `pattern.tracks`（Track。名前・音量・ミュート・ソロ・開閉）に分けて持つ。既定の分け方は `modules/beat.ts` の `trackKindOf()`（ドラムの音→Drums、808ベース→Bass、ピアノ・シンセ→Melody、エアホーン→FX）で、ジャンルの見本を選んだときや保存したビートを開いたときに `assignTracks()` で振り分ける。Track の見出しで開閉・名前の変更・ミュート（M）・ソロ（S）・音量・音の追加・削除ができ、再生と書き出しの音量は行の音量×Track の音量（`trackGain()`。ミュートの Track と、ソロがあるときのソロでない Track は鳴らさない）。アレンジ表示では Track の見出しの ▶ で、その Track だけを（ミュート・ソロにかかわらず）鳴らせる（`PlayScope` の `trackId`）。試し鳴らしとパッドはミュート・ソロにかかわらず鳴らす（`auditionGain()`）。行の上限は `MAX_ROWS`、Track の上限は `MAX_TRACKS`。Track の名前・音量・ミュート・ソロは、ビートと一緒に保存する（開閉は保存しない）。
- ビートはパターンを複数持ち、Timeline を「アレンジ」と「パターン編集」の2つの表示で切り替える。保存の形（`backend/app/schemas/beat.py`）は `{name, bpm, genre, patterns, tracks}` で、パターンは `{id, name, bars, rows}`（`rows` は音の行 `BeatRow`）、Track は `{id, name, volume, muted, solo, clips}`、Clip は `{id, start_step, length_steps, pattern_id か asset_id のどちらか1つ, offset_seconds}`（位置と長さは Timeline の頭からの32分音符のマス。パターンの Clip は、パターンより長ければ繰り返す）。Timeline 全体（いちばん後ろの Clip の終わり）は `MAX_TIMELINE_SECONDS`（180秒）まで。`asset_id` は音声の素材だけで、保存するときに確かめる。前の形（`bars` と行の `tracks`）のビートは、読むときに `services/beat.py` の `_upgrade()` で「パターン1つ＋Drums の Track 1つ＋頭に置いた Clip 1つ」にする。1つのパターンは1つの Track に属し（その Clip を置いた Track。画面では `PatternState.trackId`）、その Track の音量・ミュート・ソロで鳴る。ジャンルの見本と新しいビートは、Drums・Bass・FX など種類ごとのパターンを各 Track の頭に置く。アレンジ表示は Track のレーンに Clip を帯（`components/BeatClipBand.vue`。名前とマスの縮図）で出し、帯を押すとそのパターンの編集表示に移る。パターン編集表示は、編集中のパターンの行をその Track の下に出す。Timeline の長さはアレンジの長さ＋`TIMELINE_MARGIN_BARS`（`modules/timeline.ts` の `timelineBars()`）。再生と書き出しは `PlayScope`（アレンジ全体か1つのパターンか、アレンジ表示で目盛りをドラッグして選んだ範囲。範囲は小節の区切りで、Shift で拍の区切り）で、どのマスで何を鳴らすかは `modules/beat.ts` の `hitsAt()` が決める。書き出しはダウンロードか音声の素材への保存（両方も可）を選べ、範囲を書き出すときはファイル名に範囲（「 bars 3-4」）を付ける。Shorts の「重ねる音声」で保存したビートを選ぶと、アレンジ全体を書き出して使う（`composables/useOverlayAudio.ts`）。
- 台本は、動画を作るエージェントにそのまま渡す前提の場面設計として書かせる（`schemas/script.py`）。動画全体のテーマ・映像のスタイル・人物の共通設定（`characters`）と、場面ごとの役割（`scene_purpose`）・ナレーション・字幕・映像の描写・被写体・動作・環境・カメラ・スタイル、動画生成AIにそのまま渡す英語の `video_prompt` を持つ（`video_prompt` 以外は台本の言語）。場面の番号は並び順、全体の長さは場面の秒数の合計で、どちらも保存しない。`video_maker` は場面の `video_prompt`・ナレーション・字幕の文で時刻表を組み、全体のスタイルと人物の設定を添えて、今は1回で動画にする。ナレーターの声と字幕の有無は台本に入れず、台本ができたあとに画面で選んで `POST /api/videos` に台本と一緒に渡す。
- 1つの場面だけを作り直すときは、`POST /api/scripts` に `scene_index` を付ける。AIが何を返しても、ほかの場面・全体の設定・その場面の秒数は今のまま残す（`services/script.py` の `_replace_scene()`）。前の形（場面が narration・visual・seconds だけ）で保存した台本は、読むときに今の形にする（`services/saved_script.py` の `_upgrade()`）。
- 台本の依頼には、動画の向き（`orientation`。縦型が既定）を付ける。AIはその向きの画面に合わせて場面の構図と `video_prompt` を書く（`agents/script_writer.py` の「画面の向き」）。向きは保存する台本にも残し（前に保存した台本は縦型）、AI Video の画面では動画の向きの初期値にする（ほかの向きを選ぶと、構図が合わないことを知らせる）。`VideoOrientation` は `schemas/orientation.py` にある（`schemas/video.py` が `schemas/script.py` を読むため）。
- 台本の依頼には、任意の詳細設定（`details`。登場人物・背景・口調・映像の見た目・始まり・終わり方。`schemas/script.py` の `ScriptDetails`）を付けられ、書いた項目だけを依頼文に入れる。画面では「追加の指示」の下の「詳細設定（任意）」で、動画の長さと一緒に入れる（項目の名前と欄に薄く出す例は `modules/scenarioExample.ts`）。
- 台本を作るAIのプロバイダーは、依頼の `provider` → 画面の「設定」で保存した値（`GET`/`PUT /api/settings`、`backend/data/settings.json`、`services/app_settings.py`）→ 環境変数 `LLM_PROVIDER` の順に決まる。台本の画面からは選ばない。
- 台本を書く言語（`script_language`。英語 `en` が既定で、日本語 `ja` も選べる）も、画面の「設定」の「台本の作成」で選んで同じファイルに保存する。依頼の `language` が無ければ保存した値を使う。動画の依頼（`POST /api/videos`）も `language` が無ければ保存した値を使い、`video_maker` がその言語で読み上げ・字幕を作るよう依頼文に入れる。
- 台本は画面で手直しできる。AIに書き直してもらうときは、同じ `POST /api/scripts` に今の台本（`current_script`、手直しを含む）と指示（`revision_instructions`）を付ける。指示が空なら別の案を作る。
- 台本の作成と動画の作成は画面を分けている。台本は「Scenario」の画面で作って保存し（`GET`/`POST`/`PUT`/`DELETE /api/saved-scripts`、`services/saved_script.py`、`backend/data/scripts/<ID>.json`。削除は `TRASH_DIR` の `scripts/` へ移す）、「AI Video」の画面で保存した台本を選んで動画にする。保存する台本には、作ったときの条件（テーマ・長さ・追加の指示・詳細設定）と参考素材のID（`asset_ids`）も残し、動画の依頼には同じ参考素材を同じ順で渡す。
- ナレーションは、AI に台本を書かせてから音声にする（ヘッダーの「Movie」→「Narration」、`components/NarrationPage.vue`・`composables/useNarration.ts`、計算は `modules/narration.ts`）。台本（`schemas/narration.py` の `NarrationScript`。タイトル・全体の声の調子・行ごとの開始の時刻と文章と読み方。声への指示は英語）は `POST /api/narrations/scripts` で `agents/narration_writer.py` が書く（すぐ返す。保存はしない）。テーマか、Scenario で保存した台本（`scenario`。場面の時刻とナレーションに合わせて書かせ、長さは台本の合計）のどちらかが要る。画面で手直しした台本を `POST /api/narrations` に送ると、ジョブ（`kind` は `narration`、`services/narration.py`）が行ごとに `synthesize_speech()` で音声にし、それぞれの時刻に置いて（前の行と重なれば後ろへずらす）`media.arrange_speech()` で1本の mp3 にし、音声の素材として保存する（`services/asset.py` の `save_audio_file()`）。声は `NarrationVoice`（Gemini の声の名前）から選ぶ。
- AI Video の依頼に `narration_asset_id`（音声の素材）を付けると、動画を作るAIには読み上げさせず（依頼文のナレーターを None にし、場面の読み上げる文を渡さない。字幕は今までどおり）、できた動画にその音声を `media.add_audio()` で重ねる（もとの動画の BGM・環境音は残す。映像は作り直さない）。画面では AI Video の「ナレーションの音声」で選ぶ。ナレーションのタスクの画面の「このナレーションを Movie Editor に追加する」で、Movie の音声のトラックの再生位置にも置ける（`useMovieEditor` の `addAsset()`）。
- 作ってある動画の修正も同じジョブの仕組みで進める。`POST /api/videos/{動画ID}/edits` が、もとの動画を入力にして直した動画を作る新しいジョブを返す（もとの動画は残る）。もとの動画は、ジョブの記録ではなく保存した情報から探すので、再起動したあとも直せる。縦型・Movie の動画（`kind` が `layout`・`movie`）は 400 で断り、種類の分からない動画（`unknown`）は受け付ける。
- 作った動画（`backend/data/videos/<ID>.mp4`）の横には、`<ID>.json` に名前・種類（`VideoKind`。`ai`・`ai_edit`・`layout`・`movie`・`unknown`）・向き・長さを残す（`services/video.py`）。動画を保存するときは `save_video_file()` に `title` と `kind` を渡す。情報の無い前の動画は、最初に一覧を取るときにファイルから向きと長さを読み、種類は `unknown`、名前は空で残す。一覧は `GET /api/videos`（動画ファイルの日時の新しい順。読めない動画は飛ばす）、名前の変更は `PATCH /api/videos/{ID}`（決まりは素材と同じ）、削除は `DELETE /api/videos/{ID}`（情報と一緒に `TRASH_DIR` の `videos/` へ移す）。
- 素材（画像・動画・音声）は `POST /api/assets` で受け取り、`backend/data/assets/` に保存する（アップロードしたときのファイル名は `<ID>.json` の `filename` に残す）。素材の名前（`title`）は `PATCH /api/assets/{ID}` で付けられる（200文字まで。空なら消してファイル名の表示に戻す。`artist` と `filename` は残す）。音声（MP3・WAV・M4A・AAC・OGG）は AI の参考にはできず、Movie や縦型の動画に重ねるのに使う。YouTube の動画の一部（90秒まで）も、`POST /api/assets/youtube` で取り込みのジョブにして素材にできる（取り込む前の確認は `GET /api/assets/youtube/info`）。台本と動画の依頼には素材のIDを `asset_ids` で付け、並び順を「参考1」「参考2」…の番号として両方のエージェントに同じ順で渡す。AIに渡す形への加工（台本用は画像と動画のコマ、動画用は縮めた画像と先頭3秒の動画）は `services/asset.py` が行い、エージェントは加工済みのものを受け取る。
- 基底クラス・抽象クラスは先に作らない。同じコードが実際に2か所に現れてから共通化する。
- テストは AI も AWS も YouTube も呼ばない（`get_chat_model` や `youtube.fetch_info` などを差し替える）。ffmpeg は本物を使う。

## フロントエンドの構成

呼び出しは `entrypoints → components → composables → modules` の一方向。`types` はどこからでも使える。

| 場所（`frontend/src/`） | 役割 |
| --- | --- |
| `entrypoints/` | 起動の入口（`main.ts`）と全体のCSS |
| `components/` | Vue のコンポーネント。表示と入力の受け渡しだけ。処理は `composables` を呼ぶ |
| `composables/` | 画面の状態とAPI呼び出しなど、処理の組み立て。`useXxx` という名前にする |
| `modules/` | 純粋関数と定数。Vue も `fetch` も使わない |
| `types/` | 型の定義 |

- 画面はヘッダーのメニュー（`components/HeaderMenu.vue`。項目は `modules/navigation.ts` の `MENUS`）で切り替える。メニューは「Beats」（Beat Editor）・「Movie」（Movie Editor＝タイムラインで動画を組む・Import＝YouTubeの動画を取り込む・Shorts＝取り込んだ動画か画像に文字・字幕を入れて縦型にする（画面の中の名前・URL は `vertical`）・Scenario＝台本を作って保存する（画面の中の名前・URL は `script`）・Narration＝ナレーションの台本をAIに書かせて音声にする（`#/narration`）・AI Video＝保存した台本を選んで AI 動画を作る）で、押す（マウスなら重ねる）と中の項目が下に開く。項目には短い説明（`description`）を添え、AIを使う画面の前には区切りの見出し（`heading`。料金がかかることを伝える）を入れる。今いる画面の名前もメニューに出す（「Movie / Shorts」。幅が狭ければ出さない）。その横に、中の項目を持たない直接のリンク「Videos」（作った動画）と「Jobs」（タスクの一覧。実行中の数を出す）を並べる（`HEADER_LINKS`）。メニューの項目は今ある機能だけを載せ、機能ができたら足す。「Import」からは、画面の中のリンクで「Scenario」にも移れる（`composables/useNavigation.ts`）。台本の画面（`components/ScriptForm.vue`、`composables/useScriptForm.ts`）の入力値と、AI Video の画面（`components/AiVideoPage.vue`、`composables/useAiVideo.ts`）で選んでいる台本は、互いの画面から開けるよう関数の外に1つだけ持つ（保存した台本の一覧は `composables/useSavedScripts.ts`、`components/SavedScriptList.vue`）。最初に開く画面はホーム（`#/home`）で、ヘッダーの題字（ShortMovieCreater）を押しても戻る。ヘッダーの右端には、素材のアイコンのボタン、通知のベル（`components/NotificationBell.vue`、`composables/useNotifications.ts`。タスクの一覧の状態が変わったら通知を取り直し、開くと既読にし、通知を押すとそのタスクを開く）と設定の歯車がある。歯車で開く設定のページには「全般」「使い方」のタブがある。開いているタブは URL の `#/home`・`#/videos`・`#/create/youtube`・`#/script`・`#/narration`・`#/create/script`（AI Video）・`#/vertical`・`#/beats`・`#/movie`・`#/jobs`（前の `#/tasks` も開ける）・`#/assets`・`#/settings`・`#/settings/guide` などに合わせるので、再読み込みや「戻る」でも保たれる。ルーターのライブラリは使っていない。
- ホーム（`components/HomePage.vue`）は、上から YouTube の URL の欄・ほかの始め方3つ（Movie Editor・Shorts・Scenario）・編集の続き（Movie Editor に自動保存があるときだけ。`useMovieDraft.ts` の `savedMovieEdit`）・最近作った動画4本を並べる。YouTube の欄（`components/YoutubeImport.vue`）は Import の画面と使い回し、出す・出さないは `modules/youtube.ts` の `SHOW_YOUTUBE_IMPORT` の1か所で決める。
- 作った動画の画面（`#/videos`、`components/VideosPage.vue`）は、縦長のカード（`VideoGrid.vue`）を新しい順に並べ、押すとダイアログ（`VideoDialog.vue`）で再生・Movie Editor への追加・ダウンロード・名前の変更・削除・AIでの修正ができる。一覧は `composables/useVideoLibrary.ts` に1つだけ持ち、ホーム・Movie Editor・タスクの画面と同じものを見る。「AIで直す」は、AIで作った動画と、種類の分からない15秒以下の動画にだけ出す（長い動画を有料のAIに送らないため。`modules/video.ts` の `canEditWithAi()`）。何十本も並べるときは、見えてから読み込む `SavedVideoThumbnail.vue` を使う。
- 画面の文言は英語と日本語の2つの言語で出す（表示言語）。文言は使う場所に `{ en: '…', ja: '…' }`（`modules/i18n.ts` の `Localized`）で並べて書き、`composables/useLocale.ts` の `t()` で今の言語のほうを選ぶ（翻訳のライブラリは使わない）。`modules/` は純粋に保つため、文言は `Localized` のまま返し、呼ぶ側で `t()` する。バックエンドが返すエラーの文面は日本語のまま、`t()` に文字列を渡すとそのまま出る。表示言語は設定のページの「表示言語」で選び、`settings.json` の `ui_locale`（`en`・`ja`・null）に保存する。null（既定）ならブラウザーの言語（日本語なら日本語、それ以外は英語）に合わせる。画面を開いたときに `loadPreference()` で読む。文言を足すときは、必ず英語と日本語の両方を書く。
- 画面に出す文（バックエンドが返すエラーも）には、「バックエンド」・ファイルの置き場所・`docker compose` のコマンドを書かない。調べ方は、設定のページの「困ったとき」（`components/SettingsPage.vue` の `COMMANDS`）だけに置き、ほかの文からはそこへ案内する（例外は、書く場所を伝えるAPIキーの `backend/.env`）。アプリの本体につながらないときの文は、`modules/apiError.ts` の `CANNOT_CONNECT` を使う。
- 色は必ず `entrypoints/index.css` の `:root` の変数から使い、薄くするときは `color-mix()` を使う（例外は、動画・画像の背景の黒と、できあがる動画に出る色）。主役は動画なので、画面は無彩色に近い墨色にし、強調は色ではなく明るさでする。主役のボタン（`--accent` の面）は1画面に1つ（Movie Editor だけは、▶ と「動画を作る」の2つ）。`--time`（赤）は再生位置の線と録音中だけに使う。光・グラデーションと、何もしていないのに動く飾りは付けない（Beat Editor の機械の質感は残す）。
- フォームの外の、主役でないボタンには `.quiet-button` を使う。
- フッターは、スクロールが要る画面でだけ出す（`composables/usePageOverflow.ts`。フッターを除いた高さで決めるので、出し入れで点滅しない）。
- 設定のページの「使い方」のタブ（`components/GuidePage.vue`）の手順と画像は `modules/guide.ts` に書き、画像は `frontend/public/guide/` に置く。手順の文は1つにつき簡潔な一文にする。
- 保存してある素材の一覧は `components/AssetGrid.vue` に1つだけ作り、素材のタブ・台本の参考素材（ライブラリから選択）・Import の画面（取り込み済みの動画。`limit` で直近の数件だけを軽く並べ、「すべて見る」で全件）・Shorts の画面（縦型にする動画を選ぶ）・Movie の足すものの一覧などで使い回す。カードの下に名前と日時を出す。種類の文字・ダウンロード・名前の変更・削除は、`manage` を付けた素材の画面だけに出し、選ぶための一覧には代わりに「素材を整理する」のリンクを出す（`limit` を付けた一覧を除く）。変えた名前と削除は、開いたままのほかの一覧にも反映する（`useAssetLibrary.ts`）。種類が2つ以上あれば種類の切り替えを、`searchable` を付ければ名前で絞る欄も出す（素材の画面・Shorts・Scenario。計算は `modules/asset.ts` の `filterAssets()`。絞り込んでも、選んである参考素材は外れない）。
- タスク（ジョブ）を依頼したら、どの種類も「Jobs」の画面に移ってそのタスクを開く（`useJobs` の `addJob`）。依頼したあとの進み具合と結果の扱い（縦型にする、参考に足すなど）はタスクの画面が受け持ち、作成の画面はジョブを見張らない。
- Import の画面（`components/YoutubePage.vue`）で新しく取り込んだ動画は、台本の参考には足さない。縦型にする編集は Shorts の画面（`components/VerticalPage.vue`、`#/vertical`）が受け持つ。取り込みのタスクの画面・Import の画面の「取り込み済みの動画」・Shorts の画面の一覧のどこから動画を選んでも、Shorts の画面が編集画面に切り替わる（`composables/useYoutubeWorkspace.ts`。Shorts の画面で画像・動画をアップロードしても、素材として残してそのまま編集画面に移る。「選び直す」で選ぶ画面に戻る）。
- YouTube から取り込んだ素材は、もとの動画のタイトルとチャンネル名を `backend/data/assets/<ID>.json` に残し、素材の `title`・`artist` として返す（取り込み済みの一覧の見分けと、縦型のフォームの初期値に使う）。`title` は利用者が付けた名前で上書きされ、Shorts のタイトル欄の初期値も付けた名前になる（`useYoutubeWorkspace.ts`）。

## 規則

- 依存関係は必ず上のコマンドで追加し、ロックファイルも一緒にコミットする。`pip install` は使わない。
- APIのパスは `/api/` で始める。フロントエンドは `/api/...` を相対パスで呼ぶ（Vite がバックエンドへ中継する）。
- 変更したら、コンテナを起動して実際に動くことを確認してから完了とする。
- コミットは `commit` スキル（`.claude/skills/commit/`）の手順に従う。pushは頼まれたときだけ行う。

## 注意点

- ルートの `.gitignore` は Python 用で、`lib/`、`dist/`、`build/` を無視する。フロントエンドに `src/lib/` を作るとコミットされないので、別の名前にする。
- バックエンドの仮想環境はコンテナ内の `/opt/venv` にある（`/app` はマウントで上書きされるため）。
- 自動リロードはポーリングで監視している（`compose.yaml` の環境変数）。マウント越しに変更通知が届かない環境があるため、外さない。
