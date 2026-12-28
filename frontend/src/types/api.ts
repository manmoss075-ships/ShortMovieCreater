// バックエンドと受け渡しする型

// 場面が動画全体の中で担う役割。バックエンドの ScenePurpose と同じ値
export type ScenePurpose = 'hook' | 'introduction' | 'development' | 'climax' | 'ending'

// 複数の場面に出る人物などの共通の設定
export type Character = {
  name: string
  appearance: string
}

// 台本の1場面。動画生成AIが1カットとして作れるよう、映像の中身まで持つ。場面の番号は並び順
export type Scene = {
  seconds: number
  scene_purpose: ScenePurpose
  narration: string
  subtitle: string
  visual_description: string
  subject: string
  action: string
  environment: string
  camera: string
  visual_style: string
  // 動画生成AIにそのまま渡す、英語のプロンプト
  video_prompt: string
}

// 台本。動画全体で共有する設定と、場面の一覧。全体の長さは場面の秒数の合計
export type Script = {
  title: string
  theme: string
  visual_style: string
  characters: Character[]
  scenes: Scene[]
}

// 台本の詳細設定（任意）。バックエンドの ScriptDetails と同じ形。どれも空でよい
export type ScriptDetails = {
  characters: string
  setting: string
  tone: string
  visual_style: string
  opening: string
  ending: string
}

// 保存する台本。台本のほかに、作ったときの条件と参考素材のIDも残す。バックエンドの SavedScriptInput と同じ形
export type SavedScriptInput = {
  script: Script
  theme: string
  duration_seconds: number
  // 台本を作ったときの動画の向き。AI Video の画面で、動画の向きの初期値にする
  orientation: VideoOrientation
  instructions: string
  details: ScriptDetails
  // 並び順が「参考1」「参考2」…の番号
  asset_ids: string[]
}

// 保存してある台本。バックエンドの SavedScript と同じ形
export type SavedScript = SavedScriptInput & {
  id: string
  // 最後に保存した日時。ISO 8601
  updated_at: string
}

// 台本を作るAI
export type Provider = 'openai' | 'gemini'

// 台本を書く言語。バックエンドの ScriptLanguage と同じ値
export type ScriptLanguage = 'en' | 'ja'

// 画面の表示言語。バックエンドの UiLocale と同じ値
export type UiLocale = 'en' | 'ja'

// 画面の「設定」で変えられる値。バックエンドの AppSettings と同じ形
export type AppSettings = {
  script_provider: Provider
  script_language: ScriptLanguage
  // null ならブラウザーの言語に合わせる
  ui_locale: UiLocale | null
}

// 素材（アップロードした画像・動画・音声、YouTube から取り込んだ動画）。音声は AI の参考には使えない
export type AssetKind = 'image' | 'video' | 'audio'

export type Asset = {
  id: string
  kind: AssetKind
  mime_type: string
  url: string
  // 保存した日時（YouTube の動画なら取り込んだ日時）。ISO 8601
  created_at: string
  // 素材の名前。もとの動画のタイトルか、利用者が付けた名前。無ければ空
  title: string
  // もとの動画のチャンネル名（YouTube から取り込んだ動画だけ）。無ければ空
  artist: string
  // アップロードしたときのファイル名。無ければ空
  filename: string
}

// 動画の向き。バックエンドの VideoOrientation と同じ値
export type VideoOrientation = 'vertical' | 'horizontal'

// ナレーターの声。バックエンドの NarratorVoice と同じ値
export type NarratorVoice = 'female' | 'male'

// 動画の種類（どうやって作ったか）。ai は台本からAIで作った、ai_edit はAIで直した、layout は Shorts、movie は Movie Editor、
// unknown は種類を残していなかったころに作ったもの。バックエンドの VideoKind と同じ値
export type VideoKind = 'ai' | 'ai_edit' | 'layout' | 'movie' | 'unknown'

