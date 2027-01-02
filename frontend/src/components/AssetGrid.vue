<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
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
import type { Localized } from '../modules/i18n.ts'
import type { Asset, AssetKind } from '../types/api.ts'
import AppIcon from './AppIcon.vue'
import AppMenu from './AppMenu.vue'
import IconButton from './IconButton.vue'
import MenuItem from './MenuItem.vue'
import SearchField from './SearchField.vue'
import VideoThumbnail from './VideoThumbnail.vue'

// 保存してある素材の一覧。見分けやすいよう、カードの下に名前と保存した日時を出す。
// ふつうは選ぶための一覧で、カードを押すと pick を出し、素材の画面へのリンクを上に出す。
// manage を付けると、整理するための一覧（素材の画面）になる。カードは押せず、代わりに、種類の文字と、
// 「…」のメニュー（この素材で作品を作る（pick を出す。busy の間は押せない）・ダウンロード・名前の変更・削除）を出す。
// kind を付けると、その種類（並べれば、そのどれか）の素材だけを出す。
// 並ぶ素材の種類が2つ以上あれば、種類の切り替えを上に出す。searchable を付けると、名前で絞る欄も出す。
// marks を付けると、そこにある素材を選んでいる印（枠と「✓ 参考1」のようなタグ）で示す。絞り込んで見えなくなっても、選んだまま。
// draggable を付けると、カードをドラッグしてほかの場所（タイムラインなど）に落とせる
const props = defineProps<{
  manage?: boolean
  busy?: boolean
  kind?: AssetKind | AssetKind[]
  searchable?: boolean
  marks?: Record<string, string>
  draggable?: boolean
}>()
const emit = defineEmits<{ pick: [asset: Asset] }>()

const { library, loading, error, reload, rename, remove } = useAssetLibrary()
const { go } = useNavigation()
const { t } = useLocale()

const kinds = computed(() => (props.kind === undefined ? null : [props.kind].flat()))
const matched = computed(() =>
  kinds.value ? library.value.filter((asset) => kinds.value?.includes(asset.kind)) : library.value,
)
// 音声だけを並べているか（空のときの文面に使う）
const audioOnly = computed(() => kinds.value?.length === 1 && kinds.value[0] === 'audio')

// 種類の切り替え（null ならすべて）と、名前で絞る欄
const availableKinds = computed(() => assetKindsIn(matched.value))
const chosenKind = ref<AssetKind | null>(null)
const query = ref('')
const searchField = ref<InstanceType<typeof SearchField> | null>(null)
// 選んでいた種類の素材が無くなったら（削除したときなど）、すべてに戻す
const kindFilter = computed(() =>
  chosenKind.value && availableKinds.value.length > 1 && availableKinds.value.includes(chosenKind.value) ? chosenKind.value : null,
)
const filtered = computed(() => kindFilter.value !== null || searchKey(query.value) !== '')
const shown = computed(() => filterAssets(matched.value, kindFilter.value, query.value, displayName))

function clearFilter() {
  chosenKind.value = null
  query.value = ''
  // 押したボタンは消えるので、続けて打てるよう名前の欄に移る
  searchField.value?.focus()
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

function cardLabel(asset: Asset): string {
  const name = t(assetName(asset))
  return t({ en: `Choose ${name}`, ja: `${name}を選ぶ` })
}

// カードの下に出す名前。付けた名前（もとの動画のタイトル）が無ければファイル名
function displayName(asset: Asset): string {
  return asset.title || asset.filename || t({ en: 'Untitled', ja: 'タイトルなし' })
}

// 「…」のメニューを開いている素材のID（同時に1つだけ）と、そのボタン
const menuId = ref<string | null>(null)
const menuButton = ref<HTMLElement | null>(null)

function menuLabel(asset: Asset): Localized {
  const name = displayName(asset)
  return { en: `Actions for ${name}`, ja: `${name}への操作` }
}

function toggleMenu(asset: Asset, event: MouseEvent) {
  menuButton.value = event.currentTarget as HTMLElement
  menuId.value = menuId.value === asset.id ? null : asset.id
}

function startProject(asset: Asset) {
  menuId.value = null
  emit('pick', asset)
}

function removeAsset(asset: Asset) {
  menuId.value = null
  void remove(asset)
}

// 名前を変えている素材のID（同時に1つだけ）と、入力中の名前
const renamingId = ref<string | null>(null)
const newTitle = ref('')
const savingTitle = ref(false)
// メニューを開いたボタン。入力欄を閉じたら、キーボードの位置をここに戻す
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

function startRename(asset: Asset) {
  menuId.value = null
  if (savingTitle.value) return
  renameButton = menuButton.value
  newTitle.value = asset.title
  renamingId.value = asset.id
}

async function closeRename() {
  renamingId.value = null
  const button = renameButton
  renameButton = null
  // 名前を変えている間は隠しているので、また出てから移る
  await nextTick()
  button?.focus()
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
  await closeRename()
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
    if (!savingTitle.value) void closeRename()
  }
}

