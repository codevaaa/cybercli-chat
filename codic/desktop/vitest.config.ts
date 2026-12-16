import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
export default defineConfig({
  resolve: {
    // Mirror the aliases in electron.vite.config.ts so tests can import the cybercoder runtime.
    alias: {
      '@cybermind/codic-runtime': here('../../cybercoder/packages/codic-runtime/src/index.ts'),
      '@cybermind/core': here('../../cybercoder/packages/core/src/index.ts'),
      '@cybermind/shared': here('../../cybercoder/packages/codic-runtime/src/shared-bridge.ts'),
      '@cybermind/tools': here('../../cybercoder/packages/tools/src/index.ts'),
      '@cybermind/providers': here('../../cybercoder/packages/providers/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    testTimeout: 20_000,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/*.test.js'],
  },
})
