<script setup lang="ts">
import { type Film, useFilmstrip } from '../composables/useFilmstrip.ts'

// 動画のコマを時間に沿って並べた帯。置いた要素（position の付いたもの）いっぱいに広がり、押す・掴むは下の要素に通す。
// 受け取るものは composables/useFilmstrip.ts の Film
const props = defineProps<Film>()

const { tiles } = useFilmstrip(() => props)
</script>

<template>
  <span class="film-strip" aria-hidden="true">
    <span
      v-for="tile in tiles"
      :key="tile.key"
      :style="{ left: `${tile.left}px`, width: `${tile.width}px`, backgroundImage: tile.picture ? `url(${tile.picture})` : undefined }"
    />
  </span>
</template>
