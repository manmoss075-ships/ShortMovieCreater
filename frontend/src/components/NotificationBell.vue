<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useLocale } from '../composables/useLocale.ts'
import { useNotifications } from '../composables/useNotifications.ts'
import { formatNotifiedAt } from '../modules/notification.ts'
import type { AppNotification } from '../types/api.ts'

const { notifications, unreadCount, refresh, markAllRead, clearAll, canOpen, open } = useNotifications()
const { t } = useLocale()

const opened = ref(false)
const root = ref<HTMLElement | null>(null)
// 開いたときに未読だった通知。開くとすぐ既読にするので、どれが新しいかはこれで目立たせる
const fresh = ref(new Set<string>())

// 開いたら、出ている通知をすべて見たことにする
function toggle() {
  opened.value = !opened.value
  if (!opened.value) return
  fresh.value = new Set(notifications.value.filter((n) => !n.read).map((n) => n.id))
  void markAllRead()
}

function select(notification: AppNotification) {
  if (!canOpen(notification)) return
  open(notification)
  opened.value = false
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
    <button
      type="button"
      :class="['icon-button', { selected: opened }]"
      :aria-expanded="opened"
      aria-controls="notification-panel"
      :aria-label="
        unreadCount > 0
          ? t({ en: `Notifications (${unreadCount} unread)`, ja: `通知（未読 ${unreadCount}件）` })
          : t({ en: 'Notifications', ja: '通知' })
      "
      :title="t({ en: 'Notifications', ja: '通知' })"
      @click="toggle"
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16Z M10 20.5a2 2 0 0 0 4 0"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
      </svg>
      <span v-if="unreadCount > 0" class="unread-count" aria-hidden="true">{{
        unreadCount > 99 ? '99+' : unreadCount
      }}</span>
    </button>

    <section v-if="opened" id="notification-panel" class="notification-panel" :aria-label="t({ en: 'Notifications', ja: '通知' })">
      <header>
        <h2>{{ t({ en: 'Notifications', ja: '通知' }) }}</h2>
        <button v-if="notifications.length > 0" type="button" class="link" @click="clearAll">
          {{ t({ en: 'Clear all', ja: 'すべて消す' }) }}
        </button>
      </header>
      <p v-if="notifications.length === 0" class="placeholder">
        {{
          t({
            en: 'No notifications. They arrive here when a task finishes.',
            ja: '通知はありません。タスクが終わるとここに届きます。',
          })
        }}
      </p>
      <ul v-else>
        <li v-for="notification in notifications" :key="notification.id">
          <button
            type="button"
            :class="['notification', notification.status, { unread: fresh.has(notification.id) }]"
            :disabled="!canOpen(notification)"
            :title="
              canOpen(notification)
                ? t({ en: 'Open the task', ja: 'タスクを開く' })
                : t({ en: 'The task is no longer in the list', ja: 'タスクは一覧から消えています' })
            "
            @click="select(notification)"
          >
            <span class="notification-title">{{ notification.title }}</span>
            <span class="notification-message">{{ notification.message }}</span>
            <time :datetime="notification.created_at">{{ formatNotifiedAt(notification.created_at) }}</time>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
