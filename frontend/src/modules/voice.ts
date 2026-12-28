// 字幕をAIの声で読み上げるときの計算。Vue も fetch も使わない。
// 声は、いくつかの字幕をまとめて1本の音声（AudioClip の speech）にし、字幕のほう（SubtitleClip の spoken）に、
// 読み上げたときの文と、その音声の中のどこが自分の声かを残す

import type { NarrationScript, SpeechLine } from '../types/api.ts'
import type { Localized } from './i18n.ts'
import {
  type AudioClip,
  joinSeconds,
  MAX_MOVIE_AUDIO_CLIPS,
  MIN_CLIP_SECONDS,
  newKey,
  snap,
  type Spoken,
  type SubtitleClip,
  subtitleEnd,
  type VideoClip,
  videoTotal,
} from './movie.ts'
import { MAX_NARRATION_LINES, MAX_NARRATION_SECONDS } from './narration.ts'

// 小数の誤差（秒）
const EPSILON = 1e-6
// 声が字幕より長いとみなす差（秒）。これより小さい差は、見て分からない
const NOTICEABLE_SECONDS = 0.15

// 声の調子。AIには書かせず、選んだ調子ごとに決まった英語の文（全体の調子 style と、読み方 delivery）を渡す
export const VOICE_TONES = ['normal', 'calm', 'cheerful', 'serious', 'gentle'] as const
export type VoiceTone = (typeof VOICE_TONES)[number]
export const VOICE_TONE_LABELS: Record<VoiceTone, Localized> = {
  normal: { en: 'Normal', ja: 'ふつう' },
  calm: { en: 'Calm', ja: '落ち着いた' },
  cheerful: { en: 'Cheerful', ja: '元気な' },
  serious: { en: 'Serious', ja: '真剣な' },
  gentle: { en: 'Gentle', ja: 'やさしい' },
}
const TONE_WORDS: Record<VoiceTone, { style: string; delivery: string }> = {
  normal: {
    style: 'A natural, clear voice-over for a short social media video',
    delivery: 'at a natural pace, in the language of the text',
  },
  calm: {
    style: 'A calm, relaxed, clear voice-over for a short social media video',
    delivery: 'calmly, at a slightly slower pace, in the language of the text',
  },
  cheerful: {
    style: 'A cheerful, energetic, clear voice-over for a short social media video',
    delivery: 'brightly and energetically, at a lively pace, in the language of the text',
  },
  serious: {
    style: 'A serious, composed, clear voice-over for a short social media video',
    delivery: 'seriously and steadily, at a natural pace, in the language of the text',
  },
  gentle: {
    style: 'A gentle, warm, clear voice-over for a short social media video',
    delivery: 'softly and warmly, at a natural pace, in the language of the text',
  },
}

// 読み上げる字幕。文字があって、映像の終わりより前に始まるものを、時間の順に並べる
export function readableSubtitles(videoClips: VideoClip[], subtitles: SubtitleClip[]): SubtitleClip[] {
  const total = videoTotal(videoClips)
  return subtitles.filter((clip) => clip.text.trim() !== '' && clip.at < total - EPSILON).sort((a, b) => a.at - b.at)
}

// まとめて読み上げられない理由。できるなら null。targets は時間の順
export function speechProblem(targets: SubtitleClip[]): Localized | null {
  const first = targets[0]
  const last = targets.at(-1)
  if (!first || !last) return { en: 'There are no subtitles to read.', ja: '読み上げる字幕がありません。' }
  if (targets.length > MAX_NARRATION_LINES) {
    return {
      en: `There are ${targets.length} subtitles. Up to ${MAX_NARRATION_LINES} can be read at once. Read them one by one from each subtitle, or reduce them.`,
      ja: `字幕が${targets.length}個あります。まとめて読み上げられるのは${MAX_NARRATION_LINES}個までです。字幕を1つずつ選んで読み上げるか、数を減らしてください。`,
    }
  }
  if (last.at - first.at > MAX_NARRATION_SECONDS + EPSILON) {
    return {
      en: `The subtitles span more than ${MAX_NARRATION_SECONDS} seconds, which is too long to read at once. Read them one by one from each subtitle.`,
      ja: `はじめの字幕から最後の字幕までが${MAX_NARRATION_SECONDS}秒を超えているので、まとめて読み上げられません。字幕を1つずつ選んで読み上げてください。`,
    }
  }
  return null
}

