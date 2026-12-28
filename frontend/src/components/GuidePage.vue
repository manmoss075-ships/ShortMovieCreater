<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { GUIDE_LEAD, GUIDE_STEPS, GUIDE_TITLE } from '../modules/guide.ts'

const { t } = useLocale()
</script>

<template>
  <!-- 設定のページの中のタブとして出す。見出しはタブの名前が兼ねる -->
  <section class="guide-page">
    <h3>{{ t(GUIDE_TITLE) }}</h3>
    <p class="guide-lead">{{ t(GUIDE_LEAD) }}</p>
    <ol class="guide-steps">
      <li v-for="(step, index) in GUIDE_STEPS" :key="step.image" class="guide-step">
        <h4>
          <span class="guide-number">{{ index + 1 }}</span>
          {{ t(step.title) }}
        </h4>
        <p>{{ t(step.text) }}</p>
        <img :src="`/guide/${step.image}`" :alt="t({ en: `${index + 1}. Screen: ${step.title.en}`, ja: `${index + 1}. ${step.title.ja}の画面` })" loading="lazy" />
      </li>
    </ol>
  </section>
</template>
