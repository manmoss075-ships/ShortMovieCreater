import { nextTick, onBeforeUnmount, type Ref } from 'vue'

// Movie Editor の Timeline の下の欄（body）のスクロール。上に数値の欄、下に足すものの一覧（list）が並ぶ。
// 素材を足すと数値の欄が開いて一覧を押し下げるので、その分だけスクロールして、一覧の見えている位置を保つ。
// grid は一覧の中の素材の一覧（AssetGrid）を包む要素。
// ブラウザーの標準の位置の固定と二重に動かないよう、body には CSS で overflow-anchor: none を付けておく
export function useSourceListScroll(body: Ref<HTMLElement | null>, list: Ref<HTMLElement | null>, grid: Ref<HTMLElement | null>) {
  // スクロールだけでは位置を保てないときに、一覧の上下に付けた余白を外す
  function clearRoom() {
    if (!list.value) return
    list.value.style.marginTop = ''
    list.value.style.marginBottom = ''
  }

  // 数値の欄が見えるよう、いちばん上に戻す
  function showTop() {
    clearRoom()
    if (body.value) body.value.scrollTop = 0
  }

  // これからの描き直しで数値の欄の高さが変わっても、一覧を画面の同じ位置に置く。描き直す前に呼ぶ。
  // added は一覧から足したとき。それ以外（クリップを外したときなど）は、ブラウザーの標準の固定と同じく、
  // 下にスクロールしているときだけ、スクロールで届く範囲で保つ
  function keepList(added: boolean) {
    const bodyElement = body.value
    const listElement = list.value
    if (!bodyElement || !listElement || listElement.offsetHeight === 0) return
    const keep = added || bodyElement.scrollTop > 0
    const top = listElement.getBoundingClientRect().top
    const offset = top - bodyElement.getBoundingClientRect().top
    // 一覧が、もとの位置から下にずれた量（px）。上にずれていれば負
    const moved = () => listElement.getBoundingClientRect().top - top

    void nextTick(() => {
      clearRoom()
      if (!keep) return
      bodyElement.scrollTop += moved()
      if (!added) return
      // 数値の欄が前より低くなり、いちばん上まで戻しても一覧が上にずれるなら、一覧の上を空ける
      if (moved() < -1) {
        const natural = listElement.getBoundingClientRect().top - bodyElement.getBoundingClientRect().top + bodyElement.scrollTop
        listElement.style.marginTop = `${Math.max(0, offset - natural)}px`
        bodyElement.scrollTop += moved()
      }
      // 一覧が短く、いちばん下までスクロールしても下にずれるなら、足りない分だけ一覧の下を空ける
      if (moved() > 1) {
        listElement.style.marginBottom = `${moved()}px`
        bodyElement.scrollTop += moved()
      }
    })
  }

  // 素材の一覧を作り直すと、読み込みが終わるまで空になって縮む。スクロールの位置や下のビートの一覧がずれないよう、
  // 読み込みが終わって中身が出るまで、今の高さを保つ。作り直す前に呼ぶ
  let observer: MutationObserver | undefined

  function holdGrid() {
    const element = grid.value
    if (!element || element.offsetHeight === 0) return
    observer?.disconnect()
    element.style.minHeight = `${element.offsetHeight}px`
    void nextTick(() => {
      observer = new MutationObserver(releaseGrid)
      observer.observe(element, { childList: true, subtree: true })
    })
  }

  function releaseGrid() {
    observer?.disconnect()
    if (grid.value) grid.value.style.minHeight = ''
  }

  onBeforeUnmount(() => observer?.disconnect())

  return { keepList, showTop, clearRoom, holdGrid }
}
