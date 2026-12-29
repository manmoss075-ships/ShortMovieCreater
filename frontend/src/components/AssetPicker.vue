<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { uploadAsset } from '../composables/useMovieEditor.ts'
import { ACCEPT, MAX_ASSETS } from '../modules/asset.ts'
import type { Asset } from '../types/api.ts'
import AppIcon from './AppIcon.vue'
import AssetGrid from './AssetGrid.vue'
import VideoThumbnail from './VideoThumbnail.vue'

// AIに見せる参考素材（画像・動画）を選ぶ欄。並び順が「参考1」「参考2」…の番号になる。
// missing は、選んだあとに削除された素材のID
const assets = defineModel<Asset[]>({ required: true })
defineProps<{ missing: ReadonlySet<string> }>()

const { t } = useLocale()

const uploading = ref(false)
const problem = ref('')
const full = computed(() => assets.value.length >= MAX_ASSETS)
const marks = computed(() => Object.fromEntries(assets.value.map((asset, index) => [asset.id, t({ en: `Reference ${index + 1}`, ja: `参考${index + 1}` })])))

const TOO_MANY = { en: `You can add up to ${MAX_ASSETS} references.`, ja: `参考にできるのは${MAX_ASSETS}点までです。` }

// 後ろに足す。もう足せなければ、理由を出して false
function add(asset: Asset): boolean {
  if (full.value) {
    problem.value = t(TOO_MANY)
    return false
  }
  assets.value = [...assets.value, asset]
  return true
}

// 外す。後ろの素材の番号は1つずつ繰り上がる
function remove(id: string) {
  problem.value = ''
  assets.value = assets.value.filter((asset) => asset.id !== id)
}

function toggle(asset: Asset) {
  problem.value = ''
  if (marks.value[asset.id]) remove(asset.id)
  else add(asset)
}

// ファイルを選ぶ欄。ブラウザーの標準のボタンはブラウザーの言語で出るので隠し、表示言語に合わせたボタンから開く
const fileInput = ref<HTMLInputElement | null>(null)

// 選ばれたファイルを1つずつアップロードして足す。入らない分はアップロードしない
async function onFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
  problem.value = ''
  uploading.value = true
  for (const file of files) {
    if (full.value) {
      problem.value = t(TOO_MANY)
      break
    }
    const result = await uploadAsset(file)
    if ('problem' in result) {
      problem.value = result.problem
      break
    }
    if (!add(result.asset)) break
  }
  uploading.value = false
}
</script>

<template>
  <div class="references">
    <ul v-if="assets.length > 0" class="reference-list">
      <li v-for="(asset, index) in assets" :key="asset.id">
        <span v-if="missing.has(asset.id)" class="reference-gone">{{ t({ en: 'Deleted', ja: '削除されています' }) }}</span>
        <img v-else-if="asset.kind === 'image'" :src="asset.url" :alt="t({ en: `Reference ${index + 1} image`, ja: `参考${index + 1}の画像` })" />
        <VideoThumbnail v-else :src="asset.url" />
        <span>{{ marks[asset.id] }}</span>
        <button type="button" class="button-quiet" :aria-label="t({ en: `Remove reference ${index + 1}`, ja: `参考${index + 1}を外す` })" @click="remove(asset.id)">
          {{ t({ en: 'Remove', ja: '外す' }) }}
        </button>
      </li>
    </ul>
    <input ref="fileInput" type="file" multiple hidden :accept="ACCEPT" @change="onFiles" />
    <button type="button" class="button" :disabled="uploading || full" @click="fileInput?.click()">
      {{ uploading ? t({ en: 'Uploading…', ja: 'アップロード中…' }) : t({ en: 'Choose files', ja: 'ファイルを選ぶ' }) }}
    </button>
    <details>
      <summary><AppIcon name="chevron-right" :size="16" />{{ t({ en: 'Choose from assets', ja: '素材から選ぶ' }) }}</summary>
      <AssetGrid :kind="['image', 'video']" :marks="marks" searchable @pick="toggle" />
    </details>
    <p v-if="problem" class="error" role="alert">{{ problem }}</p>
  </div>
</template>
