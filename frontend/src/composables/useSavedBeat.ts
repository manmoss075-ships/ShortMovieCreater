import { errorMessage } from '../modules/apiError.ts'
import { type ExportLength, exportFileName, fromInput, type PlayScope, scopeSteps, stepSeconds } from '../modules/beat.ts'
import type { Localized } from '../modules/i18n.ts'
import type { Beat } from '../types/api.ts'
import { useBeatAudio } from './useBeatAudio.ts'

// 保存したビートを読めなかったとき。reason は画面に出す理由
export class BeatLoadError extends Error {
  readonly reason: string | Localized

  constructor(reason: string | Localized) {
    super(typeof reason === 'string' ? reason : reason.en)
    this.reason = reason
  }
}

// 保存したビートのアレンジ全体を、WAV のファイルにする。lengthOf は、ビートの1回分の長さ（秒）から書き出す長さを決める。
// ビートを読めなければ BeatLoadError、つながらない・書き出せなければそのほかの例外
export async function renderSavedBeat(beatId: string, lengthOf: (loopSeconds: number) => ExportLength): Promise<File> {
  const res = await fetch(`/api/beats/${beatId}`)
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) throw new BeatLoadError(errorMessage(body, res.status, { en: 'Loading the beat', ja: 'ビート' }))
  const beat = fromInput(body as Beat)
  const scope: PlayScope = { kind: 'arrangement' }
  const loopSeconds = scopeSteps(beat, scope) * stepSeconds(beat.bpm)
  const wav = await useBeatAudio(
    () => beat,
    () => scope,
  ).render(beat, scope, lengthOf(loopSeconds))
  return new File([wav], exportFileName(beat.name, 'wav'), { type: 'audio/wav' })
}
