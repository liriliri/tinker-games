import { defineConfig } from 'vite'

export default defineConfig({
  worker: { format: 'es' },
  base: './',
  server: { port: 5180 },
})
