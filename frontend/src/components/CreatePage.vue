<script setup lang="ts">
import { useNavigation } from '../composables/useNavigation.ts'
import ScriptForm from './ScriptForm.vue'
import YoutubePage from './YoutubePage.vue'

// ふだんは YouTube の画面。AI の画面との行き来は、それぞれの画面の中のリンクで行う
const { createTab } = useNavigation()
</script>

<template>
  <section class="create-page">
    <!-- 台本と取り込みの入力は、もう一方の画面を見ている間も残しておく -->
    <ScriptForm v-show="createTab === 'script'" />
    <YoutubePage v-show="createTab === 'youtube'" />
  </section>
</template>
