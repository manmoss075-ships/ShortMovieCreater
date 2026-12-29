<script setup lang="ts">
import { computed, ref } from 'vue'
import { useApiHealth } from '../composables/useApiHealth.ts'
import { useHeaderHeight } from '../composables/useHeaderHeight.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import { CANNOT_CONNECT } from '../modules/apiError.ts'
import { currentLink, hashOf } from '../modules/navigation.ts'
import HeaderLinks from './HeaderLinks.vue'
import IconButton from './IconButton.vue'
import NotificationBell from './NotificationBell.vue'

// 画面の上に残す1段のヘッダー。左にロゴとおもな画面、右に使い方・設定・通知。
// 作品を直している間は、真ん中（#header-center）に名前と保存の状態、右（#header-tools）に向きと「書き出す」が入る（EditorHead.vue）。
// ダイヤの残りやログインを足すときは、.header-icons の前に置く
const { api } = useApiHealth()
const { tab, go } = useNavigation()
const { phase, openCreate } = useProjectEditor()
const { t } = useLocale()

// スクロールしても上に残すので、その高さを測ってほかの要素の位置合わせに使う
const header = ref<HTMLElement | null>(null)
useHeaderHeight(header)

const editing = computed(() => tab.value === 'project' && phase.value === 'ready')
// 接続の状況は設定のページに出すので、つながらないときは「設定」に印を付けて気づけるようにする
const disconnected = computed(() => api.value === 'error')
</script>

<template>
  <header ref="header" :class="['app-header', { editing }]">
    <div class="header-start">
      <!-- 狭い画面で作品を直している間は、ロゴとリンクの代わりに、一覧へ戻るボタンだけを出す -->
      <IconButton class="header-back" icon="chevron-left" :label="{ en: 'Projects', ja: '作品' }" href="#/projects" @click.prevent="go('projects')" />
      <h1>
        <!-- ロゴを押すと、「制作」と同じ画面を開く -->
        <a href="#/new" class="home-link" @click.prevent="openCreate"><img src="/logo.svg" width="28" height="28" :alt="t({ en: 'ShortMovieCreater: Create', ja: 'ShortMovieCreater 制作へ' })" /></a>
      </h1>
      <HeaderLinks />
    </div>
    <div id="header-center" class="header-center" />
    <div class="header-end">
      <div id="header-tools" class="header-tools" />
      <div class="header-icons">
        <IconButton icon="circle-question-mark" :label="{ en: 'Guide', ja: '使い方' }" :href="hashOf({ tab: 'guide' })" :class="{ selected: currentLink(tab) === 'guide' }" :aria-current="tab === 'guide' ? 'page' : undefined" @click.prevent="go('guide')" />
        <IconButton icon="settings" :label="{ en: 'Settings', ja: '設定' }" :detail="disconnected ? CANNOT_CONNECT : undefined" :href="hashOf({ tab: 'settings' })" :class="{ selected: currentLink(tab) === 'settings' }" :aria-current="tab === 'settings' ? 'page' : undefined" @click.prevent="go('settings')">
          <span v-if="disconnected" class="alert-dot" aria-hidden="true" />
        </IconButton>
        <!-- いま進んでいるものと、終わった知らせ -->
        <NotificationBell />
      </div>
    </div>
  </header>
</template>