export type Video = {
  id: string
  url: string
  orientation: VideoOrientation
  aspect_ratio: string
  width: number
  height: number
  duration_seconds: number
  // 動画の名前。作ったときのタスクの名前か、利用者が付けた名前。無ければ空
  title: string
  kind: VideoKind
  // 保存した日時。ISO 8601
  created_at: string
  // 書き出した作品のID。作品から作った動画でなければ null（作品を消しても残る）
  project_id: string | null
}

// 作品の一覧に出す絵。素材か動画（url）の、at_seconds 秒目を見せる
export type ProjectCover = { url: string; at_seconds: number }

// 保存する作品の中身。バックエンドの ProjectInput と同じ形。edit の形は modules/project.ts が決める
export type ProjectInput = {
  title: string
  orientation: VideoOrientation
  seconds: number
  cover: ProjectCover | null
  edit: Record<string, unknown>
  // AIに動画を作ってもらうための台本と、AIに頼んで待っているもの。形は modules/projectAi.ts が決める。無ければ省く
  ai_script?: Record<string, unknown> | null
  ai_waits?: Record<string, unknown>[]
}

// 作品の一覧に出す項目。日時はどれも ISO 8601
export type ProjectSummary = Omit<ProjectInput, 'edit' | 'ai_script' | 'ai_waits'> & {
  id: string
  created_at: string
  // 最後に保存した日時。上書きするときに base_updated_at として、受け取った文字列のまま返す
  updated_at: string
  edited_at: string
  // この作品から作った動画のID。新しい順
  exports: string[]
  // 最後に書き出したあとに、編集の中身が変わったか
  changed: boolean
}

export type Project = ProjectSummary & Pick<ProjectInput, 'edit' | 'ai_script' | 'ai_waits'>

// 裏で進むジョブの状態。バックエンドの JobStatus と同じ値
export type JobStatus = 'running' | 'done' | 'failed'

// 動画を作るジョブ。画面では「タスク」と呼ぶ
export type VideoJob = {
  id: string
  kind: 'video'
  status: JobStatus
  title: string
  orientation: VideoOrientation
  created_at: string
  elapsed_seconds: number
  // 修正のタスクなら、もとにした動画のID。新しく作ったタスクは null
  source_video_id: string | null
  // 重ねたナレーションの音声の素材のID。重ねていなければ null
  narration_asset_id: string | null
  video: Video | null
  error: string | null
}

// 取り込む前に確かめる、YouTube の動画の情報
export type YoutubeInfo = {
  video_id: string
  url: string
  title: string
  channel: string
  duration_seconds: number
  thumbnail_url: string | null
}

// YouTube の動画の一部を、参考の素材として取り込むジョブ
export type YoutubeImportJob = {
  id: string
  kind: 'youtube_import'
  status: JobStatus
  // 動画のタイトル。取得できるまでは URL
  title: string
  // チャンネル名。取得できるまでは空文字
  channel: string
  url: string
  start_seconds: number
  end_seconds: number
  created_at: string
  elapsed_seconds: number
  asset: Asset | null
  error: string | null
}

// 縦型レイアウトの文字の書体。gothic はゴシック体、mincho は明朝体
export type FontFamily = 'gothic' | 'mincho'

// 縦型レイアウトの文字の見た目。バックエンドの TextStyleOverride と同じ形
export type TextStyle = {
  size: number
  color: string
  family: FontFamily
  bold: boolean
  // 文字の後ろに敷く帯の色。空文字なら帯なし
  highlight: string
  // 文字の周りに黒い影を付けるか。無ければ付けない
  shadow?: boolean
}

// 時間指定の字幕を出す場所。center_lower は中央の動画の下寄り、center_middle は中央の動画の真ん中、bottom は下部
export type SubtitlePosition = 'center_lower' | 'center_middle' | 'bottom'

// タイトル・アーティスト名・下部の文字・時間指定の字幕の見た目。バックエンドの TextStyles と同じ形
export type TextStyles = {
  title: TextStyle
  artist: TextStyle
  bottom: TextStyle
  // 下部の文字の上下の位置（px）。0 で真ん中、マイナスで上（中央の動画の側）
  bottom_shift_y: number
  subtitle: TextStyle
  subtitle_position: SubtitlePosition
}

