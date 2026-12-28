<script setup lang="ts">
import { ref } from 'vue'
import { useAssets } from '../composables/useAssets.ts'
import { useLocale } from '../composables/useLocale.ts'
import { ACCEPT, MAX_ASSETS } from '../modules/asset.ts'
import AssetGrid from './AssetGrid.vue'
import VideoThumbnail from './VideoThumbnail.vue'

const { assets, uploading, error, addFiles, removeAsset } = useAssets()
const { t } = useLocale()

// 参考を、保存してある素材から選ぶか、新しくアップロードするか
const mode = ref<'upload' | 'existing'>('upload')

// ファイルを選ぶ欄。ブラウザーの標準のボタンはブラウザーの言語で出るので隠し、表示言語に合わせたボタンから開く
// visually-hidden で隠すと、フォームの入力欄の幅（100%）が勝って画面の右にはみ出すので、hidden で隠す
const fileInput = ref<HTMLInputElement | null>(null)

function onChange(event: Event) {
  const input = event.target as HTMLInputElement
  void addFiles([...(input.files ?? [])])
  // 同じファイルをもう一度選べるように、選択を空に戻す
  input.value = ''
}
</script>

<template>
  <fieldset class="assets">
    <legend>{{ t({ en: 'Reference assets', ja: '参考素材' }) }}</legend>
    <p class="assets-description">
      {{ t({ en: 'Add images or videos for the AI to use as references (optional)', ja: '動画制作の参考にする画像・動画を追加できます（任意）' }) }}
    </p>

    <ul v-if="assets.length > 0" class="asset-list">
      <li v-for="(asset, index) in assets" :key="asset.id">
        <img v-if="asset.kind === 'image'" :src="asset.url" :alt="t({ en: `Reference ${index + 1} image`, ja: `参考${index + 1}の画像` })" />
        <VideoThumbnail v-else :src="asset.url" />
        <span class="asset-label">
          {{
            asset.kind === 'image'
              ? t({ en: `Reference ${index + 1} · Image`, ja: `参考${index + 1}・画像` })
              : t({ en: `Reference ${index + 1} · Video`, ja: `参考${index + 1}・動画` })
          }}
        </span>
        <button type="button" class="link" :aria-label="t({ en: `Remove reference ${index + 1}`, ja: `参考${index + 1}を外す` })"
          @click="removeAsset(asset.id)"
        >
          {{ t({ en: 'Remove', ja: '外す' }) }}
        </button>
      </li>
    </ul>

    <div class="asset-sources" role="radiogroup" :aria-label="t({ en: 'How to add reference assets', ja: '参考素材の追加のしかた' })">
      <label :class="{ selected: mode === 'upload' }">
        <input v-model="mode" type="radio" value="upload" />
        <span class="asset-source-title">{{ t({ en: 'Upload files', ja: 'ファイルをアップロード' }) }}</span>
        <span class="asset-source-note">{{ t({ en: 'Add new assets from this device', ja: '端末から新しい素材を追加' }) }}</span>
      </label>
      <label :class="{ selected: mode === 'existing' }">
        <input v-model="mode" type="radio" value="existing" />
        <span class="asset-source-title">{{ t({ en: 'Choose from library', ja: 'ライブラリから選択' }) }}</span>
        <span class="asset-source-note">{{ t({ en: 'Reuse saved assets', ja: '保存済みの素材を再利用' }) }}</span>
      </label>
    </div>

    <template v-if="mode === 'upload'">
      <input
        ref="fileInput"
        type="file"
        multiple
        hidden
        :accept="ACCEPT"
        :disabled="uploading || assets.length >= MAX_ASSETS"
        @change="onChange"
      />
      <button
        type="button"
        class="plain file-button"
        :disabled="uploading || assets.length >= MAX_ASSETS"
        @click="fileInput?.click()"
      >
        {{ t({ en: 'Choose files', ja: 'ファイルを選択' }) }}
      </button>
      <small v-if="uploading">{{ t({ en: 'Uploading…', ja: 'アップロード中…' }) }}</small>
    </template>
    <AssetGrid v-else action="reference" :kind="['image', 'video']" searchable />

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </fieldset>
</template>
