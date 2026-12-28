<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { hrefOfItem, isCurrentItem, JOBS_ITEM, MENUS, type Menu, type MenuItem } from '../modules/navigation.ts'

const { tab, createTab, goItem } = useNavigation()
// Jobs のリンクの横に、実行中のタスクの数を出す
const { runningCount } = useJobs()
const { t } = useLocale()

// 「⋯」のメニューの名前と、その中身。大きな項目が1つしか持たない画面も、名前だけで分かるので区切らずに並べる。
// 「AIを使う」の見出しより後ろに混ざらないよう、Jobs は先頭に置く
const ALL = 'all'
const ALL_ITEMS: MenuItem[] = [JOBS_ITEM, ...MENUS.flatMap((menu) => menu.items)]

// 開いているメニュー（大きな項目の名前）。一度に1つだけ開く
const opened = ref<string | null>(null)
const root = ref<HTMLElement | null>(null)

function isCurrent(item: MenuItem): boolean {
  return isCurrentItem(item, { tab: tab.value, createTab: createTab.value })
}

// いま開いている画面が中にあるメニューには、下線を引き、その画面の名前を添える（「Movie / Shorts」）
function currentItem(menu: Menu): MenuItem | undefined {
  return menu.items.find(isCurrent)
}

// マウスでは重ねた時点で開いているので、押しても閉じない（閉じるのは外れたとき）。
// タッチとキーボードでは、押すたびに開け閉めする
function toggle(menu: Menu, event: MouseEvent) {
  if (event instanceof PointerEvent && event.pointerType === 'mouse') {
    opened.value = menu.label
    return
  }
  opened.value = opened.value === menu.label ? null : menu.label
}

// マウスでは、重ねるだけで開き、外れたら閉じる（タッチでは押して開く）
function hover(menu: Menu, event: PointerEvent) {
  if (event.pointerType === 'mouse') opened.value = menu.label
}
function leave(event: PointerEvent) {
  if (event.pointerType === 'mouse') opened.value = null
}

function select(item: MenuItem) {
  goItem(item)
  opened.value = null
}

// 枠の外を押す・Esc を押すと閉じる
function closeOnOutside(event: PointerEvent) {
  if (opened.value && !root.value?.contains(event.target as Node)) opened.value = null
}
function closeOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') opened.value = null
}

onMounted(() => {
  document.addEventListener('pointerdown', closeOnOutside)
  document.addEventListener('keydown', closeOnEscape)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', closeOnOutside)
  document.removeEventListener('keydown', closeOnEscape)
})
</script>

<template>
  <nav ref="root" class="tabs header-tools" :aria-label="t({ en: 'Tools', ja: '道具' })">
    <div
      v-for="menu in MENUS"
      :key="menu.label"
      class="menu menu-wide"
      @pointerenter="hover(menu, $event)"
      @pointerleave="leave($event)"
    >
      <button
        type="button"
        :class="['tab', { selected: currentItem(menu) !== undefined, opened: opened === menu.label }]"
        :aria-expanded="opened === menu.label"
        :aria-controls="`menu-${menu.label}`"
        @click="toggle(menu, $event)"
      >
        <!-- 画面の名前は、並べる幅が無ければ CSS で隠す -->
        <span>{{ menu.label }}<span v-if="currentItem(menu)" class="menu-current"> / {{ t(currentItem(menu)?.label ?? '') }}</span></span>
        <svg class="caret" viewBox="0 0 10 6" width="10" height="6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      </button>
      <ul v-show="opened === menu.label" :id="`menu-${menu.label}`" class="menu-panel">
        <template v-for="item in menu.items" :key="hrefOfItem(item, 'youtube')">
          <li v-if="item.heading" class="menu-heading">{{ t(item.heading) }}</li>
          <li>
            <a
              :href="hrefOfItem(item, createTab)"
              :class="{ selected: isCurrent(item) }"
              :aria-current="isCurrent(item) ? 'page' : undefined"
              @click.prevent="select(item)"
            >
              {{ t(item.label) }}
              <small v-if="item.description">{{ t(item.description) }}</small>
            </a>
          </li>
        </template>
      </ul>
    </div>
    <!-- 狭い画面では、メニューと Jobs を「⋯」の1つにまとめる（どちらを出すかは CSS で決める） -->
    <div class="menu menu-all">
      <button
        type="button"
        :class="['tab', { opened: opened === ALL }]"
        :aria-expanded="opened === ALL"
        aria-controls="menu-all"
        :aria-label="t({ en: 'More pages', ja: 'ほかの画面' })"
        @click="opened = opened === ALL ? null : ALL"
      >
        <span aria-hidden="true">⋯</span>
        <span v-if="runningCount > 0" class="badge">{{ runningCount }}</span>
      </button>
      <ul v-show="opened === ALL" id="menu-all" class="menu-panel">
        <template v-for="item in ALL_ITEMS" :key="hrefOfItem(item, 'youtube')">
          <li v-if="item.heading" class="menu-heading">{{ t(item.heading) }}</li>
          <li>
            <a
              :href="hrefOfItem(item, createTab)"
              :class="{ selected: isCurrent(item) }"
              :aria-current="isCurrent(item) ? 'page' : undefined"
              @click.prevent="select(item)"
            >
              {{ t(item.label) }}
              <span v-if="item.tab === 'jobs' && runningCount > 0" class="badge">{{ runningCount }}</span>
              <small v-if="item.description">{{ t(item.description) }}</small>
            </a>
          </li>
        </template>
      </ul>
    </div>
    <!-- タスクの一覧 -->
    <a
      :href="hrefOfItem(JOBS_ITEM, createTab)"
      :class="['tab', 'tab-jobs', { selected: isCurrent(JOBS_ITEM) }]"
      :aria-current="isCurrent(JOBS_ITEM) ? 'page' : undefined"
      @click.prevent="select(JOBS_ITEM)"
    >
      {{ t(JOBS_ITEM.label) }}
      <span v-if="runningCount > 0" class="badge" :title="t({ en: `${runningCount} running`, ja: `実行中 ${runningCount}件` })">{{ runningCount }}</span>
    </a>
  </nav>
</template>
