<script setup lang="ts">
import { ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useTooltip } from '../composables/useTooltip.ts'
import type { Localized } from '../modules/i18n.ts'
import AppIcon, { type IconName } from './AppIcon.vue'

// 記号だけのボタン。名前（label）を必ず付け、0.3秒触れるかキーボードでフォーカスすると、名前とキーを出す。
// href を渡すと、同じ見た目のリンクにする
withDefaults(
  defineProps<{
    icon: IconName
    label: Localized
    // 名前だけでは伝わらないときの説明。名前の下に小さく出す
    detail?: Localized
    // 同じことをするキー（例: 'S'）
    shortcut?: string
    href?: string
    size?: 16 | 20
    // 見た目を自分のクラスで付ける（丸い再生のボタンや、Beat Editor のボタン）
    bare?: boolean
  }>(),
  { size: 20 },
)

const { t } = useLocale()

const element = ref<HTMLElement | null>(null)
const tip = ref<HTMLElement | null>(null)
const { shown, listeners } = useTooltip(element, tip)

// メニューを開くボタンにするとき、置き場所の基準に使う
defineExpose({ element })
</script>

<template>
  <component
    :is="href === undefined ? 'button' : 'a'"
    ref="element"
    :type="href === undefined ? 'button' : undefined"
    :href="href"
    :class="{ 'button-icon': !bare }"
    :aria-label="t(label)"
    :aria-description="detail && t(detail)"
    v-on="listeners"
  >
    <AppIcon :name="icon" :size="size" />
    <!-- ボタンに重ねる印（件数など） -->
    <slot />
    <span v-if="shown" ref="tip" class="tooltip" popover="manual" aria-hidden="true">
      {{ t(label) }}<kbd v-if="shortcut">{{ shortcut }}</kbd>
      <small v-if="detail">{{ t(detail) }}</small>
    </span>
  </component>
</template>
