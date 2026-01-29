// vite.config.js
import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    headers: {
      // 核心配置：开启跨域隔离，允许使用 SharedArrayBuffer (多线程加速的关键)
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Opener-Policy': 'same-origin',
    },
  },
})