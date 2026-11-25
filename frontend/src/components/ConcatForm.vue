<script setup lang="ts">
import { useConcatForm } from '../composables/useConcatForm.ts'
import { CONCAT_TRANSITION_GROUPS, MAX_CONCAT_VIDEOS } from '../modules/concat.ts'
import { formatDuration } from '../modules/video.ts'
import VideoThumbnail from './VideoThumbnail.vue'

const { items, title, transition, loading, error, candidates, problem, full, add, remove, move, submit } = useConcatForm()

const ORIENTATION_LABELS = { vertical: '縦型', horizontal: '横型' } as const
</script>

<template>
  <section class="concat-form">
    <h2>動画をつなげる</h2>
    <p class="hint">
      できあがった動画を選んで並べると、その順に1本の動画につなげます。もとの動画は残ります。AIは使わないので、料金はかかりません。
      大きさは1本目の向きに合わせ（縦型なら 1080×1920、横型なら 1920×1080）、向きの違う動画は縦横比を保って収め、余りを黒で埋めます。
    </p>

    <h3>つなげる順番（{{ items.length }}本）</h3>
    <p v-if="items.length === 0" class="placeholder">下の「できあがった動画」から「追加」で選んでください。</p>
    <ol v-else class="concat-items">
      <li v-for="(item, index) in items" :key="item.key">
        <span class="concat-number">{{ index + 1 }}</span>
        <VideoThumbnail :class="['concat-thumb', item.video.orientation]" :src="item.video.url" />
        <span class="concat-text">
          <span class="concat-title">{{ item.title }}</span>
          <span class="concat-meta">{{ ORIENTATION_LABELS[item.video.orientation] }}・{{ formatDuration(item.video.duration_seconds) }}</span>
        </span>
        <span class="concat-actions">
          <button type="button" class="link" :disabled="index === 0" aria-label="前へ" @click="move(index, -1)">↑</button>
          <button
            type="button"
            class="link"
            :disabled="index === items.length - 1"
            aria-label="後ろへ"
            @click="move(index, 1)"
          >
            ↓
          </button>
          <button type="button" class="link danger" @click="remove(index)">外す</button>
        </span>
      </li>
    </ol>

    <form class="script-form" @submit.prevent="submit">
      <label>
        つなぎ目の効果
        <select v-model="transition">
          <optgroup v-for="group in CONCAT_TRANSITION_GROUPS" :key="group.label" :label="group.label">
            <option v-for="option in group.options" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </optgroup>
        </select>
      </label>
      <p v-if="transition !== 'none'" class="note">
        すべてのつなぎ目に同じ効果を使います。前後の動画を少し重ねて切り替えるので、全体は0.3〜0.6秒ずつ短くなります。
      </p>
      <label>
        タスクの名前（任意）
        <input v-model="title" type="text" maxlength="200" :placeholder="`つなげた動画（${items.length}本）`" />
      </label>
      <p v-if="items.length > 0 && problem" class="note">{{ problem }}</p>
      <button type="submit" :disabled="loading || problem !== ''">{{ loading ? '依頼中…' : 'つなげる' }}</button>
    </form>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <h3>できあがった動画</h3>
    <p v-if="candidates.length === 0" class="placeholder">
      まだありません。動画を作ったり、YouTube から取り込んだ動画を縦型にしたりすると、ここに並びます。
      （バックエンドを再起動すると、それまでのタスクの記録は消えます）
    </p>
    <ul v-else class="concat-candidates">
      <li v-for="candidate in candidates" :key="candidate.jobId">
        <VideoThumbnail :class="['concat-thumb', candidate.video.orientation]" :src="candidate.video.url" />
        <span class="concat-text">
          <span class="concat-title">{{ candidate.title }}</span>
          <span class="concat-meta"
            >{{ candidate.label }}・{{ ORIENTATION_LABELS[candidate.video.orientation] }}・{{
              formatDuration(candidate.video.duration_seconds)
            }}</span
          >
        </span>
        <button type="button" class="link" :disabled="full" @click="add(candidate)">追加</button>
      </li>
    </ul>
    <p v-if="full" class="note">一度につなげられるのは{{ MAX_CONCAT_VIDEOS }}本までです。</p>
  </section>
</template>
