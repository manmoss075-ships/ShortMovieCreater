import { computed, ref } from 'vue'
import { CANNOT_CONNECT, errorMessage } from '../modules/apiError.ts'
import type { Localized } from '../modules/i18n.ts'
import type { Job, VideoJob } from '../types/api.ts'
import type { AiReason } from './useAiConfirm.ts'
import { useJobs } from './useJobs.ts'

// 作ってある動画を、AIに直してもらう。直した動画は、もとの動画とは別の、新しい動画になる
const { jobs, trackJob } = useJobs()

const UNSURE: Localized = {
  en: 'No answer was received, so the request may have gone through. Check the bell at the top before asking again, so you are not charged twice.',
  ja: '返事を受け取れませんでしたが、頼めているかもしれません。もう一度頼むと料金が2回かかることがあるので、先に上のベルを確かめてください。',
}

function editsOf(list: Job[], videoId: string): VideoJob[] {
  return list.filter((job): job is VideoJob => job.kind === 'video' && job.source_video_id === videoId)
}

export function useVideoEdit(videoId: string) {
  const instructions = ref('')
  // この動画を直したもののうち、いちばん新しいもの（一覧は新しい順）
  const latest = computed(() => editsOf(jobs.value, videoId)[0] ?? null)

  // 返事を受け取れなかったとき、届いていたかをジョブの一覧で確かめる。
  // この動画を直すのは、前のものが終わってからなので、知らないものがあれば、いま頼んだもの
  async function findAsked(known: ReadonlySet<string>): Promise<AiReason | null> {
    try {
      const res = await fetch('/api/jobs')
      if (!res.ok) return UNSURE
      const asked = editsOf((await res.json()) as Job[], videoId).find((job) => !known.has(job.id))
      if (!asked) return CANNOT_CONNECT
      trackJob(asked)
      return null
    } catch {
      return UNSURE
    }
  }

  // 頼む。頼めなければ、その理由を返す
  async function ask(): Promise<AiReason | null> {
    const known = new Set(jobs.value.map((job) => job.id))
    const res = await fetch(`/api/videos/${videoId}/edits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instructions: instructions.value.trim() }),
    }).catch(() => null)
    const body: unknown = await res?.json().catch(() => null)
    if (res && !res.ok && res.status < 500) return errorMessage(body, res.status, { en: 'Editing the video', ja: '直した動画' })
    if (res?.ok && body) trackJob(body as VideoJob)
    else {
      const failed = await findAsked(known)
      if (failed) return failed
    }
    instructions.value = ''
    return null
  }

  return { instructions, latest, ask }
}
