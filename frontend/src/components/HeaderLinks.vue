<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import { currentLink, hashOf, HEADER_LINKS } from '../modules/navigation.ts'

// ヘッダーに並べる、おもな画面（制作・作品・素材）へのリンク
const { tab, go } = useNavigation()
const { openCreate } = useProjectEditor()
const { t } = useLocale()
</script>

<template>
  <nav class="tabs" :aria-label="t({ en: 'Main pages', ja: 'おもな画面' })">
    <a
      v-for="item in HEADER_LINKS"
      :key="item.tab"
      :href="hashOf({ tab: item.tab })"
      :class="['tab', `tab-${item.tab}`, { selected: currentLink(tab) === item.tab }]"
      :aria-current="currentLink(tab) === item.tab ? 'page' : undefined"
      @click.prevent="item.tab === 'new' ? openCreate() : go(item.tab)"
    >
      {{ t(item.label) }}
    </a>
  </nav>
</template>
