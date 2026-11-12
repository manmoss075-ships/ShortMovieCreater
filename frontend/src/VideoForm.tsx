import { useState, type FormEvent } from 'react'
import { readError, type Script, type Video, type VideoOrientation } from './api.ts'

// 動画生成モデルが1回で作れる長さ（秒）。バックエンドの schemas/video.py と同じ値
const MIN_SECONDS = 3
const MAX_SECONDS = 15

const ORIENTATIONS: { value: VideoOrientation; label: string; size: string; use: string }[] = [
  { value: 'vertical', label: '縦型', size: '9:16・1080×1920', use: 'リール、TikTok、YouTubeショート' },
  { value: 'horizontal', label: '横型', size: '16:9・1920×1080', use: '通常のYouTube動画など' },
]

function VideoForm({ script }: { script: Script }) {
  const [orientation, setOrientation] = useState<VideoOrientation>('vertical')
  const [instructions, setInstructions] = useState('')

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [video, setVideo] = useState<Video | null>(null)

  const totalSeconds = Math.round(script.scenes.reduce((sum, scene) => sum + scene.seconds, 0))
  const lengthOk = totalSeconds >= MIN_SECONDS && totalSeconds <= MAX_SECONDS

  async function submit(event: FormEvent) {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ script, orientation, instructions }),
      })
      if (!res.ok) {
        setError(await readError(res, '動画'))
        return
      }
      setVideo((await res.json()) as Video)
    } catch {
      setError('バックエンドに接続できません。')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section>
      <h2>動画を作る</h2>

      <form className="script-form" onSubmit={submit}>
        <fieldset className="choices">
          <legend>動画の向き</legend>
          {ORIENTATIONS.map((option) => (
            <label key={option.value} className="choice">
              <input
                type="radio"
                name="orientation"
                value={option.value}
                checked={orientation === option.value}
                onChange={() => setOrientation(option.value)}
              />
              <span className={`frame ${option.value}`} aria-hidden="true" />
              <span>
                {option.label}（{option.size}）<small>{option.use}</small>
              </span>
            </label>
          ))}
        </fieldset>

        <label>
          映像への追加の指示（任意）
          <textarea
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="例: 暖色の朝の光で、落ち着いた雰囲気に"
            rows={2}
            maxLength={1000}
          />
        </label>

        {!lengthOk && (
          <p className="note">
            1回で作れる動画は{MIN_SECONDS}〜{MAX_SECONDS}秒です（この台本は合計{totalSeconds}秒）。
            台本の長さを変えて作り直してください。
          </p>
        )}

        <button type="submit" disabled={loading || !lengthOk}>
          {loading ? '作成中…（数分かかることがあります）' : '動画を作成'}
        </button>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {video && (
        <article className="video">
          <video className={video.orientation} src={video.url} controls playsInline />
          <p className="total">
            {video.aspect_ratio}・{video.width}×{video.height}・{video.duration_seconds}秒　
            <a href={video.url} download>
              ダウンロード
            </a>
          </p>
        </article>
      )}
    </section>
  )
}

export default VideoForm
