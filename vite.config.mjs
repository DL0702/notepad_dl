import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: './',
  plugins: [vue()],
  build: {
    target: 'chrome110',
    chunkSizeWarningLimit: 4000
  },
  server: {
    port: 5173,
    strictPort: true
  }
})
