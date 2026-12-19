import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { notices } from './notices.mjs'

await mkdir('dist/web', { recursive: true })
const terms = await notices()
const shared = { bundle: true, minify: true, legalComments: 'inline', logLevel: 'info' }
await Promise.all([
  build({ ...shared, entryPoints: ['src/ui/main.tsx'], outfile: 'dist/web/app.js', jsx: 'automatic',
    loader: { '.woff2': 'dataurl' }, target: ['chrome110', 'firefox122', 'safari17'] }),
  build({ ...shared, entryPoints: ['src/host/server.ts', 'src/host/worker.ts', 'src/host/extension.ts'],
    platform: 'node', format: 'cjs', target: 'node22', external: ['vscode'], outdir: 'dist', outExtension: { '.js': '.cjs' } }),
  copyFile('src/ui/index.html', 'dist/web/index.html'),
  copyFile('src/ui/icon.svg', 'dist/web/icon.svg'),
  writeFile('dist/THIRD_PARTY_NOTICES.txt', terms),
])
const [html, js, css, logo] = await Promise.all(['index.html', 'app.js', 'app.css', 'icon.svg'].map(f => readFile('dist/web/' + f, 'utf8')))
await writeFile('dist/AgentAtlas.html', html
  .replace('</body>', () => '<template id="third-party-notices">' + terms.replaceAll('&','&amp;').replaceAll('<','&lt;') + '</template></body>')
  .replace('./icon.svg', 'data:image/svg+xml,' + encodeURIComponent(logo))
  .replace('<link rel="stylesheet" href="./app.css">', () => '<style>' + css + '</style>')
  .replace('<script src="./app.js"></script>', () => '<script>' + js.replace(/<\/script/gi, '<\\/script') + '</script>'))
