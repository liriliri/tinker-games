import { defineConfig } from 'vite'

export default defineConfig({
  base: '',
  // Licia falls back to Node's global in workers, where window is absent.
  define: { global: 'globalThis' },
  optimizeDeps: {
    entries: ['**/*.html', '!references/**'],
    rolldownOptions: { transform: { define: { global: 'globalThis' } } },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        strictExecutionOrder: true,
        codeSplitting: {
          includeDependenciesRecursively: false,
          // Keep stable rendering code cacheable across changes to race logic.
          groups: [
            { name: 'three-core', test: /\/three\/build\/three\.core/ },
            { name: 'three-renderer', test: /\/three\/build\// },
            { name: 'three-addons', test: /\/three\/examples\// },
            { name: 'track', test: /\/share\/src\/scenes\/track\// },
            { name: 'shared', test: /\/share\/src\// },
          ],
        },
      },
    },
  },
})
