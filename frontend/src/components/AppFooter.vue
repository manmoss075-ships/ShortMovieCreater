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
      <p class="footer-name">
        <span>Short<em>Movie</em>Creater</span>
      </p>

      <nav class="footer-nav" aria-label="フッター">
        <a v-for="item in TABS" :key="item.id" :href="hrefOf(item.id)" @click.prevent="go(item.id)">{{
          item.label
        }}</a>
        <a href="#/settings" @click.prevent="go('settings')">設定</a>
        <a href="#/settings/guide" @click.prevent="go('guide')">使い方</a>
      </nav>

      <button type="button" class="footer-top" @click="toTop">
        ページの先頭へ
      </button>
    </div>
  </footer>
</template>
