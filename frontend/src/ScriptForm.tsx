import { useState, type FormEvent } from 'react'

type Provider = 'openai' | 'gemini'

type Scene = {
  narration: string
  visual: string
  seconds: number
}

type Script = {
  title: string
  scenes: Scene[]
}

type ValidationIssue = { loc: (string | number)[]; msg: string }

// バックエンドのエラー応答から、画面に出す文章を取り出す
async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: string | ValidationIssue[] }
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail)) {
      return body.detail.map((issue) => `${issue.loc.slice(1).join('.')}: ${issue.msg}`).join('\n')
    }
  } catch {
    // JSONでない応答（想定外のエラー）は下の文章にまとめる
  }
  return `台本を作れませんでした（HTTP ${res.status}）。docker compose logs backend で原因を確認してください。`
}

function ScriptForm() {
  const [theme, setTheme] = useState('')
  const [durationSeconds, setDurationSeconds] = useState(30)
  const [instructions, setInstructions] = useState('')
  const [provider, setProvider] = useState<Provider | ''>('')

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [script, setScript] = useState<Script | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/scripts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme,
          duration_seconds: durationSeconds,
          instructions,
          // 空のときは送らず、バックエンドの既定のプロバイダーに任せる
          provider: provider || undefined,
        }),
      })
      if (!res.ok) {
        setError(await readError(res))
        return
      }
      setScript((await res.json()) as Script)
    } catch {
      setError('バックエンドに接続できません。')
    } finally {
      setLoading(false)
    }
  }

  const totalSeconds = script?.scenes.reduce((sum, scene) => sum + scene.seconds, 0) ?? 0

  return (
    <section>
      <h2>台本を作る</h2>

      <form className="script-form" onSubmit={submit}>
        <label>
          テーマ
          <textarea
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            placeholder="例: 朝5分でできるストレッチ"
            rows={2}
            maxLength={500}
            required
          />
        </label>

        <div className="row">
          <label>
            長さ（秒）
            <input
              type="number"
              value={durationSeconds}
              onChange={(e) => setDurationSeconds(e.target.valueAsNumber)}
              min={5}
              max={180}
              required
            />
          </label>

          <label>
            AI
            <select value={provider} onChange={(e) => setProvider(e.target.value as Provider | '')}>
              <option value="">既定</option>
              <option value="openai">OpenAI</option>
              <option value="gemini">Gemini</option>
            </select>
          </label>
        </div>

        <label>
          追加の指示（任意）
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="例: 20代の会社員向けに、くだけた口調で。最後にフォローを促す"
            rows={3}
            maxLength={1000}
          />
        </label>

        <button type="submit" disabled={loading}>
          {loading ? '作成中…' : '台本を作成'}
        </button>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {script && (
        <article className="script">
          <h3>{script.title}</h3>
          <p className="total">
            {script.scenes.length}場面・合計{totalSeconds}秒
          </p>
          <ol>
            {script.scenes.map((scene, index) => (
              <li key={index}>
                <span className="seconds">{scene.seconds}秒</span>
                <p className="narration">{scene.narration}</p>
                <p className="visual">映像: {scene.visual}</p>
              </li>
            ))}
          </ol>
        </article>
      )}
    </section>
  )
}

export default ScriptForm
