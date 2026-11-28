<script setup lang="ts">
import { useConcatForm } from '../composables/useConcatForm.ts'
import { useLocale } from '../composables/useLocale.ts'
import { CONCAT_TRANSITION_GROUPS, MAX_CONCAT_VIDEOS } from '../modules/concat.ts'
import { formatDuration } from '../modules/video.ts'
import VideoThumbnail from './VideoThumbnail.vue'

const { items, title, transition, loading, error, candidates, problem, full, add, remove, move, submit } = useConcatForm()

const { t } = useLocale()

const ORIENTATION_LABELS = {
  vertical: { en: 'Vertical', ja: '縦型' },
  horizontal: { en: 'Horizontal', ja: '横型' },
} as const

// 説明の区切り（日本語は中黒）
const SEPARATOR = { en: ' · ', ja: '・' }
</script>

<template>
  <section class="concat-form">
    <h2>Merge</h2>
    <p class="hint">
      {{
        t({
          en: 'Pick finished videos and arrange them to merge them into one video in that order. The original videos are kept. No AI is used, so it\'s free.',
          ja: 'できあがった動画を選んで並べると、その順に1本の動画につなげます。もとの動画は残ります。AIは使わないので、料金はかかりません。',
        })
      }}
      {{
        t({
          en: 'The size follows the orientation of the first video (1080×1920 for vertical, 1920×1080 for horizontal). Videos with a different orientation keep their aspect ratio and the rest is filled with black.',
          ja: '大きさは1本目の向きに合わせ（縦型なら 1080×1920、横型なら 1920×1080）、向きの違う動画は縦横比を保って収め、余りを黒で埋めます。',
        })
      }}
    </p>

    <h3>{{ t({ en: `Order (${items.length})`, ja: `つなげる順番（${items.length}本）` }) }}</h3>
    <p v-if="items.length === 0" class="placeholder">
      {{ t({ en: 'Choose videos with "Add" in "Finished videos" below.', ja: '下の「できあがった動画」から「追加」で選んでください。' }) }}
    </p>
    <ol v-else class="concat-items">
      <li v-for="(item, index) in items" :key="item.key">
        <span class="concat-number">{{ index + 1 }}</span>
        <VideoThumbnail :class="['concat-thumb', item.video.orientation]" :src="item.video.url" />
        <span class="concat-text">
          <span class="concat-title">{{ item.title }}</span>
          <span class="concat-meta"
            >{{ t(ORIENTATION_LABELS[item.video.orientation]) }}{{ t(SEPARATOR) }}{{
              formatDuration(item.video.duration_seconds)
            }}</span
          >
        </span>
        <span class="concat-actions">
          <button type="button" class="link" :disabled="index === 0" :aria-label="t({ en: 'Move up', ja: '前へ' })" @click="move(index, -1)">↑</button>
          <button
            type="button"
            class="link"
            :disabled="index === items.length - 1"
            :aria-label="t({ en: 'Move down', ja: '後ろへ' })"
            @click="move(index, 1)"
          >
            ↓
          </button>
          <button type="button" class="link danger" @click="remove(index)">{{ t({ en: 'Remove', ja: '外す' }) }}</button>
        </span>
      </li>
    </ol>

    <form class="script-form" @submit.prevent="submit">
      <label>
        {{ t({ en: 'Transition', ja: 'つなぎ目の効果' }) }}
        <select v-model="transition">
          <optgroup v-for="group in CONCAT_TRANSITION_GROUPS" :key="group.label.en" :label="t(group.label)">
            <option v-for="option in group.options" :key="option.value" :value="option.value">
              {{ t(option.label) }}
            </option>
          </optgroup>
        </select>
      </label>
      <p v-if="transition !== 'none'" class="note">
        {{
          t({
            en: 'The same effect is used at every join. Clips overlap slightly during the switch, so the total gets 0.3–0.6 seconds shorter per join.',
            ja: 'すべてのつなぎ目に同じ効果を使います。前後の動画を少し重ねて切り替えるので、全体は0.3〜0.6秒ずつ短くなります。',
          })
        }}
      </p>
      <label>
        {{ t({ en: 'Task name (optional)', ja: 'タスクの名前（任意）' }) }}
        <input
          v-model="title"
          type="text"
          maxlength="200"
          :placeholder="t({ en: `Merged video (${items.length})`, ja: `つなげた動画（${items.length}本）` })"
        />
      </label>
      <p v-if="items.length > 0 && problem" class="note">{{ problem }}</p>
      <button type="submit" :disabled="loading || problem !== ''">{{
        loading ? t({ en: 'Requesting…', ja: '依頼中…' }) : t({ en: 'Merge', ja: 'つなげる' })
      }}</button>
    </form>
    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <h3>{{ t({ en: 'Finished videos', ja: 'できあがった動画' }) }}</h3>
    <p v-if="candidates.length === 0" class="placeholder">
      {{
        t({
          en: 'Nothing yet. Videos you create, or YouTube imports you make vertical, will appear here.',
          ja: 'まだありません。動画を作ったり、YouTube から取り込んだ動画を縦型にしたりすると、ここに並びます。',
        })
      }}
      {{
        t({
          en: '(Restarting the backend clears the task history.)',
          ja: '（バックエンドを再起動すると、それまでのタスクの記録は消えます）',
        })
      }}
    </p>
    <ul v-else class="concat-candidates">
      <li v-for="candidate in candidates" :key="candidate.jobId">
        <VideoThumbnail :class="['concat-thumb', candidate.video.orientation]" :src="candidate.video.url" />
        <span class="concat-text">
          <span class="concat-title">{{ candidate.title }}</span>
          <span class="concat-meta"
            >{{ t(candidate.label) }}{{ t(SEPARATOR) }}{{ t(ORIENTATION_LABELS[candidate.video.orientation]) }}{{ t(SEPARATOR) }}{{
              formatDuration(candidate.video.duration_seconds)
            }}</span
          >
        </span>
        <button type="button" class="link" :disabled="full" @click="add(candidate)">{{ t({ en: 'Add', ja: '追加' }) }}</button>
      </li>
    </ul>
    <p v-if="full" class="note">
      {{
        t({
          en: `You can merge up to ${MAX_CONCAT_VIDEOS} videos at a time.`,
          ja: `一度につなげられるのは${MAX_CONCAT_VIDEOS}本までです。`,
        })
      }}
    </p>
  </section>
</template>
