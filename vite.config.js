import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 600,
    // the demo site at / and the notes at /blog/
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), blog: resolve(import.meta.dirname, 'blog/index.html') } },
  },
})
