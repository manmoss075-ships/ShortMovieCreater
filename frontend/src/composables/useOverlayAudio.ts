import { ref, type Ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { type ExportLength, exportFileName, fromInput, type PlayScope, scopeSteps, stepSeconds } from '../modules/beat.ts'
import type { Localized } from '../modules/i18n.ts'
import type { OverlayAudioDraft } from '../modules/layoutDraft.ts'
import { beatRenderLength, defaultOverlayAudioSettings, type OverlayAudioSettings, overlayAudioBody } from '../modules/overlayAudio.ts'
import type { Asset, Beat, BeatSummary } from '../types/api.ts'
import { useBeatAudio } from './useBeatAudio.ts'
import { useLocale } from './useLocale.ts'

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

// 作る動画に重ねる音声（素材の音声）の選択と重ね方。
// 音声は、アップロードしたもの・保存してあるもの・Beat Editor で作ったビートから選ぶ。
// ビートは画面で WAV に書き出し、音声の素材として保存してから使う。
// targetSeconds は、重ねる動画の長さ（秒）。ビートをその長さで書き出すのに使う（分からなければ null）。
// initial は、前に選んでいた音声と重ね方（書きかけの続きから始めるとき）
export function useOverlayAudio(targetSeconds: Ref<number | null>, initial: OverlayAudioDraft | null = null) {
  const asset = ref<Asset | null>(initial?.asset ?? null)
  const settings = ref<OverlayAudioSettings>(initial?.settings ?? defaultOverlayAudioSettings())
  const busy = ref(false)
  const error = ref('')
  // 保存してある素材の一覧を作り直すため、音声を素材として足すたびに増やす
  const savedCount = ref(0)
  const beats = ref<BeatSummary[]>([])
  const { t } = useLocale()

  // ファイルを素材として保存する。できなければ error に理由を出して null
  async function saveFile(file: File): Promise<Asset | null> {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/assets', { method: 'POST', body: form })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      error.value = `${file.name}: ${t(errorMessage(body, res.status, { en: 'Uploading the audio', ja: '音声' }))}`
      return null
    }
    savedCount.value++
    return body as Asset
  }

  function choose(next: Asset) {
    if (next.kind !== 'audio') return
    error.value = ''
    asset.value = next
  }

  function clear() {
    asset.value = null
    settings.value = defaultOverlayAudioSettings()
  }

  // 音声をアップロードして、重ねる音声にする
  async function upload(file: File) {
    error.value = ''
    busy.value = true
    try {
      const saved = await saveFile(file)
      if (!saved) return
      if (saved.kind !== 'audio') {
        error.value = t({ en: `${file.name}: Choose an audio file.`, ja: `${file.name}: 音声のファイルを選んでください。` })
        return
      }
      asset.value = saved
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      busy.value = false
    }
  }

  // Beat Editor で保存したビートの一覧を読む
  async function loadBeats() {
    try {
      const res = await fetch('/api/beats')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Loading the saved beats', ja: '保存したビートの一覧' }))
        return
      }
      beats.value = body as BeatSummary[]
    } catch {
      error.value = t(CANNOT_CONNECT)
    }
  }

  // 保存したビートを WAV に書き出して音声の素材にし、重ねる音声にする。
  // 長さは動画に合わせ、合わせられなければ繰り返して重ねる
  async function chooseBeat(beatId: string) {
    error.value = ''
    busy.value = true
    try {
      // アレンジ全体（Clip の並び）を書き出す
      let loop = false
      const file = await renderSavedBeat(beatId, (loopSeconds) => {
        const chosen = beatRenderLength(targetSeconds.value, loopSeconds)
        loop = chosen.loop
        return chosen.length
      })
      const saved = await saveFile(file)
      if (!saved) return
      asset.value = saved
      settings.value = { ...settings.value, loop, startSeconds: 0 }
    } catch (caught) {
      if (caught instanceof BeatLoadError) {
        error.value = t(caught.reason)
        return
      }
      error.value = t({
        en: 'Could not turn the beat into audio. Check that Docker is running and try again.',
        ja: 'ビートを音声にできませんでした。Docker が動いているか確かめて、もう一度試してください。',
      })
    } finally {
      busy.value = false
    }
  }

  // 依頼に付ける audio。音声を選んでいなければ null
  function body() {
    return overlayAudioBody(asset.value, settings.value)
  }

  return { asset, settings, busy, error, savedCount, beats, choose, clear, upload, loadBeats, chooseBeat, body }
}

export type OverlayAudio = ReturnType<typeof useOverlayAudio>
