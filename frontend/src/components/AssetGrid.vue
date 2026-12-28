<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useAssetLibrary } from '../composables/useAssetLibrary.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNavigation } from '../composables/useNavigation.ts'
import {
  ASSET_KIND_LABELS,
  MAX_ASSET_TITLE_LENGTH,
  assetKindsIn,
  assetName,
  filterAssets,
  formatSavedAt,
  searchKey,
} from '../modules/asset.ts'
import { writeDragItem } from '../modules/dragItem.ts'
import type { Asset, AssetKind } from '../types/api.ts'
import VideoThumbnail from './VideoThumbnail.vue'

// 保存してある素材（backend/data/assets/）の一覧。
// action が 'reference' なら、カードを押して台本と動画の参考に選ぶ・外す。
// 'pick' なら、カードを押すと pick を出す。カード全体が押せることは見た目で分かるので「選択」のタグは出さない。
// どちらも、見分けやすいよう、カードの下に名前と保存した日時を出す。
// manage を付けると、種類の文字と、ダウンロード・名前の変更・削除のボタンも出す（素材の画面だけ）。
// 付けない一覧は選ぶためのものなので、代わりに素材の画面へのリンクを上に出す。
// limit を付けると、新しいものからその件数だけを、件数・リンクなどを省いて軽く並べる（0件なら何も出さない）。
// kind を付けると、その種類（並べれば、そのどれか）の素材だけを出す。
// 並ぶ素材の種類が2つ以上あれば、種類の切り替えを上に出す。searchable を付けると、名前で絞る欄も出す（どちらも limit を付けた一覧を除く）。
// 絞り込みは見せるものを減らすだけで、参考に選んである素材は、見えなくなっても選んだまま。
// 音声は AI の参考にできないので、'reference' では押せないカードにして、再生の欄を出す。
// marks を付けると、'pick' でも、そこにある素材を選んでいる印（枠と「✓ 1」のようなタグ）で示す（並びの番号など）。
// draggable を付けると、カードをドラッグしてほかの場所（Movie のタイムラインなど）に落とせる
const props = defineProps<{
  action: 'reference' | 'pick'
  manage?: boolean
  kind?: AssetKind | AssetKind[]
  limit?: number
  searchable?: boolean
  marks?: Record<string, string>
  draggable?: boolean
}>()
const emit = defineEmits<{ pick: [asset: Asset] }>()

const { library, loading, error, reload, referenceNumber, select, unselect, rename, remove } = useAssetLibrary()
const { go } = useNavigation()
const { t } = useLocale()

// 一覧は新しい順なので、先頭から limit 件が直近のもの
const kinds = computed(() => (props.kind === undefined ? null : [props.kind].flat()))
const matched = computed(() =>
  kinds.value ? library.value.filter((asset) => kinds.value?.includes(asset.kind)) : library.value,
)
// 音声だけを並べているか（空のときの文面に使う）
const audioOnly = computed(() => kinds.value?.length === 1 && kinds.value[0] === 'audio')
const compact = computed(() => props.limit !== undefined)

// 種類の切り替え（null ならすべて）と、名前で絞る欄
const availableKinds = computed(() => assetKindsIn(matched.value))
const chosenKind = ref<AssetKind | null>(null)
const query = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
// 選んでいた種類の素材が無くなったら（削除したときなど）、すべてに戻す
const kindFilter = computed(() =>
  chosenKind.value && availableKinds.value.length > 1 && availableKinds.value.includes(chosenKind.value) ? chosenKind.value : null,
)
const filtered = computed(() => kindFilter.value !== null || searchKey(query.value) !== '')
const shown = computed(() =>
  props.limit === undefined
    ? filterAssets(matched.value, kindFilter.value, query.value, displayName)
    : matched.value.slice(0, props.limit),
)

function clearFilter() {
  chosenKind.value = null
  query.value = ''
  // 押したボタンは消えるので、続けて打てるよう名前の欄に移る
  searchInput.value?.focus()
}

