import { computed, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { shiftProblem, stylesProblem } from '../modules/layoutStyle.ts'
import { MAX_SUBTITLES, nextSubtitle, roundSeconds, subtitlesProblem } from '../modules/subtitles.ts'
import type { LayoutJob, Subtitle, TextStyles } from '../types/api.ts'
import { useJobs } from './useJobs.ts'

// 取り込んだ動画を縦型（9:16）のレイアウトに組み立てるフォームの入力値と、組み立てを依頼する処理。
// 組み立ては裏で進むので、依頼できたら新しいタスクを開く。
// 初期値は、取り込んだ YouTube の動画のタイトルとチャンネル名。
// getVideo は、時間指定の字幕の「今の位置」に使うプレビューの動画（無ければ null）を返す関数
export function useLayoutForm(
  assetId: string,
  initialTitle: string,
  initialArtist: string,
  getVideo: () => HTMLVideoElement | null,
) {
  const title = ref(initialTitle)
  const artist = ref(initialArtist)
  const bottomText = ref('')
  const loading = ref(false)
  const error = ref('')
  const { addJob } = useJobs()

  // backend/layout.toml の今の文字の見た目。字幕を出す場所の既定を知るために、最初に読む
  const defaults = ref<TextStyles | null>(null)
  // 「字幕を細かく設定」。切れているときは layout.toml の見た目のまま作る
  const detailed = ref(false)
  // 細かく設定した見た目。トグルを入れたときに layout.toml の値で埋める
  const styles = ref<TextStyles | null>(null)
  const loadingStyles = ref(false)

  // 時間指定の字幕と、プレビューの動画の長さ（読み込めるまでは null）
  const subtitles = ref<Subtitle[]>([])
  const duration = ref<number | null>(null)

  // 字幕を出す場所。細かく設定していればその値、していなければ layout.toml の値
  const subtitlePosition = computed(() => (detailed.value ? styles.value : defaults.value)?.subtitle_position ?? 'center_lower')
  // 字幕を下部に出すときは、下部の文字（固定の文字）は使えない
  const bottomTextDisabled = computed(() => subtitles.value.length > 0 && subtitlePosition.value === 'bottom')

  const problem = computed(() => {
    if (detailed.value && styles.value) {
      const styleProblem = stylesProblem(styles.value) || shiftProblem(styles.value.bottom_shift_y)
      if (styleProblem) return styleProblem
    }
    if (bottomTextDisabled.value && bottomText.value.trim()) {
      return '時間指定の字幕を下部に出すときは、下部の文字は使えません。どちらかを空にするか、字幕を出す場所を変えてください。'
    }
    return subtitlesProblem(subtitles.value, duration.value)
  })

  async function fetchStyles(): Promise<TextStyles | null> {
    try {
      const res = await fetch('/api/videos/layouts/styles')
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '字幕の設定')
        return null
      }
      return body as TextStyles
    } catch {
      error.value = 'バックエンドに接続できません。'
      return null
    }
  }

  // layout.toml の今の値を読み直し、細かい設定の入力をその値に戻す
  async function resetStyles() {
    loadingStyles.value = true
    error.value = ''
    const fetched = await fetchStyles()
    if (fetched) {
      defaults.value = fetched
      styles.value = structuredClone(fetched)
    } else {
      detailed.value = false
    }
    loadingStyles.value = false
  }

  onMounted(async () => {
    defaults.value = await fetchStyles()
  })

  watch(detailed, (on) => {
    if (!on || styles.value !== null) return
    if (!defaults.value) {
      void resetStyles()
      return
    }
    try {
      // Vue の状態はプロキシで包まれていて structuredClone できないので、包みを外してから複製する
      styles.value = structuredClone(toRaw(defaults.value))
    } catch {
      // 複製できなくても「読み込み中」のまま止まらないよう、読み込み直す
      void resetStyles()
    }
  })

  // 字幕を1つ足す。プレビューを止めた位置があれば、そこから始める
  function addSubtitle() {
    if (subtitles.value.length >= MAX_SUBTITLES) return
    const video = getVideo()
    const from = video && video.currentTime > 0 ? video.currentTime : undefined
    subtitles.value = [...subtitles.value, nextSubtitle(subtitles.value, duration.value, from)]
  }

  function removeSubtitle(index: number) {
    subtitles.value = subtitles.value.filter((_, i) => i !== index)
  }

  // プレビューの今の位置を、その字幕の開始または終了にする
  function useCurrentTime(index: number, field: 'start_seconds' | 'end_seconds') {
    const video = getVideo()
    if (!video) return
    subtitles.value = subtitles.value.map((s, i) => (i === index ? { ...s, [field]: roundSeconds(video.currentTime) } : s))
  }

  // その字幕の始まりから終わりまでをプレビューで再生する
  function playSubtitle(index: number) {
    const video = getVideo()
    const subtitle = subtitles.value[index]
    if (!video || !subtitle) return
    video.currentTime = subtitle.start_seconds
    void video.play()
    const stop = () => {
      if (video.currentTime >= subtitle.end_seconds) {
        video.pause()
        video.removeEventListener('timeupdate', stop)
      }
    }
    video.addEventListener('timeupdate', stop)
  }

  // 組み立ての依頼の中身。プレビューも同じ中身で頼むので、仕上がりと一致する
  function requestBody() {
    return {
      asset_id: assetId,
      title: title.value,
      artist: artist.value,
      bottom_text: bottomTextDisabled.value ? '' : bottomText.value,
      subtitles: subtitles.value,
      // トグルが切れていれば送らず、layout.toml の見た目に任せる
      styles: detailed.value ? styles.value : null,
    }
  }

  // 仕上がりのプレビュー（1枚の画像）。動画は作らない
  const previewUrl = ref('')
  const previewSeconds = ref(0)
  const previewing = ref(false)
  const previewError = ref('')

  function clearPreview() {
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = ''
  }
  onBeforeUnmount(clearPreview)

  // at 秒目のコマで、仕上がりを1枚見る。省略したら、プレビューの動画で今止めている位置
  async function preview(at?: number) {
    const seconds = roundSeconds(at ?? getVideo()?.currentTime ?? 0)
    previewing.value = true
    previewError.value = ''
    try {
      const res = await fetch('/api/videos/layouts/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...requestBody(), at_seconds: seconds }),
      })
      if (!res.ok) {
        const body: unknown = await res.json().catch(() => null)
        previewError.value = errorMessage(body, res.status, 'プレビュー')
        return
      }
      clearPreview()
      previewUrl.value = URL.createObjectURL(await res.blob())
      previewSeconds.value = seconds
    } catch {
      previewError.value = 'バックエンドに接続できません。'
    } finally {
      previewing.value = false
    }
  }

  // その字幕が出ている時刻（開始と終了の真ん中）で、仕上がりを見る
  function previewSubtitle(index: number) {
    const subtitle = subtitles.value[index]
    if (subtitle) void preview((subtitle.start_seconds + subtitle.end_seconds) / 2)
  }

  async function submit() {
    if (problem.value) return
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/videos/layouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody()),
      })
      // JSONでない応答（想定外のエラー）は null にして、決まった文章にまとめる
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = errorMessage(body, res.status, '縦型の動画')
        return
      }
      addJob(body as LayoutJob)
    } catch {
      error.value = 'バックエンドに接続できません。'
    } finally {
      loading.value = false
    }
  }

  return {
    title,
    artist,
    bottomText,
    loading,
    error,
    detailed,
    styles,
    loadingStyles,
    subtitles,
    duration,
    subtitlePosition,
    bottomTextDisabled,
    problem,
    resetStyles,
    addSubtitle,
    removeSubtitle,
    useCurrentTime,
    playSubtitle,
    previewUrl,
    previewSeconds,
    previewing,
    previewError,
    preview,
    previewSubtitle,
    submit,
  }
}
