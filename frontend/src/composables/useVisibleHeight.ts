import { onBeforeUnmount, onMounted, ref } from 'vue'

// 見えている高さが窓のこの割合より低ければ、画面のキーボードが出ているとみなす
const KEYBOARD_RATIO = 0.75

// 画面のキーボードに隠れていない部分の高さ（px）。キーボードが出ていなければ null。
// キーボードを出しても 100vh は変わらないので、打っている行が隠れないよう、画面の高さをこれに合わせる
export function useVisibleHeight() {
  const height = ref<number | null>(null)
  const keyboard = ref(false)

  function measure() {
    const viewport = window.visualViewport
    // 指で拡大しているときも低くなるので、そのときは合わせない
    keyboard.value = viewport !== null && viewport.scale < 1.05 && viewport.height < window.innerHeight * KEYBOARD_RATIO
    height.value = keyboard.value && viewport ? viewport.height : null
    // ブラウザーが、打っている欄を見せようとずらした分を戻す（高さを合わせたので、ずらさなくても見える）
    if (keyboard.value) window.scrollTo(0, 0)
  }

  onMounted(() => window.visualViewport?.addEventListener('resize', measure))
  onBeforeUnmount(() => window.visualViewport?.removeEventListener('resize', measure))

  return { height, keyboard }
}
