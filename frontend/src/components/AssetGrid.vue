<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useAssetLibrary } from '../composables/useAssetLibrary.ts'
import { formatSavedAt } from '../modules/asset.ts'
import type { Asset, AssetKind } from '../types/api.ts'
import VideoThumbnail from './VideoThumbnail.vue'

// 保存してある素材（backend/data/assets/）の一覧。
// action が 'reference' なら、カードを押して台本と動画の参考に選ぶ・外す。
// 'pick' なら、カードを押すと pick を出す。カード全体が押せることは見た目で分かるので「選択」のタグは出さず、
// 見分けやすいよう、カードの下にもとの動画のタイトルと保存した日時を出す。
// limit を付けると、新しいものからその件数だけを、件数・削除ボタンなどを省いて軽く並べる（0件なら何も出さない）
const props = defineProps<{
  action: 'reference' | 'pick'
  kind?: AssetKind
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

// 参考に選んでいるか（'pick' では選んだままにしない）
function isSelected(asset: Asset): boolean {
  return props.action === 'reference' && referenceNumber(asset) > 0
}

// カードの左上のタグ。参考に選んだものは、その番号（台本の「参考1」などと同じ）を出す
function chipLabel(asset: Asset): string {
  return isSelected(asset) ? `✓ 参考${referenceNumber(asset)}` : '選択'
}

function cardLabel(asset: Asset): string {
  if (props.action === 'pick') return `${asset.title || kindLabel(asset)}を選ぶ`
  return `${kindLabel(asset)}を${isSelected(asset) ? '選択から外す' : '選択'}`
}

// カードを押した。'pick' なら知らせ、'reference' なら選んでいなければ選び、選んでいれば外す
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
          :aria-pressed="action === 'reference' ? isSelected(asset) : undefined"
          :aria-label="cardLabel(asset)"
          @click="toggle(asset)"
        >
          <img v-if="asset.kind === 'image'" :src="asset.url" alt="" loading="lazy" />
          <VideoThumbnail v-else :src="asset.url" />
          <span v-if="action === 'reference'" :class="['chip', { selected: isSelected(asset) }]">{{
            chipLabel(asset)
          }}</span>
        </button>
        <span v-if="action === 'pick'" class="library-caption">
          <span class="library-title" :title="asset.title">{{ asset.title || 'タイトルなし' }}</span>
          <small>{{ formatSavedAt(asset.created_at) }}</small>
        </span>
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
