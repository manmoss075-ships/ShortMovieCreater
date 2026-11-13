<script setup lang="ts">
import { useScriptForm } from '../composables/useScriptForm.ts'
import AssetPicker from './AssetPicker.vue'
import VideoForm from './VideoForm.vue'

const { theme, durationSeconds, instructions, provider, loading, error, script, totalSeconds, submit } =
  useScriptForm()
</script>

<template>
  <section>
    <h2>台本を作る</h2>

    <form class="script-form" @submit.prevent="submit">
      <label>
        テーマ
        <textarea
          v-model="theme"
          placeholder="例: 朝5分でできるストレッチ"
          rows="2"
          maxlength="500"
          required
        />
      </label>

      <div class="row">
        <label>
          長さ（秒）
          <input v-model.number="durationSeconds" type="number" min="5" max="180" required />
        </label>

        <label>
          AI
          <select v-model="provider">
            <option value="">既定</option>
            <option value="openai">OpenAI</option>
            <option value="gemini">Gemini</option>
          </select>
        </label>
      </div>

      <label>
        追加の指示（任意）
        <textarea
          v-model="instructions"
          placeholder="例: 20代の会社員向けに、くだけた口調で。最後にフォローを促す"
          rows="3"
          maxlength="1000"
        />
      </label>

      <AssetPicker />

      <button type="submit" :disabled="loading">
        {{ loading ? '作成中…' : '台本を作成' }}
      </button>
    </form>

    <p v-if="error" class="error" role="alert">{{ error }}</p>

    <article v-if="script" class="script">
      <h3>{{ script.title }}</h3>
      <p class="total">{{ script.scenes.length }}場面・合計{{ totalSeconds }}秒</p>
      <ol>
        <li v-for="(scene, index) in script.scenes" :key="index">
          <span class="seconds">{{ scene.seconds }}秒</span>
          <p class="narration">{{ scene.narration }}</p>
          <p class="visual">映像: {{ scene.visual }}</p>
        </li>
      </ol>
    </article>

    <!-- 台本が変わったら、前の台本で作った動画の表示を捨てる -->
    <VideoForm v-if="script" :key="JSON.stringify(script)" :script="script" />
  </section>
</template>
