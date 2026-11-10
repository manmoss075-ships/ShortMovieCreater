import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// コンテナ内では compose が http://backend:8000 を渡す
const apiTarget = process.env.API_PROXY_TARGET ?? 'http://localhost:8000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // マウント越しではファイル変更通知が届かない環境があるため、コンテナ内ではポーリングで監視する
    watch: process.env.VITE_USE_POLLING === 'true' ? { usePolling: true, interval: 300 } : undefined,
    proxy: {
      '/api': apiTarget,
    },
  },
})
