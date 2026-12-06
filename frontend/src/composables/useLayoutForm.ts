import { computed, onMounted, type Ref, ref, toRaw } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { MAX_LAYOUT_IMAGE_SECONDS, MIN_LAYOUT_IMAGE_SECONDS } from '../modules/layoutPreview.ts'
import { DEFAULT_FRAMING, type ImageFraming, MAX_IMAGE_ZOOM, zoomFraming } from '../modules/movie.ts'
import { shiftProblem, stylesProblem } from '../modules/layoutStyle.ts'
import { MAX_SUBTITLES, nextSubtitle, roundSeconds, subtitlesProblem } from '../modules/subtitles.ts'
import type { LayoutJob, LayoutSettings, LayoutStylesInfo, Subtitle, TextStyles } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import type { LayoutPlayer } from './useLayoutPlayer.ts'
import { useLocale } from './useLocale.ts'
import { useOverlayAudio } from './useOverlayAudio.ts'

const CANNOT_CONNECT = { en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' }

// 取り込んだ動画を縦型（9:16）のレイアウトに組み立てるフォームの入力値と、組み立てを依頼する処理。
// 組み立ては裏で進むので、依頼できたら新しいタスクを開く。
// 初期値は、取り込んだ YouTube の動画のタイトルとチャンネル名。
// player は、縦型のプレビューのプレーヤー。字幕の「開始」「終了」に、その再生位置を入れる。
// imageSeconds は、中央に画像を置くときの動画の長さ（秒）。動画なら null
export function useLayoutForm(
  assetId: string,
  initialTitle: string,
  initialArtist: string,
  player: LayoutPlayer,
  imageSeconds: Ref<number> | null = null,
) {
  const title = ref(initialTitle)
  const artist = ref(initialArtist)
  const bottomText = ref('')
  // 中央の動画（画像）を画面いっぱいに広げるか。縦長の素材なら、読み込んだときに自分で点ける（手で変えたら、それに従う）
  const fullScreen = ref(false)
  let fullScreenTouched = false
  // 中央の動画（画像）のどこを映すか（拡大率と、上下・左右の位置）。null なら枠に収める（画面いっぱいなら真ん中）
  const framing = ref<ImageFraming | null>(null)
  const loading = ref(false)
  const error = ref('')
  const { addJob } = useJobs()
  const { t } = useLocale()

  // backend/layout.toml の見た目（「layout.toml の設定に戻す」で使う）と、画面で保存した見た目があるか
  const fileStyles = ref<TextStyles | null>(null)
  const saved = ref(false)
  // backend/layout.toml の設定（各レイヤーの高さ・余白など）。プレビューで文字を置く位置に使う
  const layout = ref<LayoutSettings | null>(null)
  // この動画の文字の見た目。最初は既定の値で埋め、「見た目の詳細設定」で変える。プレビューにもこの値を使う
  const styles = ref<TextStyles | null>(null)
  const loadingStyles = ref(true)
  // 見た目の保存・消去の途中か、と、その結果の知らせ
  const savingStyles = ref(false)
  const stylesMessage = ref('')

  // 時間指定の字幕。動画の長さは、プレビューのプレーヤーが読み込んだもの（読み込めるまでは null）
  const subtitles = ref<Subtitle[]>([])
  const duration = player.duration
  // 重ねる音声（ビート・曲など）。ビートは動画の長さで書き出す
  const overlayAudio = useOverlayAudio(duration)

  // 字幕を出す場所
  const subtitlePosition = computed(() => styles.value?.subtitle_position ?? 'center_lower')
  // 字幕を下部に出すときは、下部の文字（固定の文字）は使えない
  const bottomTextDisabled = computed(() => subtitles.value.length > 0 && subtitlePosition.value === 'bottom')

  // 作成できない理由。画面にそのまま出せるよう、今の言語の文にしておく。問題が無ければ空
  const problem = computed(() => {
    if (!title.value.trim()) return t({ en: 'Enter a title to create the video.', ja: 'タイトルを入れると作成できます。' })
    if (imageSeconds) {
      const seconds = imageSeconds.value
      if (!Number.isFinite(seconds) || seconds < MIN_LAYOUT_IMAGE_SECONDS || seconds > MAX_LAYOUT_IMAGE_SECONDS) {
        return t({
          en: `Set the video length between ${MIN_LAYOUT_IMAGE_SECONDS} and ${MAX_LAYOUT_IMAGE_SECONDS} seconds.`,
          ja: `動画の長さは${MIN_LAYOUT_IMAGE_SECONDS}〜${MAX_LAYOUT_IMAGE_SECONDS}秒にしてください。`,
        })
      }
    }
    if (styles.value) {
      const styleProblem = stylesProblem(styles.value) ?? shiftProblem(styles.value.bottom_shift_y)
      if (styleProblem) return t(styleProblem)
    }
    if (bottomTextDisabled.value && bottomText.value.trim()) {
      return t({
        en: 'Bottom text cannot be used while timed subtitles are shown at the bottom. Clear one of them, or change where the subtitles appear.',
        ja: '時間指定の字幕を下部に出すときは、下部の文字は使えません。どちらかを空にするか、字幕を出す場所を変えてください。',
      })
    }
    const subtitleProblem = subtitlesProblem(subtitles.value, duration.value)
    return subtitleProblem ? t(subtitleProblem) : ''
  })

  // 文字の見た目の既定を、取得・保存・消去する。うまくいけば今の既定を覚えて返す
  async function requestStyles(method: 'GET' | 'PUT' | 'DELETE', body?: TextStyles): Promise<LayoutStylesInfo | null> {
    try {
      const res = await fetch('/api/videos/layouts/styles', {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      const data: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(data, res.status, { en: 'Loading the subtitle settings', ja: '字幕の設定' }))
        return null
      }
      const info = data as LayoutStylesInfo
      fileStyles.value = info.file_styles
      saved.value = info.saved
      layout.value = info.layout
      return info
    } catch {
      error.value = t(CANNOT_CONNECT)
      return null
    }
  }

  // 既定（保存した見た目、無ければ layout.toml）を読み直し、細かい設定の入力をその値に戻す
  async function resetStyles() {
    loadingStyles.value = true
    error.value = ''
    stylesMessage.value = ''
    const info = await requestStyles('GET')
    if (info) styles.value = structuredClone(info.styles)
    loadingStyles.value = false
  }

  // 細かい設定の入力を、layout.toml の値にする（保存した見た目は消さない）
  function useFileStyles() {
    if (!fileStyles.value) return
    stylesMessage.value = ''
    styles.value = structuredClone(toRaw(fileStyles.value))
  }

  // 今の細かい設定を保存し、次からの既定にする
  async function saveStyles() {
    if (!styles.value) return
    const styleProblem = stylesProblem(styles.value) ?? shiftProblem(styles.value.bottom_shift_y)
    if (styleProblem) {
      error.value = t(styleProblem)
      return
    }
    savingStyles.value = true
    error.value = ''
    stylesMessage.value = ''
    if (await requestStyles('PUT', toRaw(styles.value))) {
      stylesMessage.value = t({
        en: 'Saved. This style will be used by default from now on.',
        ja: '保存しました。次からは、この見た目が最初に入ります。',
      })
    }
    savingStyles.value = false
  }

  // 保存した見た目を消し、layout.toml の見た目を既定に戻す（今の入力はそのまま）
  async function clearSavedStyles() {
    savingStyles.value = true
    error.value = ''
    stylesMessage.value = ''
    if (await requestStyles('DELETE')) {
      stylesMessage.value = t({
        en: 'Cleared the saved settings. The style from layout.toml will be used by default from now on.',
        ja: '保存した設定を消しました。次からは layout.toml の見た目が最初に入ります。',
      })
    }
    savingStyles.value = false
  }

  // 最初に既定の見た目を読み、この動画の見た目の初期値にする
  onMounted(() => {
    void resetStyles()
  })

  // 中央の素材の大きさが分かったとき。縦長なら画面いっぱいにする
  function applySourceSize(size: { width: number; height: number }) {
    if (!fullScreenTouched && size.width > 0) fullScreen.value = size.height > size.width
  }

  function setFullScreen(value: boolean) {
    fullScreenTouched = true
    fullScreen.value = value
    // 映す枠の大きさが変わるので、映し方は初めからにする
    framing.value = null
  }

  // 拡大率（%）を変える
  function setFramingZoom(percent: number) {
    if (!Number.isFinite(percent)) return
    framing.value = zoomFraming(framing.value ?? DEFAULT_FRAMING, percent / 100)
  }

  // 左右・上下の位置（はみ出した分の何 % のところを映すか。0 で左・上の端）を変える
  function setFramingPosition(axis: 'x' | 'y', percent: number) {
    if (!Number.isFinite(percent)) return
    framing.value = { ...(framing.value ?? DEFAULT_FRAMING), [axis]: Math.min(Math.max(percent / 100, 0), 1) }
  }

  function resetFraming() {
    framing.value = null
  }

  // 字幕を1つ足す。プレビューの今の再生位置から始める
  function addSubtitle() {
    if (subtitles.value.length >= MAX_SUBTITLES) return
    const from = player.currentTime.value > 0 ? player.currentTime.value : undefined
    subtitles.value = [...subtitles.value, nextSubtitle(subtitles.value, duration.value, from)]
  }

  function removeSubtitle(index: number) {
    subtitles.value = subtitles.value.filter((_, i) => i !== index)
  }

  // プレビューの今の再生位置を、その字幕の開始または終了にする
  function useCurrentTime(index: number, field: 'start_seconds' | 'end_seconds') {
    const seconds = roundSeconds(player.currentTime.value)
    subtitles.value = subtitles.value.map((s, i) => (i === index ? { ...s, [field]: seconds } : s))
  }

  // その字幕の始まりから終わりまでをプレビューで再生する
  function playSubtitle(index: number) {
    const subtitle = subtitles.value[index]
    if (subtitle) player.playRange(subtitle.start_seconds, subtitle.end_seconds)
  }

  // 組み立ての依頼の中身
  function requestBody() {
    return {
      asset_id: assetId,
      // 画像なら、できあがる動画の長さ
      ...(imageSeconds ? { image_seconds: imageSeconds.value } : {}),
      full_screen: fullScreen.value,
      framing: framing.value,
      title: title.value,
      artist: artist.value,
      bottom_text: bottomTextDisabled.value ? '' : bottomText.value,
      subtitles: subtitles.value,
      // 既定の見た目を読めなかったときは送らず、バックエンドの既定（保存した見た目、無ければ layout.toml）に任せる
      styles: styles.value,
      audio: overlayAudio.body(),
    }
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
        error.value = t(errorMessage(body, res.status, { en: 'Creating the vertical video', ja: '縦型の動画' }))
        return
      }
      addJob(body as LayoutJob)
    } catch {
      error.value = t(CANNOT_CONNECT)
    } finally {
      loading.value = false
    }
  }

  return {
    title,
    artist,
    bottomText,
    fullScreen,
    applySourceSize,
    setFullScreen,
    framing,
    maxZoomPercent: MAX_IMAGE_ZOOM * 100,
    setFramingZoom,
    setFramingPosition,
    resetFraming,
    loading,
    error,
    layout,
    styles,
    loadingStyles,
    saved,
    savingStyles,
    stylesMessage,
    subtitles,
    duration,
    overlayAudio,
    subtitlePosition,
    bottomTextDisabled,
    problem,
    resetStyles,
    useFileStyles,
    saveStyles,
    clearSavedStyles,
    addSubtitle,
    removeSubtitle,
    useCurrentTime,
    playSubtitle,
    submit,
  }
}
