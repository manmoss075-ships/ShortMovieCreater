<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import type { Localized } from '../modules/i18n.ts'
import AppIcon, { type IconName } from './AppIcon.vue'

// AppMenu の中の1項目。左にアイコン、右に同じことをするキーを出す
withDefaults(
  defineProps<{
    label: Localized
    icon?: IconName
    // 名前の下に小さく出す説明（押せない理由など）
    note?: Localized
    // 右に出すキー。メニューを開いている間は、このキーでも選べる
    shortcut?: string
    // いくつかから1つを選ぶ項目で、選んでいるか
    checked?: boolean
    // 中の一覧を開く項目で、開いているか
    expanded?: boolean
    href?: string
    danger?: boolean
    disabled?: boolean
  }>(),
  { checked: undefined, expanded: undefined },
)

const { t } = useLocale()
</script>

<template>
  <component
    :is="href === undefined ? 'button' : 'a'"
    :type="href === undefined ? 'button' : undefined"
    :href="href"
    :role="checked === undefined ? 'menuitem' : 'menuitemradio'"
    :aria-checked="checked"
    :aria-expanded="expanded"
    :aria-keyshortcuts="shortcut"
    :class="['menu-item', { danger, checked }]"
    :disabled="href === undefined ? disabled : undefined"
    tabindex="-1"
  >
    <AppIcon v-if="icon" :name="icon" :size="16" />
    <span>
      {{ t(label) }}
      <small v-if="note">{{ t(note) }}</small>
    </span>
    <kbd v-if="shortcut">{{ shortcut }}</kbd>
    <AppIcon v-if="checked" name="check" :size="16" />
    <AppIcon v-if="expanded !== undefined" :name="expanded ? 'chevron-down' : 'chevron-right'" :size="16" />
  </component>
</template>
