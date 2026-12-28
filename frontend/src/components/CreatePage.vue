<script setup lang="ts">
import { useNavigation } from '../composables/useNavigation.ts'
import AiVideoPage from './AiVideoPage.vue'
import YoutubePage from './YoutubePage.vue'

// ふだんは YouTube の画面。AI Video の画面との行き来は、それぞれの画面の中のリンクで行う
const { createTab } = useNavigation()
</script>

<template>
  <section class="create-page">
    <!-- 動画の設定と取り込みの入力は、もう一方の画面を見ている間も残しておく -->
    <AiVideoPage v-show="createTab === 'script'" />
    <YoutubePage v-show="createTab === 'youtube'" />
  </section>
</template>
