<script setup lang="ts">
import { GUIDE_SECTIONS } from '../modules/guide.ts'

// 目次から、その流れの見出しへ移る。URL の「#」はタブの切り替えに使っているので、リンクにはしない
function scrollToSection(id: string) {
  document.getElementById(`guide-${id}`)?.scrollIntoView({ behavior: 'smooth' })
}
</script>

<template>
  <!-- 設定のページの中のタブとして出す。見出しはタブの名前が兼ねる -->
  <section class="guide-page">
    <nav class="guide-toc" aria-label="使い方の目次">
      <button
        v-for="section in GUIDE_SECTIONS"
        :key="section.id"
        type="button"
        class="link"
        @click="scrollToSection(section.id)"
      >
        {{ section.title }}
      </button>
    </nav>

    <section v-for="section in GUIDE_SECTIONS" :id="`guide-${section.id}`" :key="section.id" class="guide-section">
      <h3>{{ section.title }}</h3>
      <p class="guide-lead">{{ section.lead }}</p>
      <ol class="guide-steps">
        <li v-for="(step, index) in section.steps" :key="step.image" class="guide-step">
          <h4>
            <span class="guide-number">{{ index + 1 }}</span>
            {{ step.title }}
          </h4>
          <p>{{ step.text }}</p>
          <img :src="`/guide/${step.image}`" :alt="`${index + 1}. ${step.title}の画面`" loading="lazy" />
        </li>
      </ol>
    </section>
  </section>
</template>
