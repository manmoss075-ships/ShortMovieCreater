<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useAssetLibrary } from '../composables/useAssetLibrary.ts'
import type { Asset, AssetKind } from '../types/api.ts'

// 保存してある素材（backend/data/assets/）の一覧。
// action が 'reference' なら、台本と動画の参考に選ぶ・外す。'pick' なら「この動画を使う」で pick を出す
const props = defineProps<{ action: 'reference' | 'pick'; kind?: AssetKind; pickedId?: string | null }>()
const emit = defineEmits<{ pick: [asset: Asset] }>()

const { library, loading, error, reload, referenceNumber, select, unselect, remove } = useAssetLibrary()

const shown = computed(() => (props.kind ? library.value.filter((asset) => asset.kind === props.kind) : library.value))

// 開くたびに最新の一覧を取る（取り込み・アップロードしたばかりの素材も出す）
onMounted(reload)

function confirmRemove(asset: Asset) {
  const kind = asset.kind === 'image' ? '画像' : '動画'
  const ok = window.confirm(
    `この${kind}を削除しますか？\n画面から見えなくなります（ファイルは backend/data/trash/assets/ に移るので、あとで戻せます）。`,
  )
  if (ok) void remove(asset)
}
</script>

<template>
  <div class="asset-grid">
    <div class="grid-head">
      <small>{{ loading ? '読み込み中…' : `${shown.length}点` }}</small>
      <button type="button" class="link" :disabled="loading" @click="reload">再読み込み</button>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-if="!loading && shown.length === 0 && !error" class="placeholder">
      {{ kind === 'video' ? 'まだ動画の素材がありません。' : 'まだ素材がありません。' }}
    </p>

    <ul class="library">
      <li v-for="asset in shown" :key="asset.id" :class="{ picked: action === 'pick' && asset.id === pickedId }">
        <img v-if="asset.kind === 'image'" :src="asset.url" alt="" loading="lazy" />
        <video v-else :src="asset.url" muted playsinline preload="metadata" controls />
        <span class="library-meta">
          {{ asset.kind === 'image' ? '画像' : '動画' }}
          <strong v-if="action === 'reference' && referenceNumber(asset) > 0">・参考{{ referenceNumber(asset) }}</strong>
          <strong v-if="action === 'pick' && asset.id === pickedId">・選択中</strong>
        </span>
        <span class="library-actions">
          <template v-if="action === 'reference'">
            <button v-if="referenceNumber(asset) > 0" type="button" class="link" @click="unselect(asset.id)">
              参考から外す
            </button>
            <button v-else type="button" class="link" @click="select(asset)">参考に選ぶ</button>
          </template>
          <button v-else type="button" class="link" @click="emit('pick', asset)">この動画を使う</button>
          <a :href="asset.url" download>ダウンロード</a>
          <button type="button" class="link danger" @click="confirmRemove(asset)">削除</button>
        </span>
      </li>
    </ul>
  </div>
</template>
