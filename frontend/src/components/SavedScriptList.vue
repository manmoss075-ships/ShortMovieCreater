<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { useSavedScripts } from '../composables/useSavedScripts.ts'
import { totalSeconds } from '../modules/script.ts'
import type { SavedScript } from '../types/api.ts'

// 保存してある台本の一覧。選んだものを choose で渡す
defineProps<{ disabled: boolean }>()
const emit = defineEmits<{ choose: [item: SavedScript] }>()

const { scripts, loading, error, remove } = useSavedScripts()
const { t, intl } = useLocale()

function meta(item: SavedScript): string {
  const scenes = item.script.scenes.length
  const parts = [
    t({ en: scenes === 1 ? '1 scene' : `${scenes} scenes`, ja: `${scenes}場面` }),
    t({ en: `${Math.round(totalSeconds(item.script))} s`, ja: `${Math.round(totalSeconds(item.script))}秒` }),
    new Date(item.updated_at).toLocaleString(intl.value, { dateStyle: 'short', timeStyle: 'short' }),
  ]
  if (item.asset_ids.length > 0) {
    parts.splice(2, 0, t({ en: `${item.asset_ids.length} references`, ja: `参考${item.asset_ids.length}点` }))
  }
  return parts.join(t({ en: ' · ', ja: '・' }))
}

function titleOf(item: SavedScript): string {
  return item.script.title || t({ en: '(Untitled)', ja: '（タイトルなし）' })
}
</script>

<template>
  <div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="scripts.length === 0" class="placeholder">
      {{
        loading
          ? t({ en: 'Loading…', ja: '読み込み中…' })
          : t({ en: 'No saved scripts.', ja: '保存した台本はありません。' })
      }}
    </p>
    <ul v-else class="saved-script-list">
      <li v-for="item in scripts" :key="item.id">
        <span class="saved-script-text">
          <span class="saved-script-name">{{ titleOf(item) }}</span>
          <span class="saved-script-meta">{{ meta(item) }}</span>
        </span>
        <button type="button" class="button-quiet" :disabled="disabled" @click="emit('choose', item)">{{ t({ en: 'Use', ja: '使う' }) }}</button>
        <button type="button" class="button-quiet danger" @click="remove(item)">
          {{ t({ en: 'Delete', ja: '削除' }) }}
        </button>
      </li>
    </ul>
  </div>
</template>
