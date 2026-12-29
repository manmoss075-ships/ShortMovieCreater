<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import { CANNOT_CONNECT } from '../modules/apiError.ts'
import { currentLink, hashOf, HEADER_LINKS } from '../modules/navigation.ts'
import AppIcon from './AppIcon.vue'

// ヘッダーに並べる、おもな画面（制作・作品・素材・設定）へのリンク。
// disconnected は、アプリの本体につながらないか。接続の状況は設定のページに出すので、「設定」に印を付けて気づけるようにする
defineProps<{ disconnected: boolean }>()

const { tab, go } = useNavigation()
const { openCreate } = useProjectEditor()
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
      @click.prevent="item.tab === 'new' ? openCreate() : go(item.tab)"
    >
      <!-- 狭い画面では、「設定」の文字を歯車に替える（CSS で切り替える） -->
      <AppIcon v-if="item.tab === 'settings'" name="settings" class="gear" />
      <span class="tab-label">{{ t(item.label) }}</span>
      <span v-if="item.tab === 'settings' && disconnected" class="alert-dot" aria-hidden="true" />
    </a>
  </nav>
</template>
