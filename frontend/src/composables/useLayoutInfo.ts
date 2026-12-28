import { ref } from 'vue'
import type { LayoutStylesInfo } from '../types/api.ts'

// ずっと出す文字の、決まった見た目と置き場所（Shorts と同じ、保存した見た目か layout.toml）。
// 編集の画面のどの部品からも同じものを見るので、関数の外に1つだけ持つ。読めるまでは null
const info = ref<LayoutStylesInfo | null>(null)

// 読み直す。Shorts で見た目を保存したかもしれないので、編集の画面を開くたびに呼ぶ。読めなければ、前のもののまま
async function load() {
  try {
    const res = await fetch('/api/videos/layouts/styles')
    if (res.ok) info.value = (await res.json()) as LayoutStylesInfo
  } catch {
    // つながらないことは、保存の状態で分かる
  }
}

export function useLayoutInfo() {
  return { info, load }
}
