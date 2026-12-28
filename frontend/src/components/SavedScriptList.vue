<script setup lang="ts">
import { onMounted } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useSavedScripts } from '../composables/useSavedScripts.ts'
import { totalSeconds } from '../modules/script.ts'
import type { SavedScript } from '../types/api.ts'

// 保存してある台本の一覧。台本の画面（開き直す・削除）と AI Video の画面（動画にする台本を選ぶ）で使う。
// selectedId は、いま開いている（選んでいる）台本。actionLabel は、各行のボタンの文言。
// deletable なら削除のボタンも出す
const props = defineProps<{ selectedId: string | null; actionLabel: string; deletable?: boolean }>()
const emit = defineEmits<{ choose: [item: SavedScript]; removed: [id: string] }>()

const { scripts, loading, error, reload, remove } = useSavedScripts()
const { t, intl } = useLocale()

// 画面を開くたびに取り直す（もう一方の画面で保存・削除したものも出す）
onMounted(() => void reload())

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

async function removeItem(item: SavedScript) {
  if (!window.confirm(t({ en: `Delete “${titleOf(item)}” from the list?`, ja: `「${titleOf(item)}」を一覧から削除しますか？` }))) return
  if (await remove(item.id)) emit('removed', item.id)
}
</script>

<template>
  <div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="scripts.length === 0" class="placeholder">
      {{
        loading
          ? t({ en: 'Loading…', ja: '読み込み中…' })
          : t({ en: 'No saved scripts yet. Scripts you save on the Scenario page appear here.', ja: 'まだありません。Scenario の画面で保存した台本が、ここに並びます。' })
      }}
    </p>
    <ul v-else class="saved-script-list">
      <li v-for="item in scripts" :key="item.id" :class="{ selected: item.id === props.selectedId }">
        <span class="saved-script-text">
          <span class="saved-script-name">{{ titleOf(item) }}</span>
          <span class="saved-script-meta">{{ meta(item) }}</span>
        </span>
        <button type="button" class="link" @click="emit('choose', item)">{{ actionLabel }}</button>
        <button v-if="deletable" type="button" class="link danger" @click="removeItem(item)">
          {{ t({ en: 'Delete', ja: '削除' }) }}
        </button>
      </li>
    </ul>
  </div>
</template>
