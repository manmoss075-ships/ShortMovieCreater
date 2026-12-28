import { ref, shallowRef } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import { assetName } from '../modules/asset.ts'
import type { Localized } from '../modules/i18n.ts'
import { carriedForm, type LayoutDraft, type LayoutFormDraft, parseLayoutDraft, serializeLayoutDraft } from '../modules/layoutDraft.ts'
import type { Asset } from '../types/api.ts'
import { findMissingAssets } from './useReferences.ts'
import { type DraftFormat, keepDraft } from './useDraft.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'

// 縦型にする動画と、縦型のフォームの初期値（タイトル・アーティスト名）。form は、書きかけの続きから始めるときの入力
export type LayoutTarget = { asset: Asset; title: string; artist: string; form: LayoutFormDraft | null }

// 「Vertical」の画面の状態。タブを切り替えても残るよう、関数の外に1つだけ持つ
const target = ref<LayoutTarget | null>(null)
// アップロードの途中か、と、できなかった理由
const uploading = ref(false)
const uploadError = ref('')

const { jobs } = useJobs()

// ---- 書きかけ（ブラウザーに残し、開いたときに戻す）

// 開いているフォームの入力を読む関数。フォームは素材ごとに作り直すので、どの素材のものかも持つ
const openForm = shallowRef<{ assetId: string; read: () => LayoutFormDraft } | null>(null)
// 選んでいた素材が無くなって、残っている入力。次に選ぶ素材に引き継ぐ
const carried = shallowRef<LayoutFormDraft | null>(null)
// 書きかけを戻したとき、もう無かったので外したもの（素材・重ねる音声）の名前
const missing = ref<Localized[]>([])

const LAYOUT_DRAFT: DraftFormat<LayoutDraft> = { key: 'shorts-draft', parse: parseLayoutDraft, serialize: serializeLayoutDraft }

// 素材を選んでいなければ、残すものは無い
function readDraft(): LayoutDraft | null {
  if (!target.value) return carried.value ? { asset: null, title: '', artist: '', form: carried.value } : null
  const { asset, title, artist, form } = target.value
  return { asset, title, artist, form: openForm.value?.assetId === asset.id ? openForm.value.read() : form }
}

// 画面は切り替えない（Shorts を開いたときに、続きが出る）
const draft = keepDraft(LAYOUT_DRAFT, readDraft, ({ asset, title, artist, form }) => {
  if (asset) target.value = { asset, title, artist, form }
  else carried.value = form
})

// 戻した素材がもう無ければ、その素材だけを外し、入力は次に選ぶ素材に引き継ぐ
async function checkTarget() {
  const asset = target.value?.asset
  if (!asset) return
  const gone = await findMissingAssets([asset])
  const now = readDraft()
  if (gone.length === 0 || !now || now.asset?.id !== asset.id) return
  carried.value = carriedForm(now)
  target.value = null
  missing.value = [assetName(asset)]
}
void checkTarget()

// 縦型のフォームが、書きかけとして残す入力を渡す。返す関数で、渡すのをやめる
function keepForm(assetId: string, read: () => LayoutFormDraft): () => void {
  const form = { assetId, read }
  openForm.value = form
  return () => {
    if (openForm.value === form) openForm.value = null
  }
}

// この動画を縦型にする（編集画面に移る）。フォームの初期値は、素材に残したもとの動画のタイトルとチャンネル名。
// 無ければ、その動画を取り込んだタスクの記録（残っていれば）から取る
function useVideo(asset: Asset) {
  const imported = jobs.value.find((job) => job.kind === 'youtube_import' && job.asset?.id === asset.id)
  const known = imported?.kind === 'youtube_import' ? imported : null
  // 同じ素材を選び直したときは、開いているフォームの入力がそのまま残る。別の素材なら、前の素材の入力は引き継がない
  const same = target.value?.asset.id === asset.id
  const form = same ? (target.value?.form ?? null) : carried.value
  if (!same) {
    missing.value = []
    if (!carried.value) draft.resumed.value = false
  }
  carried.value = null
  target.value = { asset, title: asset.title || known?.title || '', artist: asset.artist || known?.channel || '', form }
  // 編集画面は、ページの上から見せる
  window.scrollTo({ top: 0 })
}

// 縦型にしている素材と、今の入力。素材の削除を元に戻したときに、入力ごと開き直すために控える
function currentTarget(): LayoutTarget | null {
  const now = readDraft()
  return now?.asset ? { ...now, asset: now.asset } : null
}

// 選ぶ画面に戻る。書きかけも捨てる
function clearVideo() {
  target.value = null
  carried.value = null
  missing.value = []
  draft.finish()
}

// 画像か動画をアップロードして素材として残し、そのまま縦型にする（編集画面に移る）
async function uploadAndUse(file: File, t: ReturnType<typeof useLocale>['t']) {
  uploadError.value = ''
  if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
    uploadError.value = t({ en: `${file.name}: choose an image or a video.`, ja: `${file.name}: 画像か動画を選んでください。` })
    return
  }
  uploading.value = true
  try {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/assets', { method: 'POST', body: form })
    const body: unknown = await res.json().catch(() => null)
    if (!res.ok) {
      uploadError.value = `${file.name}: ${t(errorMessage(body, res.status, { en: 'Uploading the file', ja: 'ファイル' }))}`
      return
    }
    useVideo(body as Asset)
  } catch {
    uploadError.value = t(CANNOT_CONNECT)
  } finally {
    uploading.value = false
  }
}

// 「Vertical」の画面で、取り込み済みの動画から選んで縦型にする動画
export function useYoutubeWorkspace() {
  const { t } = useLocale()
  return { target, currentTarget, useVideo, clearVideo, draft, carried, missing, keepForm, uploading, uploadError, upload: (file: File) => uploadAndUse(file, t) }
}
