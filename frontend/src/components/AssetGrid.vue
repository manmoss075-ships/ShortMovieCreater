<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useAssetLibrary } from '../composables/useAssetLibrary.ts'
import { useLocale } from '../composables/useLocale.ts'
import { ASSET_KIND_LABELS, assetName, formatSavedAt } from '../modules/asset.ts'
import { writeDragItem } from '../modules/dragItem.ts'
import type { Asset, AssetKind } from '../types/api.ts'
import VideoThumbnail from './VideoThumbnail.vue'

// 保存してある素材（backend/data/assets/）の一覧。
// action が 'reference' なら、カードを押して台本と動画の参考に選ぶ・外す。
// 'pick' なら、カードを押すと pick を出す。カード全体が押せることは見た目で分かるので「選択」のタグは出さず、
// 見分けやすいよう、カードの下にもとの動画のタイトルと保存した日時を出す。
// limit を付けると、新しいものからその件数だけを、件数・削除ボタンなどを省いて軽く並べる（0件なら何も出さない）。
// kind を付けると、その種類（並べれば、そのどれか）の素材だけを出す。
// 音声は AI の参考にできないので、'reference' では押せないカードにして、ファイル名と再生の欄を出す。
// marks を付けると、'pick' でも、そこにある素材を選んでいる印（枠と「✓ 1」のようなタグ）で示す（動画をつなげる並びの番号など）。
// draggable を付けると、カードをドラッグしてほかの場所（Movie のタイムラインなど）に落とせる
const props = defineProps<{
  action: 'reference' | 'pick'
  kind?: AssetKind | AssetKind[]
  limit?: number
  marks?: Record<string, string>
  draggable?: boolean
}>()
const emit = defineEmits<{ pick: [asset: Asset] }>()

const { library, loading, error, reload, referenceNumber, select, unselect, remove } = useAssetLibrary()
const { t } = useLocale()

// 一覧は新しい順なので、先頭から limit 件が直近のもの
const kinds = computed(() => (props.kind === undefined ? null : [props.kind].flat()))
const matched = computed(() =>
  kinds.value ? library.value.filter((asset) => kinds.value?.includes(asset.kind)) : library.value,
)
// 音声だけを並べているか（空のときの文面に使う）
const audioOnly = computed(() => kinds.value?.length === 1 && kinds.value[0] === 'audio')
const shown = computed(() => (props.limit === undefined ? matched.value : matched.value.slice(0, props.limit)))
const compact = computed(() => props.limit !== undefined)

// 開くたびに最新の一覧を取る（取り込み・アップロードしたばかりの素材も出す）
onMounted(reload)

function kindLabel(asset: Asset): string {
  return t(ASSET_KIND_LABELS[asset.kind])
}

// カードを押せるか。音声は参考に選べない
function selectable(asset: Asset): boolean {
  return props.action === 'pick' || asset.kind !== 'audio'
}

// 選んでいるか。'reference' は参考に選んでいるか、'pick' は marks に印があるか
function isSelected(asset: Asset): boolean {
  if (props.action === 'pick') return Boolean(props.marks?.[asset.id])
  return referenceNumber(asset) > 0
}

// カードの左上のタグ。参考に選んだものは、その番号（台本の「参考1」などと同じ）を出す
function chipLabel(asset: Asset): string {
  if (props.action === 'pick') return `✓ ${props.marks?.[asset.id] ?? ''}`
  return isSelected(asset)
    ? t({ en: `✓ Reference ${referenceNumber(asset)}`, ja: `✓ 参考${referenceNumber(asset)}` })
    : t({ en: 'Select', ja: '選択' })
}

function cardLabel(asset: Asset): string {
  const kind = kindLabel(asset)
  if (props.action === 'pick') {
    const name = t(assetName(asset))
    return t({ en: `Choose ${name}`, ja: `${name}を選ぶ` })
  }
  if (isSelected(asset)) return t({ en: `Deselect ${kind.toLowerCase()}`, ja: `${kind}を選択から外す` })
  return t({ en: `Select ${kind.toLowerCase()}`, ja: `${kind}を選択` })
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
    t({
      en: `Delete this ${kind.toLowerCase()}?\nIt will disappear from the screen (the file moves to backend/data/trash/assets/, so you can restore it later).`,
      ja: `この${kind}を削除しますか？\n画面から見えなくなります（ファイルは backend/data/trash/assets/ に移るので、あとで戻せます）。`,
    }),
  )
  if (ok) void remove(asset)
}
</script>

