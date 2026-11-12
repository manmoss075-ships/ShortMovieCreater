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

// 動画の向き。バックエンドの VideoOrientation と同じ値
export type VideoOrientation = 'vertical' | 'horizontal'

export type Video = {
  id: string
  url: string
  orientation: VideoOrientation
  aspect_ratio: string
  width: number
  height: number
  duration_seconds: number
}

// バックエンドとの接続状態
export type ApiState = 'checking' | 'ok' | 'error'

// 入力の検証エラー（FastAPI の 422 応答の1件分）
export type ValidationIssue = { loc: (string | number)[]; msg: string }
