import { computed, onMounted, ref, watch } from 'vue'
import { errorMessage } from '../modules/apiError.ts'
import { totalSeconds as sumSeconds } from '../modules/script.ts'
import { videoReferenceProblem } from '../modules/asset.ts'
import { canGenerate } from '../modules/video.ts'
import type { Asset, NarratorVoice, Script, VideoJob, VideoOrientation } from '../types/api.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'

// 動画作成フォームの入力値と、台本から動画を作るタスクを依頼する処理。
// 向き・ナレーターの声・字幕は、台本ができたあとにここで選び、台本と一緒に送る。
// 作成は裏で進むので、依頼できたらタスクの画面へ移る。
// getScript は、動画のもとにする台本を返す関数。getAssets は、その台本を作ったときの参考素材（番号順）を返す関数。
// getScriptOrientation は、台本を作ったときの向きを返す関数。動画の向きはこれに合わせ、台本を選び替えると合わせ直す
export function useVideoForm(
  getScript: () => Script,
  getAssets: () => Asset[],
  getScriptOrientation: () => VideoOrientation,
) {
  const { t } = useLocale()
  const orientation = ref<VideoOrientation>(getScriptOrientation())
  watch(getScriptOrientation, (next) => (orientation.value = next))
  // 台本の構図と違う向きを選んでいるか
  const orientationMismatch = computed(() => orientation.value !== getScriptOrientation())
  const narratorVoice = ref<NarratorVoice>('female')
  const subtitles = ref(true)
  const instructions = ref('')
  // できた動画に重ねるナレーションの音声（音声の素材のID）。選ばなければ null で、動画を作るAIが読み上げる
  const narrationAssetId = ref<string | null>(null)
  // 選べる音声の素材（新しい順）
  const audioAssets = ref<Asset[]>([])

  const loading = ref(false)
  const error = ref('')
  const { addJob } = useJobs()
  const assets = computed(getAssets)

  const totalSeconds = computed(() => Math.round(sumSeconds(getScript())))
  const lengthOk = computed(() => canGenerate(totalSeconds.value))
  // 参考素材が、動画を作るAIに渡せる数を超えているときの理由。超えていなければ null。表示するときに t() で今の言語にする
  const referenceProblem = computed(() => videoReferenceProblem(assets.value, totalSeconds.value))

  // 音声の素材の一覧を読む。画面を開いたときと、選ぶ欄を開いたときに読み直す（Narration で作った音声を拾うため）
  async function loadAudioAssets() {
    try {
      const res = await fetch('/api/assets')
      if (!res.ok) return
      audioAssets.value = ((await res.json()) as Asset[]).filter((asset) => asset.kind === 'audio')
      // 選んでいた音声が消されていたら、選んでいない状態に戻す
      if (narrationAssetId.value && !audioAssets.value.some((asset) => asset.id === narrationAssetId.value)) {
        narrationAssetId.value = null
      }
    } catch {
      // 読めなければ、今の一覧のままにする
    }
  }
  onMounted(() => void loadAudioAssets())

  async function submit() {
    loading.value = true
    error.value = ''
    try {
      const res = await fetch('/api/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          script: getScript(),
          orientation: orientation.value,
          narrator_voice: narratorVoice.value,
          subtitles: subtitles.value,
          instructions: instructions.value,
          narration_asset_id: narrationAssetId.value,
          // 台本を作ったときと同じ素材を、同じ並びで渡す
          asset_ids: assets.value.map((asset) => asset.id),
        }),
      })
      // JSONでない応答（想定外のエラー）は null にして、決まった文章にまとめる
      const body: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(body, res.status, { en: 'Requesting the video', ja: '動画' }))
        return
      }
      addJob(body as VideoJob)
    } catch {
      error.value = t({ en: 'Cannot connect to the backend.', ja: 'バックエンドに接続できません。' })
    } finally {
      loading.value = false
    }
  }

  return {
    orientation,
    orientationMismatch,
    narratorVoice,
    subtitles,
    instructions,
    narrationAssetId,
    audioAssets,
    loadAudioAssets,
    loading,
    error,
    totalSeconds,
    lengthOk,
    assets,
    referenceProblem,
    submit,
  }
}
