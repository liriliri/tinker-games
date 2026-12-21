import { defineConfig } from 'vite'

export default defineConfig({
  base: '',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        // Keep stable rendering code cacheable across changes to race logic.
        manualChunks(id) {
          if (id.includes('/three/build/three.core')) return 'three-core'
          if (id.includes('/three/build/')) return 'three-renderer'
          if (id.includes('/three/examples/')) return 'three-addons'
          if (id.includes('/share/src/')) return 'shared'
          if (
            id.includes('/tinker-formula-gp/src/game/rendering/track/') ||
            /\/rendering\/textures\/(boardOptions|surfaceOptions|vegetationOptions)\.ts$/.test(
              id,
            )
          )
            return 'track'
        },
      },
    },
  },
})
