<script setup lang="ts">
import { useNavigation } from '../composables/useNavigation.ts'
import { CREATE_TABS } from '../modules/navigation.ts'
import ScriptForm from './ScriptForm.vue'
import YoutubePage from './YoutubePage.vue'

const { createTab, goCreate } = useNavigation()
</script>

<template>
  <section class="create-page">
    <nav class="sub-tabs" aria-label="作り方">
      <a
        v-for="item in CREATE_TABS"
        :key="item.id"
        :href="`#/create/${item.id}`"
        :class="['sub-tab', { selected: createTab === item.id }]"
        :aria-current="createTab === item.id ? 'page' : undefined"
        @click.prevent="goCreate(item.id)"
      >
        {{ item.label }}
      </a>
    </nav>

    <!-- 台本と取り込みの入力は、ほかのタブを見ている間も残しておく -->
    <ScriptForm v-show="createTab === 'script'" />
    <YoutubePage v-show="createTab === 'youtube'" />
  </section>
</template>
