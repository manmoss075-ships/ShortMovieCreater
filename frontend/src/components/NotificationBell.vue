<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useJobs } from '../composables/useJobs.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useNotifications } from '../composables/useNotifications.ts'
import type { Localized } from '../modules/i18n.ts'
import { formatElapsed, jobText, notificationText, stopQuestion } from '../modules/job.ts'
import { formatNotifiedAt } from '../modules/notification.ts'
import type { Job } from '../types/api.ts'
import IconButton from './IconButton.vue'

// ヘッダーのベル。いま進んでいるもの（途中でやめられる）と、終わったものの知らせを出す。押すと、その作品や動画を開く
const { notifications, unreadCount, refresh, markAllRead, clearAll, jobOf, targetOf, stop } = useNotifications()
const { running, removeError, refresh: refreshJobs } = useJobs()
const { t } = useLocale()

const opened = ref(false)
const root = ref<HTMLElement | null>(null)
// 開いたときに未読だった通知。開くとすぐ既読にするので、どれが新しいかはこれで目立たせる
const fresh = ref(new Set<string>())

// 開いたら、出ている通知をすべて見たことにする。ほかのタブで頼んだものも出るよう、読み直す
function toggle() {
  opened.value = !opened.value
  if (!opened.value) return
  removeError.value = ''
  fresh.value = new Set(notifications.value.filter((n) => !n.read).map((n) => n.id))
  void markAllRead()
  void refreshJobs()
}

function open(jobId: string) {
  const go = targetOf(jobId)
  if (!go) return
  opened.value = false
  go()
}

function onStop(job: Job) {
  if (window.confirm(t(stopQuestion(job)))) void stop(job)
}

function bellLabel(): Localized {
  const parts: Localized[] = [{ en: 'Notifications', ja: '通知' }]
  if (running.value.length > 0) parts.push({ en: `${running.value.length} in progress`, ja: `進行中 ${running.value.length}件` })
  if (unreadCount.value > 0) parts.push({ en: `${unreadCount.value} unread`, ja: `未読 ${unreadCount.value}件` })
  return { en: parts.map((part) => part.en).join(', '), ja: parts.map((part) => part.ja).join('、') }
}

// 枠の外を押す・Esc を押すと閉じる
function closeOnOutside(event: PointerEvent) {
  if (opened.value && !root.value?.contains(event.target as Node)) opened.value = false
}
function closeOnEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') opened.value = false
}

onMounted(() => {
  void refresh()
  document.addEventListener('pointerdown', closeOnOutside)
  document.addEventListener('keydown', closeOnEscape)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', closeOnOutside)
  document.removeEventListener('keydown', closeOnEscape)
})
</script>

<template>
  <div ref="root" class="notification-bell">
    <IconButton
      icon="bell"
      :label="bellLabel()"
      :class="{ selected: opened }"
      :aria-expanded="opened"
      aria-controls="notification-panel"
      @click="toggle"
    >
      <span v-if="unreadCount > 0" class="unread-count" aria-hidden="true">{{
        unreadCount > 99 ? '99+' : unreadCount
      }}</span>
      <!-- 進んでいるものがある印 -->
      <span v-if="running.length > 0" class="running-ring" aria-hidden="true" />
    </IconButton>

    <section v-if="opened" id="notification-panel" class="notification-panel" :aria-label="t({ en: 'Notifications', ja: '通知' })">
      <header>
        <h2>{{ t({ en: 'Notifications', ja: '通知' }) }}</h2>
        <button v-if="notifications.length > 0" type="button" class="button-quiet" @click="clearAll">
          {{ t({ en: 'Clear all', ja: 'すべて消す' }) }}
        </button>
      </header>
      <p v-if="removeError" class="error" role="alert">{{ removeError }}</p>
      <!-- いま進んでいるもの -->
      <ul v-if="running.length > 0" class="running-jobs">
        <li v-for="job in running" :key="job.id">
          <button type="button" class="notification" :disabled="!targetOf(job.id)" @click="open(job.id)">
            <span class="notification-title">{{ t(jobText(job)) }}</span>
            <span class="notification-message">{{ job.title }}</span>
            <span class="notification-time">{{ t(formatElapsed(job.elapsed_seconds)) }}</span>
          </button>
          <button type="button" class="button-quiet" @click="onStop(job)">{{ t({ en: 'Stop', ja: 'やめる' }) }}</button>
          <div class="progress" role="progressbar" :aria-label="t(jobText(job))" />
        </li>
      </ul>
      <p v-if="notifications.length === 0 && running.length === 0" class="placeholder">
        {{ t({ en: 'Nothing yet. You are told here when an export, an import or something you asked the AI for is done.', ja: 'まだありません。書き出し・取り込み・AIに頼んだものが終わると、ここに出ます。' }) }}
      </p>
      <ul v-if="notifications.length > 0">
        <li v-for="notification in notifications" :key="notification.id">
          <button
            type="button"
            :class="['notification', notification.status, { unread: fresh.has(notification.id) }]"
            :disabled="!targetOf(notification.job_id)"
            @click="open(notification.job_id)"
          >
            <span class="notification-title">{{ t(notificationText(notification, jobOf(notification.job_id))) }}</span>
            <span class="notification-message">{{ notification.message }}</span>
            <time class="notification-time" :datetime="notification.created_at">{{ formatNotifiedAt(notification.created_at) }}</time>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
