<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { CANNOT_CONNECT } from '../modules/apiError.ts'
import { currentLink, hashOf, HEADER_LINKS } from '../modules/navigation.ts'

// ヘッダーに並べる、おもな画面（作品・素材・設定）へのリンク。
// disconnected は、アプリの本体につながらないか。接続の状況は設定のページに出すので、「設定」に印を付けて気づけるようにする
defineProps<{ disconnected: boolean }>()

const { tab, go } = useNavigation()
const { t } = useLocale()
</script>

<template>
  <nav class="tabs header-links" :aria-label="t({ en: 'Main pages', ja: 'おもな画面' })">
    <a
      v-for="item in HEADER_LINKS"
      :key="item.tab"
      :href="hashOf({ tab: item.tab })"
      :class="['tab', `tab-${item.tab}`, { selected: currentLink(tab) === item.tab }]"
      :aria-current="currentLink(tab) === item.tab ? 'page' : undefined"
      :aria-label="item.tab === 'settings' && disconnected ? `${t(item.label)}: ${t(CANNOT_CONNECT)}` : t(item.label)"
      :title="item.tab === 'settings' && disconnected ? t(CANNOT_CONNECT) : undefined"
      @click.prevent="go(item.tab)"
    >
      <!-- 狭い画面では、「設定」の文字を歯車に替える（CSS で切り替える） -->
      <svg v-if="item.tab === 'settings'" class="gear" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          d="M10.3 3h3.4l.5 2.4 1.6.9 2.3-.8 1.7 2.9-1.8 1.6v1.9l1.8 1.6-1.7 2.9-2.3-.8-1.6.9-.5 2.4h-3.4l-.5-2.4-1.6-.9-2.3.8-1.7-2.9 1.8-1.6v-1.9L4.2 8.4l1.7-2.9 2.3.8 1.6-.9.5-2.4Z"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linejoin="round"
        />
        <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.6" />
      </svg>
      <span class="tab-label">{{ t(item.label) }}</span>
      <span v-if="item.tab === 'settings' && disconnected" class="alert-dot" aria-hidden="true" />
    </a>
  </nav>
</template>