// 素材の画面へ移る。ダイアログの中の一覧なら、開いたままだと移った先を押せないので閉じる
function openAssets(event: MouseEvent) {
  ;(event.currentTarget as HTMLElement).closest('dialog')?.close()
  go('assets')
}
</script>

<template>
  <div class="asset-grid">
    <div class="grid-head">
      <SearchField v-if="searchable && matched.length > 0" ref="searchField" v-model="query" :label="{ en: 'Search assets by name', ja: '素材を名前で探す' }" />
      <span v-if="availableKinds.length > 1" class="asset-kinds segments" role="group" :aria-label="t({ en: 'Type', ja: '種類' })">
        <button type="button" :aria-pressed="kindFilter === null" @click="chosenKind = null">
          {{ t({ en: 'All', ja: 'すべて' }) }}
        </button>
        <button
          v-for="option in availableKinds"
          :key="option"
          type="button"
          :aria-pressed="kindFilter === option"
          @click="chosenKind = option"
        >
          {{ t(ASSET_KIND_LABELS[option]) }}
        </button>
      </span>
      <small aria-live="polite">{{ loading ? t({ en: 'Loading…', ja: '読み込み中…' }) : countLabel() }}</small>
      <span class="grid-links">
        <a v-if="!manage" class="button-quiet" href="#/assets" @click.prevent="openAssets">{{ t({ en: 'Manage assets', ja: '素材を整理する' }) }}</a>
        <button type="button" class="button-quiet" :disabled="loading" @click="reload">
          {{ t({ en: 'Reload', ja: '再読み込み' }) }}
        </button>
      </span>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="matched.length > 0 && shown.length === 0" class="placeholder">
      {{ noMatchLabel() }}
      <button type="button" class="button-quiet inline" @click="clearFilter">{{ t({ en: 'Clear the filter', ja: '絞り込みをやめる' }) }}</button>
    </p>
    <p v-if="!loading && matched.length === 0 && !error" class="placeholder">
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
        <!-- 選ぶための一覧では、カードそのものを押す。押して再生が始まらないよう、再生ボタンの無い止まった絵にする -->
        <component
          :is="manage ? 'span' : 'button'"
          class="asset-select"
          :type="manage ? undefined : 'button'"
          :aria-pressed="marks ? Boolean(marks[asset.id]) : undefined"
          :aria-label="manage ? undefined : cardLabel(asset)"
          @click="!manage && emit('pick', asset)"
        >
          <img v-if="asset.kind === 'image'" :src="asset.url" alt="" loading="lazy" />
          <span v-else-if="asset.kind === 'audio'" class="audio-card">
            <AppIcon name="music" />
          </span>
          <VideoThumbnail v-else :src="asset.url" />
          <span v-if="marks?.[asset.id]" class="chip selected"><AppIcon name="check" :size="16" />{{ marks[asset.id] }}</span>
        </component>
        <span class="library-foot">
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
              <!-- Enter を押しにくいスマートフォンのために、ボタンでも保存・やめるができるようにする -->
              <span class="library-rename-actions">
                <button type="button" class="button" :disabled="savingTitle" @click="saveTitle(asset)">{{ t({ en: 'Save', ja: '保存' }) }}</button>
                <button type="button" class="button" :disabled="savingTitle" @click="closeRename">{{ t({ en: 'Cancel', ja: 'やめる' }) }}</button>
              </span>
            </template>
            <template v-else>
              <span class="library-title" :title="asset.title || asset.filename">{{ displayName(asset) }}</span>
              <small>{{ formatSavedAt(asset.created_at) }}</small>
            </template>
          </span>
          <IconButton
            v-if="manage"
            v-show="renamingId !== asset.id"
            icon="ellipsis"
            :label="menuLabel(asset)"
            aria-haspopup="menu"
            :aria-expanded="menuId === asset.id"
            @click="toggleMenu(asset, $event)"
          />
        </span>
        <audio v-if="asset.kind === 'audio'" class="library-audio" :src="asset.url" controls preload="none" />
        <span v-if="manage" class="library-meta">{{ t(ASSET_KIND_LABELS[asset.kind]) }}</span>
        <AppMenu v-if="menuId === asset.id" :label="menuLabel(asset)" :anchor="menuButton" align="end" @close="menuId = null">
          <MenuItem icon="film" :label="{ en: 'New project with this', ja: 'この素材で作品を作る' }" :disabled="busy" @click="startProject(asset)" />
          <MenuItem icon="download" :label="{ en: 'Download', ja: 'ダウンロード' }" :href="asset.url" download @click="menuId = null" />
          <MenuItem icon="text-cursor-input" :label="{ en: 'Rename', ja: '名前を変える' }" @click="startRename(asset)" />
          <hr />
          <MenuItem icon="trash-2" danger :label="{ en: 'Delete', ja: '削除' }" @click="removeAsset(asset)" />
        </AppMenu>
      </li>
    </ul>
  </div>
</template>