// 一覧の件数。絞っているときは、全部で何点あるかも出す
function countLabel(): string {
  const total = matched.value.length
  const items = total === 1 ? 'item' : 'items'
  return filtered.value
    ? t({ en: `${shown.value.length} of ${total} ${items}`, ja: `${total}点中${shown.value.length}点` })
    : t({ en: `${total} ${items}`, ja: `${total}点` })
}

// 絞り込んで0点のときの文。何で絞っているかと、何を変えればよいかを伝える
function noMatchLabel(): string {
  const text = query.value.trim()
  if (kindFilter.value === null) {
    return t({
      en: `No assets have "${text}" in their name. Try a shorter or different word.`,
      ja: `名前に「${text}」が入った素材はありません。短い言葉か、別の言葉で試してください。`,
    })
  }
  const kind = t(ASSET_KIND_LABELS[kindFilter.value])
  return t({
    en: `No assets of type "${kind}" have "${text}" in their name. Switch the type to All, or try a different word.`,
    ja: `名前に「${text}」が入った${kind}はありません。種類を「すべて」にするか、別の言葉で試してください。`,
  })
}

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

// カードの下に出す名前。付けた名前（もとの動画のタイトル）が無ければファイル名
function displayName(asset: Asset): string {
  return asset.title || asset.filename || t({ en: 'Untitled', ja: 'タイトルなし' })
}

// 名前を変えている素材のID（同時に1つだけ）と、入力中の名前
const renamingId = ref<string | null>(null)
const newTitle = ref('')
const savingTitle = ref(false)
// 押した鉛筆のボタン。入力欄を閉じたら、キーボードの位置をここに戻す
let renameButton: HTMLElement | null = null

// 名前を変えている素材が絞り込みで見えなくなったら、変えるのをやめる（また見えたときに、入力欄がキーボードの位置を奪わないように）
watch(shown, (assets) => {
  if (renamingId.value === null || savingTitle.value || assets.some((asset) => asset.id === renamingId.value)) return
  renamingId.value = null
  renameButton = null
})

// 入力欄を出したら、すぐ打てるようにする
const vFocusSelect = {
  mounted: (input: HTMLInputElement) => {
    input.focus()
    input.select()
  },
}

// 鉛筆のボタン。もう一度押すとやめる
function toggleRename(asset: Asset, event: MouseEvent) {
  if (savingTitle.value) return
  if (renamingId.value === asset.id) {
    closeRename()
    return
  }
  renameButton = event.currentTarget as HTMLElement
  newTitle.value = asset.title
  renamingId.value = asset.id
}

function closeRename() {
  renamingId.value = null
  renameButton?.focus()
  renameButton = null
}

// 保存できなければ、直してやり直せるよう入力欄を開いたままにする
async function saveTitle(asset: Asset) {
  if (savingTitle.value) return
  const title = newTitle.value.trim()
  if (title !== asset.title) {
    savingTitle.value = true
    const ok = await rename(asset, title)
    savingTitle.value = false
    if (!ok) return
  }
  closeRename()
}

// Enter で保存し、Esc でやめる。フォームの送信やダイアログを閉じる動きは起こさない。
// 日本語の変換中の Enter・Esc は変換のためのものなので、何もしない（229 は、Safari で変換を確定した Enter）
function onRenameKey(event: KeyboardEvent, asset: Asset) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Enter') {
    event.preventDefault()
    void saveTitle(asset)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    if (!savingTitle.value) closeRename()
  }
}

// 素材の画面へ移る。ダイアログの中の一覧なら、開いたままだと移った先を押せないので閉じる
function openAssets(event: MouseEvent) {
  ;(event.currentTarget as HTMLElement).closest('dialog')?.close()
  go('assets')
}

