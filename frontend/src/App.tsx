import { useEffect, useState } from 'react'
import ScriptForm from './ScriptForm.tsx'

type ApiState = 'checking' | 'ok' | 'error'

const LABELS: Record<ApiState, string> = {
  checking: '確認中…',
  ok: '接続OK',
  error: '接続できません',
}

function App() {
  const [api, setApi] = useState<ApiState>('checking')

  useEffect(() => {
    fetch('/api/health')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<{ status: string }>
      })
      .then((body) => setApi(body.status === 'ok' ? 'ok' : 'error'))
      .catch(() => setApi('error'))
  }, [])

  return (
    <main>
      <h1>ShortMovieCreater</h1>
      <p>
        バックエンド: <span className={`status ${api}`}>{LABELS[api]}</span>
      </p>
      <ScriptForm />
    </main>
  )
}

export default App
