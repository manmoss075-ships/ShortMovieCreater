import { onBeforeUnmount, type Ref, watch } from 'vue'

// active が true のあいだだけ、再読み込みやタブを閉じるときに、ブラウザーの確認を出す（文面はブラウザーが決める）
export function useLeaveWarning(active: Ref<boolean>) {
  function onBeforeUnload(event: BeforeUnloadEvent) {
    event.preventDefault()
  }

  watch(
    active,
    (on) => {
      if (on) window.addEventListener('beforeunload', onBeforeUnload)
      else window.removeEventListener('beforeunload', onBeforeUnload)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => window.removeEventListener('beforeunload', onBeforeUnload))
}
