import { defineConfig } from 'vite'

export default defineConfig({
  worker: { format: 'es' },
  base: '',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
