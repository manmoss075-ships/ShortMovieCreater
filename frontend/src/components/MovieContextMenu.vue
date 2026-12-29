<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { formatClock, TRANSITION_GROUPS } from '../modules/movie.ts'
import type { MovieTransition } from '../types/api.ts'

// Movie の Timeline を右クリックしたときのメニュー。押した位置（秒）に対してできることを並べる。
// 選んだら、その操作をイベントで知らせて閉じる（close）。外を押すか Esc でも閉じる
const props = defineProps<{
  // 画面の上での、右クリックした位置（px）
  x: number
  y: number
  // 押した位置（秒）
  seconds: number
  // 押した位置で映像を分けられるか
  canSplit: boolean
  // 押した位置がつなぎ目の上なら、そのつなぎ目の今の効果。つなぎ目の上でなければ null
  joinTransition: MovieTransition | null
  // クリップの上を押したか（押したなら「このクリップを外す」を出す）
  onClip: boolean
  // 動画を作れるか
  canMake: boolean
}>()
const emit = defineEmits<{
  play: []
  insertVideo: []
  placeAudio: []
  addSubtitle: []
  split: []
  transition: [transition: MovieTransition]
  remove: []
  make: []
  close: []
}>()

const { t } = useLocale()

const menu = ref<HTMLElement | null>(null)
// 画面からはみ出さないように直した位置
const left = ref(props.x)
const top = ref(props.y)
// 切り替えの効果の一覧を開いているか
const transitionsOpen = ref(false)

// 画面の右・下にはみ出すなら、内側に寄せる
async function fit() {
  await nextTick()
  const element = menu.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  left.value = Math.max(4, Math.min(props.x, window.innerWidth - rect.width - 4))
  top.value = Math.max(4, Math.min(props.y, window.innerHeight - rect.height - 4))
}

function toggleTransitions() {
  transitionsOpen.value = !transitionsOpen.value
  void fit()
}

function choose(action: () => void) {
  action()
  emit('close')
}

function onOutside(event: PointerEvent) {
  if (!menu.value?.contains(event.target as Node)) emit('close')
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}

onMounted(() => {
  void fit()
  window.addEventListener('pointerdown', onOutside, true)
  window.addEventListener('keydown', onKey, true)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onOutside, true)
  window.removeEventListener('keydown', onKey, true)
})
</script>

<template>
  <div ref="menu" class="movie-context-menu" role="menu" :style="{ left: `${left}px`, top: `${top}px` }" @contextmenu.prevent>
    <p class="movie-context-title">{{ formatClock(seconds, true) }}</p>
    <button type="button" role="menuitem" class="button-quiet" @click="choose(() => emit('play'))">
      ▶ {{ t({ en: 'Play from here', ja: 'ここから再生' }) }}
    </button>
    <button type="button" role="menuitem" class="button-quiet" @click="choose(() => emit('insertVideo'))">
      🎬 {{ t({ en: 'Insert a video or image here…', ja: 'ここに動画・画像を挿入…' }) }}
    </button>
    <button type="button" role="menuitem" class="button-quiet" @click="choose(() => emit('placeAudio'))">
      🎵 {{ t({ en: 'Place audio here…', ja: 'ここに音声を置く…' }) }}
    </button>
    <button type="button" role="menuitem" class="button-quiet" @click="choose(() => emit('addSubtitle'))">
      ✎ {{ t({ en: 'Add a subtitle here (T)', ja: 'ここに字幕を入れる（T）' }) }}
    </button>
    <hr />
    <button type="button" role="menuitem" class="button-quiet" :disabled="!canSplit" @click="choose(() => emit('split'))">
      ✂ {{ t({ en: 'Split here (S)', ja: 'ここで分ける（S）' }) }}
    </button>
    <button
      type="button"
      role="menuitem"
      class="button-quiet"
      :disabled="!canSplit && joinTransition === null"
      :aria-expanded="transitionsOpen"
      @click="toggleTransitions"
    >
      ✨
      {{
        joinTransition === null
          ? t({ en: 'Split here with a transition', ja: 'ここで分けて切り替えを入れる' })
          : t({ en: 'Transition at this join', ja: 'このつなぎ目の切り替え' })
      }}
      <span class="movie-context-more" aria-hidden="true">{{ transitionsOpen ? '▴' : '▾' }}</span>
    </button>
    <div v-if="transitionsOpen" class="movie-context-sub" role="group">
      <template v-for="group in TRANSITION_GROUPS" :key="group.label.en">
        <!-- 分けて入れるときは、効果なし（カット）は「ここで分ける」と同じなので出さない -->
        <template v-for="option in group.options" :key="option.value">
          <button
            v-if="joinTransition !== null || option.value !== 'none'"
            type="button"
            role="menuitemradio"
            :aria-checked="joinTransition === option.value"
            :class="['button-quiet', { current: joinTransition === option.value }]"
            @click="choose(() => emit('transition', option.value))"
          >
            {{ t(option.label) }}
          </button>
        </template>
      </template>
    </div>
    <button v-if="onClip" type="button" role="menuitem" class="button-quiet" @click="choose(() => emit('remove'))">
      🗑 {{ t({ en: 'Remove this clip', ja: 'このクリップを外す' }) }}
    </button>
    <hr />
    <button type="button" role="menuitem" class="button-quiet" :disabled="!canMake" @click="choose(() => emit('make'))">
      🎞 {{ t({ en: 'Export', ja: '書き出す' }) }}
    </button>
  </div>
</template>