<template>
  <div v-if="!compact || shown.length > 0" :class="['asset-grid', { compact }]">
    <!-- 使う側の見出し（「すべて見る」など） -->
    <slot name="head" />
    <div v-if="!compact" class="grid-head">
      <small>{{
        loading
          ? t({ en: 'Loading…', ja: '読み込み中…' })
          : t({ en: `${shown.length} ${shown.length === 1 ? 'item' : 'items'}`, ja: `${shown.length}点` })
      }}</small>
      <button type="button" class="link" :disabled="loading" @click="reload">
        {{ t({ en: 'Reload', ja: '再読み込み' }) }}
      </button>
    </div>

    <p v-if="error && !compact" class="error" role="alert">{{ error }}</p>
    <p v-if="!compact && !loading && shown.length === 0 && !error" class="placeholder">
      {{
        kind === 'video'
          ? t({ en: 'No video assets yet.', ja: 'まだ動画の素材がありません。' })
          : audioOnly
            ? t({ en: 'No audio yet.', ja: 'まだ音声がありません。' })
            : t({ en: 'No assets yet.', ja: 'まだ素材がありません。' })
      }}
    </p>

    <ul class="library">
      <li
        v-for="asset in shown"
        :key="asset.id"
        :draggable="draggable ? 'true' : undefined"
        @dragstart="draggable && $event.dataTransfer && writeDragItem($event.dataTransfer, { type: 'asset', asset })"
      >
        <!-- 参考にできない音声は、押せないカードにする -->
        <span v-if="!selectable(asset)" class="asset-select audio-card">
          <span class="audio-icon" aria-hidden="true">♪</span>
        </span>
        <!-- カードそのものを押して選ぶ・外す。押して再生が始まらないよう、再生ボタンの無い止まった絵にする -->
        <button
          v-else
          type="button"
          class="asset-select"
          :aria-pressed="action === 'reference' || marks ? isSelected(asset) : undefined"
          :aria-label="cardLabel(asset)"
          @click="toggle(asset)"
        >
          <img v-if="asset.kind === 'image'" :src="asset.url" alt="" loading="lazy" />
          <span v-else-if="asset.kind === 'audio'" class="audio-card">
            <span class="audio-icon" aria-hidden="true">♪</span>
          </span>
          <VideoThumbnail v-else :src="asset.url" />
          <span v-if="action === 'reference' || isSelected(asset)" :class="['chip', { selected: isSelected(asset) }]">{{
            chipLabel(asset)
          }}</span>
        </button>
        <span v-if="action === 'pick' || asset.kind === 'audio'" class="library-caption">
          <span class="library-title" :title="asset.title || asset.filename">{{
            asset.title || asset.filename || t({ en: 'Untitled', ja: 'タイトルなし' })
          }}</span>
          <small>{{ formatSavedAt(asset.created_at) }}</small>
        </span>
        <audio v-if="!compact && asset.kind === 'audio'" class="library-audio" :src="asset.url" controls preload="none" />
        <span v-if="!compact" class="library-meta">{{ kindLabel(asset) }}</span>
        <span v-if="!compact" class="library-actions">
          <a
            :href="asset.url"
            download
            class="icon-button"
            :title="t({ en: 'Download', ja: 'ダウンロード' })"
            :aria-label="t({ en: 'Download', ja: 'ダウンロード' })"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14" />
            </svg>
          </a>
          <button
            type="button"
            class="icon-button danger"
            :title="t({ en: 'Delete', ja: '削除' })"
            :aria-label="t({ en: 'Delete', ja: '削除' })"
            @click="confirmRemove(asset)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3" />
            </svg>
          </button>
        </span>
      </li>
    </ul>
  </div>
</template>