// 読み上げを頼む台本。時刻は、はじめの字幕からの秒
export function speechScript(title: string, targets: SubtitleClip[], tone: VoiceTone): NarrationScript {
  const start = targets[0]?.at ?? 0
  const { style, delivery } = TONE_WORDS[tone]
  return {
    title,
    voice_style: style,
    lines: targets.map((clip) => ({ start_seconds: snap(clip.at - start), text: clip.text.trim(), delivery })),
  }
}

// ---- 字幕と声のつながり

export type Voice = { clip: AudioClip; start: number; end: number }

// spoken の声が入っている音声のクリップと、その声のタイムラインの上の範囲（秒）。消した・切り落としたなら null
export function voiceOf(spoken: Spoken | undefined, audioClips: AudioClip[]): Voice | null {
  if (!spoken) return null
  const clip = audioClips.find(
    (item) => item.speech === spoken.id && spoken.start >= item.start - EPSILON && spoken.start < item.start + item.seconds - EPSILON,
  )
  if (!clip) return null
  const start = clip.at + spoken.start - clip.start
  return { clip, start, end: Math.min(clip.at + spoken.end - clip.start, clip.at + clip.seconds) }
}

// 改行や空白だけの違いは、声には関係しない
function sameWords(a: string, b: string): boolean {
  return a.replace(/\s+/g, '') === b.replace(/\s+/g, '')
}

// 読み上げたあとに、字幕の文を直したか（声が残っているときだけ）
export function voiceDiffers(subtitle: SubtitleClip, audioClips: AudioClip[]): boolean {
  return subtitle.spoken !== undefined && !sameWords(subtitle.text, subtitle.spoken.text) && voiceOf(subtitle.spoken, audioClips) !== null
}

// 声が、字幕の消えたあとまで続く長さ（秒）。続かなければ 0
export function voiceOverrun(subtitle: SubtitleClip, audioClips: AudioClip[]): number {
  const voice = voiceOf(subtitle.spoken, audioClips)
  const over = voice ? voice.end - subtitleEnd(subtitle) : 0
  return over > NOTICEABLE_SECONDS ? Math.round(over * 10) / 10 : 0
}

// key の字幕の出る時間を、声の終わりまで延ばす。同じ段の次の字幕と、映像の終わりは越えない。何も変わらなければ、同じ並びを返す
export function extendToVoice(videoClips: VideoClip[], subtitles: SubtitleClip[], audioClips: AudioClip[], keys: ReadonlySet<string>): SubtitleClip[] {
  const total = videoTotal(videoClips)
  let changed = false
  const next = subtitles.map((subtitle) => {
    const voice = keys.has(subtitle.key) && voiceOverrun(subtitle, audioClips) > 0 ? voiceOf(subtitle.spoken, audioClips) : null
    if (!voice) return subtitle
    const following = subtitles.filter((other) => other.track === subtitle.track && other.key !== subtitle.key && other.at >= subtitle.at).map((other) => other.at)
    // 刻みは切り上げて、声の終わりを切らない
    const end = Math.min(Math.ceil(voice.end * 10 - EPSILON) / 10, total, ...following)
    const seconds = snap(end - subtitle.at)
    if (seconds <= subtitle.seconds + EPSILON) return subtitle
    changed = true
    return { ...subtitle, seconds }
  })
  return changed ? next : subtitles
}

// targets を読み上げ直す前に、前の声を音声のクリップから抜く。ほかの字幕の声が入っているところは残す。
// others は、読み上げ直さない字幕
export function withoutVoices(audioClips: AudioClip[], targets: SubtitleClip[], others: SubtitleClip[]): AudioClip[] {
  let clips = audioClips
  for (const { spoken } of targets) {
    const old = voiceOf(spoken, clips)?.clip
    if (!spoken || !old) continue
    const oldEnd = old.start + old.seconds
    const parts = [
      { ...old, seconds: snap(spoken.start - old.start) },
      { ...old, key: newKey('audio'), at: snap(old.at + spoken.end - old.start), start: snap(spoken.end), seconds: snap(oldEnd - snap(spoken.end)) },
    ].filter((part) => part.seconds >= MIN_CLIP_SECONDS && others.some((other) => voiceOf(other.spoken, [part]) !== null))
    clips = clips.flatMap((clip) => (clip === old ? parts : [clip]))
  }
  return clips
}

