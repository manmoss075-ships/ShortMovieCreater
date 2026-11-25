<script setup lang="ts">
import { ref } from 'vue'
import { useLightning } from '../composables/useLightning.ts'

const canvas = ref<HTMLCanvasElement | null>(null)
useLightning(canvas)
</script>

<template>
  <!-- 背景に落ちる稲妻（飾り）。画面の奥に置き、押したり選んだりできないようにしてある -->
  <canvas ref="canvas" class="lightning" aria-hidden="true" />
</template>
