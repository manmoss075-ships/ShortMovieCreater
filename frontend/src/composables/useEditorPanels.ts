import { ref } from 'vue'

// 編集の画面の、欄の開け閉め。左・真ん中・右・下の部品が同じものを見るので、関数の外に1つだけ持つ

// 足すものの一覧。'media' は場面（画像・動画）、'audio' は音声を、右クリックなどで決めた位置か再生位置に置く。
// 'music' は音楽（動画の頭から鳴らす）で、replaceKey があれば、その音楽と入れ替える
export type SourceList = { list: 'media' | 'audio' } | { list: 'music'; replaceKey: string | null }

// 左の列に出している、足すものの一覧。閉じていれば（中身を出していれば）null
const source = ref<SourceList | null>(null)

function openSource(list: 'media' | 'audio') {
  source.value = { list }
}

function openMusic(replaceKey: string | null = null) {
  source.value = { list: 'music', replaceKey }
}

function closeSource() {
  source.value = null
}

// タイムラインを開いているか。次に開いたときも同じにするよう、ブラウザーに残す
const TIMELINE_KEY = 'editor-timeline-open'

function readTimelineOpen(): boolean {
  try {
    return localStorage.getItem(TIMELINE_KEY) === 'true'
  } catch {
    return false
  }
}

const timelineOpen = ref(readTimelineOpen())

function setTimelineOpen(open: boolean) {
  timelineOpen.value = open
  try {
    localStorage.setItem(TIMELINE_KEY, String(open))
  } catch {
    // 残せなくても、開け閉めはできる
  }
}

// 右の欄の、文字の欄に移ってほしい字幕の key。移ったら null に戻す
const textFocusKey = ref<string | null>(null)

// 狭い画面で、選んだものの設定を下から出しているか
const sheetOpen = ref(false)

// 右の欄に出している、AIの欄。'script' は動画を作ってもらうための台本、'speech' は字幕の読み上げ。
// 何も選んでいないときに出す。閉じていれば null
const aiPanel = ref<'script' | 'speech' | null>(null)

export function useEditorPanels() {
  return { aiPanel, source, openSource, openMusic, closeSource, timelineOpen, setTimelineOpen, textFocusKey, sheetOpen }
}
