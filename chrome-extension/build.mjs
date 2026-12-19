import { build } from 'esbuild'

// Content modules are bundled into one classic script per entry so the
// manifest can inject them into every frame without ES module support.
await build({
  entryPoints: { 'field-engine': 'src/content/field-engine.js', content: 'src/content/content.js' },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome116',
  minify: false,
  legalComments: 'none',
  logLevel: 'info',
})
