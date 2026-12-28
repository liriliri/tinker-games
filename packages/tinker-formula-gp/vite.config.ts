import { defineConfig } from 'vite'

export default defineConfig({
  base: '',
  optimizeDeps: {
    entries: ['**/*.html', '!references/**'],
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
            { name: 'shared', test: /\/share\/src\// },
            {
              name: 'track',
              test: /\/tinker-formula-gp\/src\/game\/(rendering\/track|circuit)\/|\/rendering\/textures\/(boardOptions|surfaceOptions|vegetationOptions)\.ts$/,
            },
          ],
        },
      },
    },
  },
})
