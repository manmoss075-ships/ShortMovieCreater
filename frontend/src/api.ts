// バックエンドと受け渡しする型と、エラー応答の読み取り

export type Scene = {
  narration: string
  visual: string
  seconds: number
}

export type Script = {
  title: string
  scenes: Scene[]
}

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

type ValidationIssue = { loc: (string | number)[]; msg: string }

// バックエンドのエラー応答から、画面に出す文章を取り出す
export async function readError(res: Response, what: string): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: string | ValidationIssue[] }
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail)) {
      return body.detail
        .map((issue) => {
          const field = issue.loc.slice(1).join('.')
          const message = issue.msg.replace(/^Value error, /, '')
          return field ? `${field}: ${message}` : message
        })
        .join('\n')
    }
  } catch {
    // JSONでない応答（想定外のエラー）は下の文章にまとめる
  }
  return `${what}を作れませんでした（HTTP ${res.status}）。docker compose logs backend で原因を確認してください。`
}
