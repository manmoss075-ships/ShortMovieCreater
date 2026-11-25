<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useAssetLibrary } from '../composables/useAssetLibrary.ts'
import type { Asset, AssetKind } from '../types/api.ts'
import VideoThumbnail from './VideoThumbnail.vue'

// 保存してある素材（backend/data/assets/）の一覧。
// action が 'reference' なら、カードを押して台本と動画の参考に選ぶ・外す。
// 'pick' なら、カードを押すと pick を出す（もう一度押したときに外すのは、受け取った側が行う）。
// limit を付けると、新しいものからその件数だけを、件数・削除ボタンなどを省いて軽く並べる（0件なら何も出さない）
const props = defineProps<{
  action: 'reference' | 'pick'
  kind?: AssetKind
  pickedId?: string | null
  limit?: number
}>()
const emit = defineEmits<{ pick: [asset: Asset] }>()

const { library, loading, error, reload, referenceNumber, select, unselect, remove } = useAssetLibrary()

// 一覧は新しい順なので、先頭から limit 件が直近のもの
const matched = computed(() => (props.kind ? library.value.filter((asset) => asset.kind === props.kind) : library.value))
const shown = computed(() => (props.limit === undefined ? matched.value : matched.value.slice(0, props.limit)))
const compact = computed(() => props.limit !== undefined)

// 開くたびに最新の一覧を取る（取り込み・アップロードしたばかりの素材も出す）
onMounted(reload)

function kindLabel(asset: Asset): string {
  return asset.kind === 'image' ? '画像' : '動画'
}

// 選んでいるか。'pick' なら選んだ1つ、'reference' なら参考に選んだもの
function isSelected(asset: Asset): boolean {
  return props.action === 'pick' ? asset.id === props.pickedId : referenceNumber(asset) > 0
}

// カードの左上のタグ。参考に選んだものは、その番号（台本の「参考1」などと同じ）を出す
function chipLabel(asset: Asset): string {
  if (!isSelected(asset)) return '選択'
  return props.action === 'pick' ? '✓ 選択中' : `✓ 参考${referenceNumber(asset)}`
}

// カードを押した。選んでいなければ選び、選んでいれば外す（'pick' の外し方は、受け取った側が決める）
function toggle(asset: Asset) {
  if (props.action === 'pick') emit('pick', asset)
  else if (isSelected(asset)) unselect(asset.id)
  else select(asset)
}

function confirmRemove(asset: Asset) {
  const kind = kindLabel(asset)
  const ok = window.confirm(
    `この${kind}を削除しますか？\n画面から見えなくなります（ファイルは backend/data/trash/assets/ に移るので、あとで戻せます）。`,
  )
  if (ok) void remove(asset)
}
</script>

<template>
  <div v-if="!compact || shown.length > 0" :class="['asset-grid', { compact }]">
    <!-- 使う側の見出し（「すべて見る」など） -->
    <slot name="head" />
    <div v-if="!compact" class="grid-head">
      <small>{{ loading ? '読み込み中…' : `${shown.length}点` }}</small>
      <button type="button" class="link" :disabled="loading" @click="reload">再読み込み</button>
    </div>

    <p v-if="error && !compact" class="error" role="alert">{{ error }}</p>
    <p v-if="!compact && !loading && shown.length === 0 && !error" class="placeholder">
      {{ kind === 'video' ? 'まだ動画の素材がありません。' : 'まだ素材がありません。' }}
    </p>

    <ul class="library">
      <li v-for="asset in shown" :key="asset.id">
        <!-- カードそのものを押して選ぶ・外す。押して再生が始まらないよう、再生ボタンの無い止まった絵にする -->
        <button
          type="button"
          class="asset-select"
          :aria-pressed="isSelected(asset)"
          :aria-label="`${kindLabel(asset)}を${isSelected(asset) ? '選択から外す' : '選択'}`"
          @click="toggle(asset)"
        >
          <img v-if="asset.kind === 'image'" :src="asset.url" alt="" loading="lazy" />
          <VideoThumbnail v-else :src="asset.url" />
          <span :class="['chip', { selected: isSelected(asset) }]">{{ chipLabel(asset) }}</span>
        </button>
        <span v-if="!compact" class="library-meta">{{ kindLabel(asset) }}</span>
        <span v-if="!compact" class="library-actions">
          <a :href="asset.url" download class="icon-button" title="ダウンロード" aria-label="ダウンロード">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" />
            </svg>
          </a>
          <button type="button" class="icon-button danger" title="削除" aria-label="削除" @click="confirmRemove(asset)">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3" />
            </svg>
          </button>
        </span>
      </li>
    </ul>
  </div>
</template>
