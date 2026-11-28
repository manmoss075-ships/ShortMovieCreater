<script setup lang="ts">
function toTop() {
  window.scrollTo({ top: 0 })
}
</script>

<template>
  <!-- 画面の下に固定せず、ページのいちばん下までスクロールしたときに出る。画面の行き先はヘッダーにあるので、ロゴと先頭へ戻るボタンだけを置く -->
  <footer class="app-footer">
    <div class="footer-inner">
      <p class="footer-name">
        <span>Short<em>Movie</em>Creater</span>
      </p>

      <button type="button" class="footer-top" @click="toTop">
        ページの先頭へ
      </button>
    </div>
  </footer>
</template>
