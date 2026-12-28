import { computed, ref, watch } from 'vue'
import type { YoutubeImportJob } from '../types/api.ts'
import { setJobPlace } from './useJobPlaces.ts'
import { useJobs } from './useJobs.ts'
import { type Place, useMovieEditor } from './useMovieEditor.ts'
import { useProjectEditor } from './useProjectEditor.ts'

// YouTube から取り込んで、終わったら開いている作品の場面にする。
// 待っている間に別の作品を開いたら足さない（取り込んだ動画は素材に残る）。関数の外に1つだけ持つ

const { jobs, trackJob, removeJob } = useJobs()
const { session, addAsset } = useMovieEditor()
const { openId } = useProjectEditor()

// 待っているジョブと、頼んだときの作品の番号・足す位置
const waiting = ref<{ id: string; session: number; place?: Place }[]>([])
const waitingJobs = computed(() => jobs.value.filter((job): job is YoutubeImportJob => job.kind === 'youtube_import' && waiting.value.some(({ id }) => id === job.id)))
// 今の作品のために取り込んでいる（失敗した）もの
const imports = computed(() => waitingJobs.value.filter((job) => waiting.value.some((item) => item.id === job.id && item.session === session.value)))

function importScene(job: YoutubeImportJob, place?: Place) {
  waiting.value = [...waiting.value, { id: job.id, session: session.value, place }]
  if (openId.value !== null) setJobPlace(job.id, { projectId: openId.value, ticket: null })
  trackJob(job)
}

// 取り込みをやめる・失敗の知らせを閉じる
async function dismiss(id: string) {
  await removeJob(id)
  if (jobs.value.some((job) => job.id === id)) return
  waiting.value = waiting.value.filter((item) => item.id !== id)
}

watch(waitingJobs, (list) => {
  for (const { id, asset } of list) {
    const item = waiting.value.find((other) => other.id === id)
    if (!asset || !item) continue
    waiting.value = waiting.value.filter((other) => other !== item)
    // 取り込むときに範囲を選んでいるので、まるごと足す
    if (item.session === session.value) void addAsset(asset, item.place, true)
    // 場面にしなかったので、通知からは素材の画面を開く
    else setJobPlace(id, null)
  }
})

export function useSceneImport() {
  return { imports, importScene, dismiss }
}
