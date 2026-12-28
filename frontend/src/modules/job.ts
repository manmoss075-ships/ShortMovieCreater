import type { AppNotification, Job } from '../types/api.ts'
import type { Localized } from './i18n.ts'

// 進めていること・できた・できなかったの文
type JobText = { running: Localized; done: Localized; failed: Localized }
const JOB_TEXTS: Record<Exclude<Job['kind'], 'video'> | 'made' | 'edited', JobText> = {
  youtube_import: {
    running: { en: 'Importing from YouTube', ja: 'YouTubeから取り込んでいます' },
    done: { en: 'Imported the YouTube video', ja: 'YouTubeの動画を取り込みました' },
    failed: { en: 'The YouTube import failed', ja: 'YouTubeの動画を取り込めませんでした' },
  },
  layout: {
    running: { en: 'Making a vertical video', ja: '縦型の動画を作っています' },
    done: { en: 'The vertical video is ready', ja: '縦型の動画ができました' },
    failed: { en: 'The vertical video failed', ja: '縦型の動画を作れませんでした' },
  },
  movie: {
    running: { en: 'Exporting the project', ja: '作品を書き出しています' },
    done: { en: 'Exported the project', ja: '作品を書き出しました' },
    failed: { en: 'The export failed', ja: '作品を書き出せませんでした' },
  },
  narration: {
    running: { en: 'Making the AI voice', ja: 'AIの声を作っています' },
    done: { en: 'The AI voice is ready', ja: 'AIの声ができました' },
    failed: { en: 'The AI voice failed', ja: 'AIの声を作れませんでした' },
  },
  made: {
    running: { en: 'Making the AI video', ja: 'AIの動画を作っています' },
    done: { en: 'The AI video is ready', ja: 'AIの動画ができました' },
    failed: { en: 'The AI video failed', ja: 'AIの動画を作れませんでした' },
  },
  edited: {
    running: { en: 'The AI is editing a video', ja: 'AIが動画を直しています' },
    done: { en: 'The edited video is ready', ja: 'AIが直した動画ができました' },
    failed: { en: 'The AI could not edit the video', ja: 'AIが動画を直せませんでした' },
  },
}

export function jobText(job: Job): Localized {
  if (job.kind !== 'video') return JOB_TEXTS[job.kind][job.status]
  return JOB_TEXTS[job.source_video_id === null ? 'made' : 'edited'][job.status]
}

// 通知のタイトルの始まり（ジョブの種類の名前）と、その種類。バックエンドの services の JobRunner の名前と同じ
const TITLE_KINDS: [string, keyof typeof JOB_TEXTS][] = [
  ['YouTube取り込み', 'youtube_import'],
  ['縦型レイアウト', 'layout'],
  ['タイムラインからの動画の作成', 'movie'],
  ['ナレーション', 'narration'],
  ['動画', 'made'],
]

// 通知の見出し。job は、その通知のジョブ（もう無ければ null で、通知の文から種類を決める）
export function notificationText({ title, status }: Pick<AppNotification, 'title' | 'status'>, job: Job | null): string | Localized {
  if (job && job.status === status) return jobText(job)
  const kind = TITLE_KINDS.find(([start]) => title.startsWith(start))?.[1]
  return kind ? JOB_TEXTS[kind][status] : title
}

// 実行中のものをやめる前に聞く文。AIに頼んだものは、やめても料金がかかる
export function stopQuestion(job: Job): Localized {
  if (job.kind === 'narration') {
    return {
      en: 'Stop making this voice?\nLines already sent to the AI are charged. The remaining lines are not made.',
      ja: 'この読み上げをやめますか？\nもうAIに頼んだ行の分は、料金がかかります。残りの行は作りません。',
    }
  }
  if (job.kind === 'video') {
    return {
      en: 'Stop waiting for this video?\nThe request to the AI cannot be taken back, so it still costs money. The finished video is kept.',
      ja: 'この動画を待つのをやめますか？\nAIに頼んだことは取り消せないので、料金はかかります。できた動画は残ります。',
    }
  }
  return { en: 'Stop this? It does not cost anything.', ja: '途中でやめますか？ 料金はかかりません。' }
}

// 秒数を「45秒」「2分5秒」の形にする
export function formatElapsed(seconds: number): Localized {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return minutes > 0 ? { en: `${minutes}m ${rest}s`, ja: `${minutes}分${rest}秒` } : { en: `${rest}s`, ja: `${rest}秒` }
}

// 終わったジョブでできた動画のID（取り込みと読み上げは、動画ではなく素材を作るので含まない）
export function finishedVideoIds(jobs: Job[]): string[] {
  return jobs.flatMap((job) => ('video' in job && job.video ? [job.video.id] : []))
}

// 一覧の中の1件を新しい内容に入れ替える。一覧に無ければ先頭に足す
export function upsertJob(jobs: Job[], job: Job): Job[] {
  return jobs.some((j) => j.id === job.id) ? jobs.map((j) => (j.id === job.id ? job : j)) : [job, ...jobs]
}
