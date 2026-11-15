// バックエンドと受け渡しする型

export type Scene = {
  narration: string
  visual: string
  seconds: number
}

export type Script = {
  title: string
  scenes: Scene[]
}

// 台本を作るAI。空文字はバックエンドの既定に任せる
export type Provider = 'openai' | 'gemini'

// 参考にする素材（アップロードした画像・動画）
export type AssetKind = 'image' | 'video'

export type Asset = {
  id: string
  kind: AssetKind
  mime_type: string
  url: string
}

// 動画の向き。バックエンドの VideoOrientation と同じ値
export type VideoOrientation = 'vertical' | 'horizontal'

// ナレーターの声。バックエンドの NarratorVoice と同じ値
export type NarratorVoice = 'female' | 'male'

export type Video = {
  id: string
  url: string
  orientation: VideoOrientation
  aspect_ratio: string
  width: number
  height: number
  duration_seconds: number
}

// 動画を作るジョブの状態。バックエンドの VideoJobStatus と同じ値
export type VideoJobStatus = 'running' | 'done' | 'failed'

// 動画を作るジョブ。画面では「タスク」と呼ぶ
export type VideoJob = {
  id: string
  status: VideoJobStatus
  title: string
  orientation: VideoOrientation
  created_at: string
  elapsed_seconds: number
  // 修正のタスクなら、もとにした動画のID。新しく作ったタスクは null
  source_video_id: string | null
  video: Video | null
  error: string | null
}

// バックエンドとの接続状態
export type ApiState = 'checking' | 'ok' | 'error'

// 入力の検証エラー（FastAPI の 422 応答の1件分）
export type ValidationIssue = { loc: (string | number)[]; msg: string }
