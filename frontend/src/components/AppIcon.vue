<script lang="ts">
import {
  ALargeSmall,
  AudioLines,
  Bell,
  Blend,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  CircleQuestionMark,
  Clapperboard,
  CloudCheck,
  Copy,
  Download,
  Ellipsis,
  Expand,
  Film,
  Image,
  ImagePlus,
  LoaderCircle,
  Maximize2,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RectangleHorizontal,
  RectangleVertical,
  Redo2,
  Repeat,
  Scissors,
  Search,
  Settings,
  Shrink,
  Sparkles,
  SquarePlay,
  TextCursorInput,
  Trash2,
  TriangleAlert,
  Type,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  WandSparkles,
  X,
  ZoomIn,
  ZoomOut,
} from '@lucide/vue'

// 画面で使うアイコンは、ここにあるものだけ（Lucide）。同じ操作には、どこでも同じアイコンを使う。
// 足すときは、同じ意味のものが無いか確かめてから、どの操作に使うかの組に入れる
const ICONS = {
  // 道具
  film: Film,
  type: Type,
  music: Music,
  sparkles: Sparkles,
  // 編集
  'undo-2': Undo2,
  'redo-2': Redo2,
  scissors: Scissors,
  copy: Copy,
  'trash-2': Trash2,
  blend: Blend,
  // 再生
  play: Play,
  pause: Pause,
  'volume-2': Volume2,
  'volume-x': VolumeX,
  repeat: Repeat,
  circle: Circle,
  // タイムライン
  'zoom-out': ZoomOut,
  'zoom-in': ZoomIn,
  'maximize-2': Maximize2,
  // 追加
  plus: Plus,
  upload: Upload,
  'square-play': SquarePlay,
  image: Image,
  'image-plus': ImagePlus,
  // 場面と文字
  'rectangle-vertical': RectangleVertical,
  'rectangle-horizontal': RectangleHorizontal,
  expand: Expand,
  shrink: Shrink,
  'a-large-small': ALargeSmall,
  // AI
  clapperboard: Clapperboard,
  'wand-sparkles': WandSparkles,
  'audio-lines': AudioLines,
  // 一覧
  pencil: Pencil,
  'text-cursor-input': TextCursorInput,
  download: Download,
  search: Search,
  ellipsis: Ellipsis,
  // 開閉
  x: X,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  'chevron-left': ChevronLeft,
  check: Check,
  // 状態
  'cloud-check': CloudCheck,
  'loader-circle': LoaderCircle,
  'circle-check': CircleCheck,
  'triangle-alert': TriangleAlert,
  // ヘッダー
  'circle-question-mark': CircleQuestionMark,
  settings: Settings,
  bell: Bell,
}

export type IconName = keyof typeof ICONS
</script>

<script setup lang="ts">
// 線のアイコン。名前は読み上げないので、記号だけのボタンは IconButton を使うか、そばに文字を置く
withDefaults(defineProps<{ name: IconName; size?: 16 | 20 | 32 }>(), { size: 20 })
</script>

<template>
  <component :is="ICONS[name]" class="icon" :size="size" :stroke-width="1.75" aria-hidden="true" />
</template>
