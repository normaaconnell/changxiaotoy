import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: { port: 8740, strictPort: true },
  preview: { port: 8740, strictPort: true },
  build: { outDir: 'dist' },
})
