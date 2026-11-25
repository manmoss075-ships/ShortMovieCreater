<script setup lang="ts">
import { useNavigation } from '../composables/useNavigation.ts'
import { hashOf, TABS, type Tab } from '../modules/navigation.ts'

const { createTab, go } = useNavigation()

function hrefOf(id: Tab): string {
  return hashOf({ tab: id, createTab: createTab.value })
}

function toTop() {
  window.scrollTo({ top: 0 })
}
</script>

<template>
  <!-- 画面の下に固定せず、ページのいちばん下までスクロールしたときに出る -->
  <footer class="app-footer">
    <div class="footer-inner">
      <div class="footer-brand">
        <p class="footer-name">
          <svg class="footer-bolt" viewBox="0 0 16 20" aria-hidden="true">
            <path d="M10 0 1 11h6l-2 9 10-12H9l3-8z" />
          </svg>
          <span>Short<em>Movie</em>Creater</span>
        </p>
        <p class="footer-tagline">Instagram 向けのショート動画を、手元のPCでつくる。</p>
      </div>

      <nav class="footer-nav" aria-label="フッター">
        <a v-for="item in TABS" :key="item.id" :href="hrefOf(item.id)" @click.prevent="go(item.id)">{{
          item.label
        }}</a>
        <a href="#/settings" @click.prevent="go('settings')">設定</a>
        <a href="#/settings/guide" @click.prevent="go('guide')">使い方</a>
      </nav>

      <button type="button" class="footer-top" @click="toTop">
        <svg viewBox="0 0 16 20" aria-hidden="true"><path d="M10 0 1 11h6l-2 9 10-12H9l3-8z" /></svg>
        ページの先頭へ
      </button>
    </div>
  </footer>
</template>
