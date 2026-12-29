<script setup lang="ts">
import { useDraftMoves } from '../composables/useDraftMoves.ts'
import { useLocale } from '../composables/useLocale.ts'
import { useProjectEditor } from '../composables/useProjectEditor.ts'
import { useProjects } from '../composables/useProjects.ts'
import { movedMessage } from '../modules/movedDraft.ts'

// 前の画面の書きかけを作品に移したことの知らせ。作品に入れられなかった中身も、閉じるまで出す
const { notices, closeNotice } = useDraftMoves()
const { projects } = useProjects()
const { openProject } = useProjectEditor()
const { t } = useLocale()

function exists(id: string): boolean {
  return projects.value.some((project) => project.id === id)
}
</script>

<template>
  <div v-for="notice in notices" :key="notice.id" class="moved-draft" role="status">
    <p>
      {{ t(movedMessage(notice)) }}
      <button v-if="notice.project && exists(notice.project.id)" type="button" class="button-quiet inline" @click="openProject(notice.project.id)">{{ t({ en: 'Open', ja: '開く' }) }}</button>
      <button type="button" class="button-quiet inline" @click="closeNotice(notice.id)">{{ t({ en: 'Close', ja: '閉じる' }) }}</button>
    </p>
    <p v-for="(note, index) in notice.notes" :key="index" class="note">{{ t(note) }}</p>
    <template v-if="notice.leftovers.length > 0">
      <p class="note">{{ t({ en: 'These could not go into a project. They disappear when you close this.', ja: '次のものは、作品には入れられません。閉じると消えます。' }) }}</p>
      <dl>
        <template v-for="item in notice.leftovers" :key="item.label.en">
          <dt>{{ t(item.label) }}</dt>
          <dd>{{ item.text }}</dd>
        </template>
      </dl>
    </template>
  </div>
</template>
