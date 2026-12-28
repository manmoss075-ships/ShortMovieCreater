import { ref } from 'vue'
import type { Localized } from '../modules/i18n.ts'
import type { AudioClip } from '../modules/movie.ts'
import type { Beat } from '../types/api.ts'
import { useMovieEditor } from './useMovieEditor.ts'
import { useNavigation } from './useNavigation.ts'

// 作品の音楽にしたビートを Beat Editor で直し、戻ってきたら、作り直した音声に入れ替えるかを聞く。関数の外に1つだけ持つ

const { session, audioClips, error, addBeat } = useMovieEditor()
const { go } = useNavigation()

// Beat Editor に開いてほしいビートのID。開いたら null に戻す
const wanted = ref<string | null>(null)
// 直しに行っているビート。updatedAt は、行く前の日時
type Visit = { session: number; clipKey: string; beatId: string; updatedAt: string }
const visit = ref<Visit | null>(null)
// 直して戻ってきたビート。入れ替えるかを聞いている間だけある
const changed = ref<{ name: string; visit: Visit } | null>(null)

const BEAT_GONE: Localized = {
  en: 'This beat was deleted. The music stays as it is.',
  ja: 'このビートは削除されています。音楽はそのまま使えます。',
}

// ビートを読む。無ければ null
async function fetchBeat(id: string): Promise<Beat | null> {
  try {
    const res = await fetch(`/api/beats/${id}`)
    return res.ok ? ((await res.json()) as Beat) : null
  } catch {
    return null
  }
}

// clip のもとになったビートを、Beat Editor で開く。開けなければ、その理由を返す
async function editBeat(clip: AudioClip): Promise<Localized | null> {
  if (!clip.beatId) return null
  const opened = session.value
  const beat = await fetchBeat(clip.beatId)
  if (opened !== session.value) return null
  if (!beat) return BEAT_GONE
  changed.value = null
  visit.value = { session: opened, clipKey: clip.key, beatId: beat.id, updatedAt: beat.updated_at }
  wanted.value = beat.id
  go('beats')
  return null
}

// 作品に戻ってきたとき。ビートが保存し直されていれば、入れ替えるかを聞く
async function checkVisit() {
  const current = visit.value
  if (!current) return
  visit.value = null
  if (!stillThere(current)) return
  const beat = await fetchBeat(current.beatId)
  if (beat && beat.updated_at !== current.updatedAt && stillThere(current)) changed.value = { name: beat.name, visit: current }
}

function stillThere(target: Visit): boolean {
  return target.session === session.value && audioClips.value.some((clip) => clip.key === target.clipKey)
}

// 作り直した音声に入れ替える
async function replaceChanged() {
  const target = changed.value?.visit
  changed.value = null
  if (!target || !stillThere(target)) return
  error.value = ''
  await addBeat(target.beatId, undefined, { replaceKey: target.clipKey })
}

function keepOld() {
  changed.value = null
}

export function useBeatVisit() {
  return { wanted, changed, editBeat, checkVisit, replaceChanged, keepOld }
}
