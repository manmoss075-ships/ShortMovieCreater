import { ref, watch } from 'vue'
import { peaksOf } from '../modules/music.ts'

// 波形の棒の数
const BARS = 96
// これより長い音声は、読むのに時間とメモリーがかかるので、波形を出さない（秒）
const MAX_SECONDS = 1200

// 一度作った波形は使い回す（URL ごと）
const cache = new Map<string, number[]>()

async function load(url: string): Promise<number[]> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(String(res.status))
  // 高さだけ分かればよいので、粗く読む
  const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await res.arrayBuffer())
  return peaksOf(audio.getChannelData(0), BARS)
}

// 音声の波形（棒の高さ 0〜1 の並び）。読み終わるまでと、読めないときは空
export function useWaveform(source: () => { url: string; seconds: number } | null) {
  const peaks = ref<number[]>([])
  watch(
    () => source()?.url ?? null,
    async (url) => {
      peaks.value = (url !== null && cache.get(url)) || []
      if (url === null || peaks.value.length > 0 || (source()?.seconds ?? 0) > MAX_SECONDS) return
      const made = await load(url).catch(() => null)
      if (!made) return
      cache.set(url, made)
      if (source()?.url === url) peaks.value = made
    },
    { immediate: true },
  )
  return peaks
}
