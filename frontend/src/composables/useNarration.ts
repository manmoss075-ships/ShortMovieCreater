import { computed, ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { Localized } from '../modules/i18n.ts'
import { DEFAULT_NARRATION_SECONDS, lineAfter, narrationProblem, sortedLines } from '../modules/narration.ts'
import { emptyNarrationDraft, type NarrationDraft, parseNarrationDraft, serializeNarrationDraft } from '../modules/narrationDraft.ts'
import type { NarrationJob, NarrationScript, NarrationVoice } from '../types/api.ts'
import { type DraftFormat, isGone, keepDraft } from './useDraft.ts'
import { useJobs } from './useJobs.ts'
import { useLocale } from './useLocale.ts'
import { useSavedScripts } from './useSavedScripts.ts'

// ナレーションの画面の入力値。ほかの画面を見ている間も残すよう、関数の外に1つだけ持つ
const theme = ref('')
const durationSeconds = ref(DEFAULT_NARRATION_SECONDS)
const instructions = ref('')
// もとにする台本（Scenario で保存したもの）のID。選ばなければ null で、テーマから作る
const scenarioId = ref<string | null>(null)
// 今のナレーションの台本。画面の欄で直接書き換える
const script = ref<NarrationScript | null>(null)
const voice = ref<NarrationVoice>('kore')
// 進行中の依頼。'write' はナレーションの台本を書いてもらう、'speak' は音声を作るタスクの依頼
const busy = ref<'write' | 'speak' | null>(null)
const error = ref('')
// error が出た依頼の種類。エラーを、押したボタンの近くに出すために持つ
const errorIn = ref<'write' | 'speak'>('write')

// ---- 書きかけ（ブラウザーに残し、開いたときに戻す）

const NARRATION_DRAFT: DraftFormat<NarrationDraft> = {
  key: 'narration-draft',
  parse: parseNarrationDraft,
  serialize: serializeNarrationDraft,
}

function readDraft(): NarrationDraft {
  return {
    theme: theme.value,
    durationSeconds: durationSeconds.value,
    instructions: instructions.value,
    scenarioId: scenarioId.value,
    script: script.value,
    voice: voice.value,
  }
}

function writeDraft(next: NarrationDraft) {
  theme.value = next.theme
  durationSeconds.value = next.durationSeconds
  instructions.value = next.instructions
  scenarioId.value = next.scenarioId
  script.value = next.script
  voice.value = next.voice
}

const draft = keepDraft(NARRATION_DRAFT, readDraft, writeDraft)
// 書きかけを戻したとき、もう無かったので外したもの
const missing = ref<Localized[]>([])

// 戻した「もとにする台本」がまだあるか確かめ、消えていたら外す
async function checkScenario() {
  const id = scenarioId.value
  if (id === null || !(await isGone(`/api/saved-scripts/${id}`)) || scenarioId.value !== id) return
  scenarioId.value = null
  missing.value = [{ en: 'the saved script it was based on', ja: 'もとにする台本' }]
}
if (draft.resumed.value) void checkScenario()

// 最初からにする。書きかけを捨てて、何も入力していない状態に戻す
function startOver() {
  writeDraft(emptyNarrationDraft())
  missing.value = []
  error.value = ''
  draft.finish()
}

// ナレーションの台本をAIに書いてもらい、手で直して、音声にするタスクを依頼する
export function useNarration() {
  const { t } = useLocale()
  const { scripts } = useSavedScripts()
  const { addJob } = useJobs()

  // もとにする台本。一覧に無ければ（消されたなど）null
  const scenario = computed(() => scripts.value.find((item) => item.id === scenarioId.value) ?? null)
  // 音声にできない理由。できるなら null。表示するときに t() で今の言語にする
  const problem = computed(() => (script.value ? narrationProblem(script.value) : null))

  async function post(url: string, body: unknown, label: { en: string; ja: string }): Promise<unknown | null> {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      // JSONでない応答（想定外のエラー）は null にして、決まった文章にまとめる
      const result: unknown = await res.json().catch(() => null)
      if (!res.ok) {
        error.value = t(errorMessage(result, res.status, label))
        return null
      }
      return result
    } catch {
      error.value = t(CANNOT_CONNECT)
      return null
    }
  }

  // 入力した条件で、ナレーションの台本をAIに書いてもらう。今の台本は置き換わる
  async function write() {
    busy.value = 'write'
    error.value = ''
    errorIn.value = 'write'
    const result = await post(
      '/api/narrations/scripts',
      {
        theme: theme.value,
        duration_seconds: durationSeconds.value,
        instructions: instructions.value,
        scenario: scenario.value?.script ?? null,
      },
      { en: 'Writing the narration', ja: 'ナレーションの台本' },
    )
    if (result) script.value = result as NarrationScript
    busy.value = null
  }

  // index 番目の行の後ろに空の行を足す（行が無ければ先頭に）
  function addLine(index: number) {
    if (!script.value) return
    script.value.lines.splice(index + 1, 0, lineAfter(script.value.lines, index))
  }

  function removeLine(index: number) {
    script.value?.lines.splice(index, 1)
  }

  // 行を読み始める時刻の順に並べ直す
  function sortByStart() {
    if (script.value) script.value.lines = sortedLines(script.value.lines)
  }

  // 今の台本を音声にするタスクを依頼する。依頼できたらタスクの画面へ移る
  async function speak() {
    if (!script.value || problem.value) return
    busy.value = 'speak'
    error.value = ''
    errorIn.value = 'speak'
    const sent = draft.text.value
    const result = await post(
      '/api/narrations',
      { script: { ...script.value, lines: sortedLines(script.value.lines) }, voice: voice.value },
      { en: 'Requesting the narration audio', ja: 'ナレーションの音声' },
    )
    if (result) {
      // 依頼が済んだので、書きかけは消す（待っている間に変えていれば、その続きとして残す）
      if (draft.text.value === sent) draft.finish()
      addJob(result as NarrationJob)
    }
    busy.value = null
  }

  return {
    theme,
    durationSeconds,
    instructions,
    scenarioId,
    scenario,
    script,
    voice,
    busy,
    error,
    errorIn,
    problem,
    draft,
    missing,
    startOver,
    write,
    addLine,
    removeLine,
    sortByStart,
    speak,
  }
}
