<script setup lang="ts">
import { useLocale } from '../composables/useLocale.ts'
import { emptyCharacter, FIELD_HELP } from '../modules/script.ts'
import type { Script } from '../types/api.ts'

// 台本の、動画全体で共有する設定（テーマ・映像のスタイル・登場人物）の欄。Scenario の画面と、作品の中の台本で使う
const script = defineModel<Script>({ required: true })

const { t } = useLocale()
</script>

<template>
  <label>
    {{ t({ en: 'Theme', ja: 'テーマ' }) }}
    <textarea v-model="script.theme" rows="2" />
    <small>{{ t(FIELD_HELP.theme) }}</small>
  </label>
  <label>
    {{ t({ en: 'Visual style', ja: '映像のスタイル' }) }}
    <textarea v-model="script.visual_style" rows="2" />
    <small>{{ t(FIELD_HELP.visualStyle) }}</small>
  </label>
  <div class="script-characters">
    <span class="script-characters-title">{{ t({ en: 'Characters', ja: '登場人物' }) }}</span>
    <small>{{ t(FIELD_HELP.characters) }}</small>
    <div v-for="(character, index) in script.characters" :key="index" class="script-character">
      <input
        v-model="character.name"
        type="text"
        :placeholder="t({ en: 'Name', ja: '名前' })"
        :aria-label="t({ en: `Name of character ${index + 1}`, ja: `人物${index + 1}の名前` })"
      />
      <textarea
        v-model="character.appearance"
        rows="2"
        :placeholder="t({ en: 'Look: age, build, hair, clothes…', ja: '見た目: 年齢感・体格・髪型・服装など' })"
        :aria-label="t({ en: `Look of character ${index + 1}`, ja: `人物${index + 1}の見た目` })"
      />
      <button type="button" class="plain" @click="script.characters.splice(index, 1)">{{ t({ en: 'Remove', ja: '外す' }) }}</button>
    </div>
    <button type="button" class="plain" @click="script.characters.push(emptyCharacter())">{{ t({ en: 'Add a character', ja: '人物を追加' }) }}</button>
  </div>
</template>
