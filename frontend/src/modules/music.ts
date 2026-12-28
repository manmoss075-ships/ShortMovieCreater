// 動画に付ける音楽の計算。Vue も fetch も使わない。total は動画（映像のトラック）の長さ（秒）

import { type AudioClip, audioEnd, clamp, MAX_AUDIO_REPEAT, MIN_CLIP_SECONDS, snap } from './movie.ts'

const EPSILON = 1e-6

// 動画の終わりまで鳴るのに要る、繰り返す回数
export function repeatsToFill(clip: AudioClip, total: number): number {
  return clamp(Math.ceil((total - clip.at) / clip.seconds - EPSILON), 1, MAX_AUDIO_REPEAT)
}

// 動画の終わりまで鳴っているか
export function fillsMovie(clip: AudioClip, total: number): boolean {
  return audioEnd(clip) >= total - EPSILON
}

// 動画より短ければ、終わりまで繰り返す。長ければ1回だけ鳴らす（はみ出す分は、書き出すときに切れる）
export function fillMovie(clip: AudioClip, total: number): AudioClip {
  return { ...clip, repeat: repeatsToFill(clip, total) }
}

// 足す音楽の鳴らし方。頭から鳴らし、動画より短ければ繰り返し、終わりを小さくする
export function musicOf(clip: AudioClip, total: number): AudioClip {
  return fillMovie({ ...clip, at: 0, fadeOut: true }, total)
}

// 音楽の終わりを小さくする長さ（秒）。バックエンドの media.py と同じ
const FADE_SECONDS = 1

// at 秒目に鳴らす大きさ。終わり（動画より長ければ動画の終わり）の1秒で消していく
export function musicVolumeAt(clip: AudioClip, at: number, total: number): number {
  if (!clip.fadeOut) return clip.volume
  const end = total > 0 ? Math.min(audioEnd(clip), total) : audioEnd(clip)
  return clip.volume * clamp((end - at) / FADE_SECONDS, 0, 1)
}

// clip の曲を、next の曲に入れ替える。置いた位置・大きさ・終わり方は残し、動画の終わりまで鳴っていたなら、次の曲もそうする
export function replaceMusic(clip: AudioClip, next: AudioClip, total: number): AudioClip {
  const replaced = { ...next, key: clip.key, at: clip.at, volume: clip.volume, fadeOut: clip.fadeOut }
  return fillsMovie(clip, total) ? fillMovie(replaced, total) : replaced
}

// もとの音声のうち、動画で実際に鳴るところ（1回分）。動画の終わりより後ろは鳴らない
export function heardRange(clip: AudioClip, total: number): { start: number; end: number } {
  const room = total > clip.at ? total - clip.at : clip.seconds
  return { start: clip.start, end: snap(clip.start + Math.min(clip.seconds, room)) }
}

// 使うところを、もとの音声の range の間にする。動画の終わりまで鳴っていたなら、鳴り続けるよう繰り返す回数を合わせる
export function withMusicRange(clip: AudioClip, range: { start: number; end: number }, total: number): AudioClip {
  const start = snap(clamp(range.start, 0, clip.sourceSeconds - MIN_CLIP_SECONDS))
  const seconds = snap(clamp(range.end - start, MIN_CLIP_SECONDS, clip.sourceSeconds - start))
  const next = { ...clip, start, seconds }
  return fillsMovie(clip, total) ? fillMovie(next, total) : next
}

// 鳴るところの長さを変えずに、始まりを start 秒目に動かす
export function slideMusic(clip: AudioClip, start: number, total: number): AudioClip {
  const heard = heardRange(clip, total)
  const length = heard.end - heard.start
  const next = snap(clamp(start, 0, Math.max(0, clip.sourceSeconds - length)))
  // もとの終わりまで使っていたなら、動かしても終わりまで使う（あとで場面を足したときに、続きが鳴るように）
  const toEnd = clip.start + clip.seconds >= clip.sourceSeconds - 0.15
  return withMusicRange(clip, { start: next, end: toEnd ? clip.sourceSeconds : next + Math.min(clip.seconds, clip.sourceSeconds - next) }, total)
}

// 音の大きさを、count 本の棒の高さ（0〜1）にする。samples は1つのチャンネルの波形
export function peaksOf(samples: Float32Array, count: number): number[] {
  const width = samples.length / count
  const peaks: number[] = []
  for (let index = 0; index < count; index++) {
    let peak = 0
    // 長い曲でもすぐ終わるよう、間を飛ばして見る
    const step = Math.max(1, Math.floor(width / 200))
    for (let i = Math.floor(index * width); i < Math.floor((index + 1) * width); i += step) peak = Math.max(peak, Math.abs(samples[i] ?? 0))
    peaks.push(peak)
  }
  const highest = Math.max(...peaks, 0)
  return highest > 0 ? peaks.map((peak) => peak / highest) : peaks
}