// 文字の見た目の既定。バックエンドの LayoutStylesInfo と同じ形
export type LayoutStylesInfo = {
  // 今の既定の見た目。画面で保存した見た目があればそれ、無ければ layout.toml のもの
  styles: TextStyles
  // backend/layout.toml の見た目
  file_styles: TextStyles
  // 画面で保存した見た目があるか
  saved: boolean
  // backend/layout.toml の設定。プレビューで、書き出す動画と同じ位置・大きさに文字を置くのに使う
  layout: LayoutSettings
}

// 縦型レイアウトの設定（backend/layout.toml）。プレビューに要る項目だけ。バックエンドの LayoutSettings と同じ形
export type LayoutSettings = {
  top: { height: number; background: string; padding_x: number; gap: number; line_spacing: number }
  center: { background: string }
  bottom: { background: string; padding_x: number; padding_y: number; line_spacing: number }
  subtitle: { margin: number; padding_x: number; line_spacing: number }
}

// 時間指定の字幕1つ。start〜end 秒の間だけ text を出す。バックエンドの Subtitle と同じ形
export type Subtitle = {
  start_seconds: number
  end_seconds: number
  text: string
}

// 切り抜いた動画を縦型（9:16）のレイアウトに組み立てるジョブ。AIは使わない
export type LayoutJob = {
  id: string
  kind: 'layout'
  status: JobStatus
  title: string
  source_asset_id: string
  // 重ねた音声の素材のID。無ければ null
  audio_asset_id: string | null
  created_at: string
  elapsed_seconds: number
  video: Video | null
  error: string | null
}

// 映像のつなぎ目の効果。バックエンドの MovieTransition と同じ値
export type MovieTransition =
  | 'none'
  | 'fade'
  | 'fade_black'
  | 'fade_white'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up'
  | 'slide_down'
  | 'whip_pan'
  | 'glitch'

// タスクの一覧に並ぶジョブ。種類は kind で見分ける
// Movie の画面のタイムラインから、1本の動画を作るジョブ。AIは使わない
export type MovieJob = {
  id: string
  kind: 'movie'
  status: JobStatus
  title: string
  // 映像のトラックに並べた数と、音声のトラックに置いた数
  video_clip_count: number
  audio_clip_count: number
  // 映像のつなぎ目ごとの効果（前から順に）
  transitions: MovieTransition[]
  // どの作品の書き出しか。作品から書き出したものでなければ null
  project_id: string | null
  created_at: string
  elapsed_seconds: number
  video: Video | null
  error: string | null
}

// ナレーションの1行。start_seconds 秒目から読み始める。バックエンドの NarrationLine と同じ形
export type NarrationLine = {
  start_seconds: number
  text: string
  // この行の読み方の指示（英語）
  delivery: string
}

// ナレーションの台本。バックエンドの NarrationScript と同じ形
export type NarrationScript = {
  title: string
  // 全体の声の調子の指示（英語）
  voice_style: string
  lines: NarrationLine[]
}

// ナレーションの声。バックエンドの NarrationVoice と同じ値
export type NarrationVoice = 'kore' | 'aoede' | 'leda' | 'zephyr' | 'charon' | 'orus' | 'puck' | 'fenrir'

// ナレーションの音声を作るジョブ。できた音声は音声の素材になる
export type NarrationJob = {
  id: string
  kind: 'narration'
  status: JobStatus
  title: string
  voice: NarrationVoice
  line_count: number
  created_at: string
  elapsed_seconds: number
  asset: Asset | null
  error: string | null
}

export type Job = VideoJob | YoutubeImportJob | LayoutJob | MovieJob | NarrationJob

// AIに頼むこと。script は台本を書く、video は動画を作る、speech は読み上げる
export type AiPurpose = 'script' | 'video' | 'speech'

