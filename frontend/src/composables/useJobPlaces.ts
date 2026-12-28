import { isFileId, isRecord } from '../modules/savedDraft.ts'

// 時間のかかる処理（ジョブ）が、どの作品のものか。通知を押したときに、その作品を開くために使う。
// ジョブには作品の情報が無いので、頼んだ画面がここに残す。再読み込みしても分かるよう、ブラウザーに置く

const KEY = 'job-places'
// これより古いものは忘れる
const MAX_PLACES = 100

// ticket は、AIに頼んだものなら、その依頼の番号（作品の ai_waits と同じ）
export type JobPlace = { projectId: string; ticket: string | null }

function read(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return isRecord(saved) ? saved : {}
  } catch {
    return {}
  }
}

// null なら、作品とのつながりを忘れる（その作品には入れなかったとき）
export function setJobPlace(jobId: string, place: JobPlace | null) {
  const { [jobId]: _, ...rest } = read()
  const next = Object.entries(rest).slice(1 - MAX_PLACES)
  if (place) next.push([jobId, place])
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(next)))
  } catch {
    // 残せなければ、通知から作品を開けないだけ
  }
}

export function jobPlace(jobId: string): JobPlace | null {
  const place = read()[jobId]
  if (!isRecord(place) || !isFileId(place.projectId)) return null
  return { projectId: place.projectId, ticket: isFileId(place.ticket) ? place.ticket : null }
}
