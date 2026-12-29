<script setup lang="ts">
import { ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { formatClock, TRANSITION_GROUPS } from '../modules/movie.ts'
import type { MovieTransition } from '../types/api.ts'
import AppMenu from './AppMenu.vue'
import MenuItem from './MenuItem.vue'

// Movie の Timeline を右クリックしたときのメニュー。押した位置（秒）に対してできることを並べる。
// 選んだら、その操作をイベントで知らせて閉じる（close）
defineProps<{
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

// 切り替えの効果の一覧を開いているか
const transitionsOpen = ref(false)

function choose(action: () => void) {
  action()
  emit('close')
}
</script>

<template>
  <AppMenu :label="{ en: 'Actions at this position', ja: 'この位置への操作' }" :point="{ x, y }" @close="emit('close')">
    <p class="menu-title">{{ formatClock(seconds, true) }}</p>
    <MenuItem icon="play" :label="{ en: 'Play from here', ja: 'ここから再生' }" @click="choose(() => emit('play'))" />
    <MenuItem icon="film" :label="{ en: 'Insert a video or image here…', ja: 'ここに動画・画像を挿入…' }" @click="choose(() => emit('insertVideo'))" />
    <MenuItem icon="music" :label="{ en: 'Place audio here…', ja: 'ここに音声を置く…' }" @click="choose(() => emit('placeAudio'))" />
    <MenuItem icon="type" :label="{ en: 'Add a subtitle here', ja: 'ここに字幕を入れる' }" shortcut="T" @click="choose(() => emit('addSubtitle'))" />
    <hr />
    <MenuItem icon="scissors" :label="{ en: 'Split here', ja: 'ここで分ける' }" shortcut="S" :disabled="!canSplit" @click="choose(() => emit('split'))" />
    <MenuItem
      icon="blend"
      :label="
        joinTransition === null
          ? { en: 'Split here with a transition', ja: 'ここで分けて切り替えを入れる' }
          : { en: 'Transition at this join', ja: 'このつなぎ目の切り替え' }
      "
      :disabled="!canSplit && joinTransition === null"
      :expanded="transitionsOpen"
      @click="transitionsOpen = !transitionsOpen"
    />
    <div v-if="transitionsOpen" class="menu-sub" role="group" :aria-label="t({ en: 'Transitions', ja: '切り替えの効果' })">
      <template v-for="group in TRANSITION_GROUPS" :key="group.label.en">
        <!-- 分けて入れるときは、効果なし（カット）は「ここで分ける」と同じなので出さない -->
        <template v-for="option in group.options" :key="option.value">
          <MenuItem
            v-if="joinTransition !== null || option.value !== 'none'"
            :label="option.label"
            :checked="joinTransition === option.value"
            @click="choose(() => emit('transition', option.value))"
          />
        </template>
      </template>
    </div>
    <MenuItem v-if="onClip" icon="trash-2" danger :label="{ en: 'Remove this clip', ja: 'このクリップを外す' }" shortcut="Delete" @click="choose(() => emit('remove'))" />
    <hr />
    <MenuItem :label="{ en: 'Export', ja: '書き出す' }" :disabled="!canMake" @click="choose(() => emit('make'))" />
  </AppMenu>
</template>