// AIに頼む前に確かめること。バックエンドの AiInfo と同じ形
export type AiInfo = {
  provider: Provider
  model: string
  // 動画の解像度。動画のほかは null
  resolution: string | null
  key_available: boolean
}

// 読み上げの音声の中の、1行分の声の範囲（音声の頭からの秒）
export type SpeechLine = { start_seconds: number; end_seconds: number }

// AIに頼んだものの、今の状態と結果。status が null なら、記録もできたファイルも無い。バックエンドの AiResult と同じ形
export type AiResult = {
  status: JobStatus | null
  video: Video | null
  asset: Asset | null
  speech_lines: SpeechLine[]
  error: string | null
}

// バックエンドとの接続状態
export type ApiState = 'checking' | 'ok' | 'error'

// 入力の検証エラー（FastAPI の 422 応答の1件分）
export type ValidationIssue = { loc: (string | number)[]; msg: string }

// ビートを作る画面の同梱の音。バックエンドの Instrument と同じ値
export type BeatInstrument =
  | 'kick'
  | 'kick_punch'
  | 'kick_boom'
  | 'kick_acoustic'
  | 'snare'
  | 'snare_tight'
  | 'snare_fat'
  | 'snare_lofi'
  | 'clap'
  | 'hihat_closed'
  | 'hihat_tight'
  | 'hihat_soft'
  | 'hihat_half'
  | 'hihat_open'
  | 'tom_low'
  | 'tom_high'
  | 'rimshot'
  | 'crash'
  | 'bass_808'
  | 'air_horn'
  | 'piano'
  | 'synth'

// 鳴らすマス。音程のある音は note に高さ（C2 など）を持つ。ドラムは null
// ビートのジャンル。バックエンドの Genre と同じ値
export type BeatGenre = 'boom_bap' | 'trap' | 'drill' | 'reggae' | 'dancehall'

export type BeatStep = { note: string | null }

// ビートの1行。steps の null は鳴らさないマス
export type BeatRow = {
  instrument: BeatInstrument
  volume: number
  steps: (BeatStep | null)[]
}

// 打ち込みのパターン。Timeline の Clip から pattern_id で指して置く。バックエンドの BeatPattern と同じ形
export type BeatPatternInput = {
  id: string
  name: string
  // パターンの小節の数（1〜4）
  bars: number
  rows: BeatRow[]
}

// Timeline の Track の上に置いたもの。パターン（pattern_id）か音声の素材（asset_id）のどちらか1つを指す。
// 位置と長さは、Timeline の頭からのマス（32分音符）の数。パターンより長ければ、パターンを繰り返す
export type BeatClip = {
  id: string
  start_step: number
  length_steps: number
  pattern_id: string | null
  asset_id: string | null
  // 音声の何秒目から使うか。パターンの Clip は 0
  offset_seconds: number
}

// Timeline の Track（Drums・Melody・Bass など）。Clip を横に並べる
export type BeatTrack = {
  id: string
  name: string
  volume: number
  muted: boolean
  solo: boolean
  clips: BeatClip[]
}

// 保存するビートの中身。バックエンドの BeatInput と同じ形
export type BeatInput = {
  name: string
  bpm: number
  // 選んだジャンル。選んでいない（前に保存した）ビートは null
  genre: BeatGenre | null
  patterns: BeatPatternInput[]
  tracks: BeatTrack[]
}

// 保存してあるビート
export type Beat = BeatInput & {
  id: string
  updated_at: string
}

// 保存してあるビートの一覧に出す項目
export type BeatSummary = {
  id: string
  name: string
  bpm: number
  genre: BeatGenre | null
  // Timeline 全体の長さ（マスの数と秒）
  length_steps: number
  seconds: number
  pattern_count: number
  track_count: number
  updated_at: string
}

// ヘッダーのベルに出す通知。いまはタスクが終わった（完了・失敗した）ときに来る
export type AppNotification = {
  id: string
  job_id: string
  status: Exclude<JobStatus, 'running'>
  title: string
  message: string
  created_at: string
  read: boolean
}
