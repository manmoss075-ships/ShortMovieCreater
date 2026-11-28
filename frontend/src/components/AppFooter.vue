<script setup lang="ts">
import { useNavigation } from '../composables/useNavigation.ts'
import { hrefOfItem, MENUS } from '../modules/navigation.ts'

const { createTab, go, goItem } = useNavigation()

// メニューの中の項目を、大きな項目の順にすべて並べる
const items = MENUS.flatMap((menu) => menu.items)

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
        <a v-for="item in items" :key="item.label" :href="hrefOfItem(item, createTab)" @click.prevent="goItem(item)">{{
          item.label
        }}</a>
        <a href="#/tasks" @click.prevent="go('tasks')">タスク</a>
        <a href="#/assets" @click.prevent="go('assets')">素材</a>
        <a href="#/settings" @click.prevent="go('settings')">設定</a>
        <a href="#/settings/guide" @click.prevent="go('guide')">使い方</a>
      </nav>

      <button type="button" class="footer-top" @click="toTop">
        ページの先頭へ
      </button>
    </div>
  </footer>
</template>