// 頼んだときの字幕。start は、音声の頭から数えた、読み始めるはずの時刻（秒）
export type SpeechTarget = { key: string; text: string; start: number }

// できた音声 clip（at は決めていない）を、今の字幕の時間に合わせて置く。lines は、targets と同じ順の声の範囲。
// 待っている間に字幕をすべて消していたら null。moved は、字幕の時間が変わっていて、声とずれているものがあるか
export function placeSpeech(
  audioClips: AudioClip[],
  subtitles: SubtitleClip[],
  clip: AudioClip,
  targets: SpeechTarget[],
  lines: SpeechLine[],
): { audioClips: AudioClip[]; subtitles: SubtitleClip[]; keys: Set<string>; moved: boolean } | null {
  const found = targets.flatMap((target, index) => {
    const subtitle = subtitles.find((item) => item.key === target.key)
    const line = lines[index]
    return subtitle && line ? [{ subtitle, target, line }] : []
  })
  const first = found[0]
  if (!first || !clip.speech) return null
  const at = snap(Math.max(0, first.subtitle.at - first.target.start))
  const id = clip.speech
  const keys = new Set(found.map(({ subtitle }) => subtitle.key))
  const spoken = new Map(
    found.map(({ subtitle, target, line }) => [subtitle.key, { id, text: target.text, start: line.start_seconds, end: line.end_seconds }]),
  )
  return {
    audioClips: [
      ...withoutVoices(
        audioClips,
        found.map(({ subtitle }) => subtitle),
        subtitles.filter((subtitle) => !keys.has(subtitle.key)),
      ),
      { ...clip, at },
    ],
    subtitles: subtitles.map((subtitle) => (keys.has(subtitle.key) ? { ...subtitle, spoken: spoken.get(subtitle.key) } : subtitle)),
    keys,
    moved: found.some(({ subtitle, target }) => Math.abs(subtitle.at - at - target.start) > NOTICEABLE_SECONDS),
  }
}

// ---- 書き出し

// 場面のつなぎ目を重ねると、映像と字幕はその分だけ前にずれる（バックエンドの services/movie.py）。
// 声が字幕からずれないよう、読み上げの音声も同じだけ前にずらす。途中につなぎ目があれば、そこで分けて置く。
// 音楽はそのまま返す。分けると数の上限を超えるなら、分けずに頭だけを合わせる
export function shiftVoices(videoClips: VideoClip[], subtitles: SubtitleClip[], audioClips: AudioClip[]): AudioClip[] {
  const joins: { at: number; overlap: number }[] = []
  let end = 0
  for (const [index, clip] of videoClips.entries()) {
    const previous = videoClips[index - 1]
    if (previous) joins.push({ at: end, overlap: joinSeconds(previous, clip) })
    end += clip.seconds
  }
  if (joins.every(({ overlap }) => overlap === 0)) return audioClips
  const shiftAt = (at: number) => joins.reduce((sum, join) => (join.at <= at + EPSILON ? sum + join.overlap : sum), 0)

  const shifted = (clip: AudioClip, split: boolean): AudioClip[] => {
    if (!clip.speech) return [clip]
    const lines = subtitles
      .flatMap(({ spoken }) => {
        const voice = voiceOf(spoken, [clip])
        return spoken && voice ? [{ from: spoken.start, shift: shiftAt(voice.start) }] : []
      })
      .sort((a, b) => a.from - b.from)
    const groups = lines.filter((line, index) => index === 0 || line.shift !== lines[index - 1]?.shift)
    if (!split || groups.length < 2) return [{ ...clip, at: Math.max(0, clip.at - (groups[0]?.shift ?? shiftAt(clip.at))) }]
    return groups.map(({ from, shift }, index) => {
      const start = index === 0 ? clip.start : from
      const stop = groups[index + 1]?.from ?? clip.start + clip.seconds
      return { ...clip, start, seconds: Math.max(MIN_CLIP_SECONDS, stop - start), at: Math.max(0, clip.at + start - clip.start - shift) }
    })
  }
  const parts = audioClips.flatMap((clip) => shifted(clip, true))
  return parts.length <= MAX_MOVIE_AUDIO_CLIPS ? parts : audioClips.flatMap((clip) => shifted(clip, false))
}