function confirmRemove(asset: Asset) {
  const kind = kindLabel(asset)
  // 名前の無いものは、どれのことか分かるよう保存した日時を添える
  const name = asset.title || asset.filename ? displayName(asset) : `${displayName(asset)} ${formatSavedAt(asset.created_at)}`
  const ok = window.confirm(
    t({
      en: `Delete the ${kind.toLowerCase()} "${name}"?\nIt will disappear from the screen (you can restore it later; see Troubleshooting in Settings).`,
      ja: `${kind}「${name}」を削除しますか？\n画面から見えなくなります（あとで戻せます。戻し方は「設定」の「困ったとき」にあります）。`,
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
      <!-- フォームの中に置くこともあるので、Enter で送信しない -->
      <input
        v-if="searchable && matched.length > 0"
        ref="searchInput"
        v-model="query"
        class="asset-search"
        type="search"
        :placeholder="t({ en: 'Filter by name', ja: '名前で絞り込む' })"
        :aria-label="t({ en: 'Filter by name', ja: '名前で絞り込む' })"
        @keydown.enter.prevent
      />
      <span v-if="availableKinds.length > 1" class="asset-kinds" role="group" :aria-label="t({ en: 'Type', ja: '種類' })">
        <button type="button" :class="['plain', { selected: kindFilter === null }]" :aria-pressed="kindFilter === null" @click="chosenKind = null">
          {{ t({ en: 'All', ja: 'すべて' }) }}
        </button>
        <button
          v-for="option in availableKinds"
          :key="option"
          type="button"
          :class="['plain', { selected: kindFilter === option }]"
          :aria-pressed="kindFilter === option"
          @click="chosenKind = option"
        >
          {{ t(ASSET_KIND_LABELS[option]) }}
        </button>
      </span>
      <small aria-live="polite">{{ loading ? t({ en: 'Loading…', ja: '読み込み中…' }) : countLabel() }}</small>
      <span class="grid-links">
        <a v-if="!manage" href="#/assets" @click.prevent="openAssets">{{ t({ en: 'Manage assets', ja: '素材を整理する' }) }}</a>
        <button type="button" class="link" :disabled="loading" @click="reload">
          {{ t({ en: 'Reload', ja: '再読み込み' }) }}
        </button>
      </span>
    </div>

    <p v-if="error && !compact" class="error" role="alert">{{ error }}</p>
    <p v-if="!compact && matched.length > 0 && shown.length === 0" class="placeholder">
      {{ noMatchLabel() }}
      <button type="button" class="link" @click="clearFilter">{{ t({ en: 'Clear the filter', ja: '絞り込みをやめる' }) }}</button>
    </p>
    <p v-if="!compact && !loading && matched.length === 0 && !error" class="placeholder">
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
        <!-- カードそのものを押して選ぶ・外す。押して再生が始まらないよう、再生ボタンの無い止まった絵にする。名前の入力中は押せない -->
        <button
          v-else
          type="button"
          class="asset-select"
          :aria-pressed="action === 'reference' || marks ? isSelected(asset) : undefined"
          :aria-label="cardLabel(asset)"
          :disabled="renamingId === asset.id"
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
        <span class="library-caption">
          <template v-if="renamingId === asset.id">
            <input
              v-model="newTitle"
              v-focus-select
              class="library-rename"
              type="text"
              :maxlength="MAX_ASSET_TITLE_LENGTH"
              :placeholder="displayName({ ...asset, title: '' })"
              :readonly="savingTitle"
              :aria-label="t({ en: 'Name', ja: '名前' })"
              @keydown="onRenameKey($event, asset)"
            />
            <small>{{ t({ en: 'Enter to save, Esc to cancel', ja: 'Enter で保存、Esc でやめる' }) }}</small>
          </template>
          <template v-else>
            <span class="library-title" :title="asset.title || asset.filename">{{ displayName(asset) }}</span>
            <small>{{ formatSavedAt(asset.created_at) }}</small>
          </template>
        </span>
        <audio v-if="!compact && asset.kind === 'audio'" class="library-audio" :src="asset.url" controls preload="none" />
        <span v-if="manage" class="library-meta">{{ kindLabel(asset) }}</span>
        <span v-if="manage" class="library-actions">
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
            class="icon-button"
            :title="t({ en: 'Rename', ja: '名前を変える' })"
            :aria-label="t({ en: 'Rename', ja: '名前を変える' })"
            :aria-pressed="renamingId === asset.id"
            @click="toggleRename(asset, $event)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m4 20 1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1ZM14.5 6.5l3 3" />
            </svg>
          </button>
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
