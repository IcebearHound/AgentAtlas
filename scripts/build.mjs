import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { bundledPackages, notices } from './notices.mjs'

await mkdir('dist/web', { recursive: true })
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const terms = await notices()
const weights = await readFile('assets/topics.bin')
const shared = { bundle: true, minify: true, legalComments: 'inline', logLevel: 'info' }
const web = {
  ...shared, entryPoints: ['src/ui/main.tsx'], jsx: 'automatic',
  loader: { '.woff2': 'dataurl' }, target: ['chrome110', 'firefox122', 'safari17'],
}
const panel = { ATLAS_PANEL: 'true', ATLAS_VERSION: JSON.stringify(version) }
const [view] = await Promise.all([
  build({ ...web, define: panel, outfile: 'dist/panel/app.js', write: false, metafile: true }),
  build({ ...web, entryPoints: ['src/ui/web.ts'], define: { ...panel, ATLAS_PANEL: 'false' }, outfile: 'dist/web/app.js' }),
  build({ ...shared, entryPoints: ['src/host/worker.ts', 'src/host/extension.ts', 'src/host/desktop.ts', 'src/host/preload.ts'],
    platform: 'node', format: 'cjs', target: 'node22', external: ['vscode','electron'], define: panel, outdir: 'dist', outExtension: { '.js': '.cjs' } }),
  copyFile('assets/icon.png', 'dist/icon.png'),
  copyFile('src/ui/index.html', 'dist/web/index.html'),
  copyFile('src/ui/icon.svg', 'dist/web/icon.svg'),
  writeFile('dist/web/topics.bin', weights),
  writeFile('dist/THIRD_PARTY_NOTICES.txt', terms),
])
const [html, js, css, logo] = await Promise.all(['index.html', 'app.js', 'app.css', 'icon.svg'].map(f => readFile('dist/web/' + f, 'utf8')))
const page = (script, style, licenses, topics = weights.toString('base64')) => html
  // Single-file editions carry the same weights as inert data, not JS source.
  .replace('<body>', () => '<body><script id="topics" type="application/octet-stream">' + topics + '</script>')
  .replace('</body>', () => '<template id="third-party-notices">' + licenses.replaceAll('&','&amp;').replaceAll('<','&lt;') + '</template></body>')
  .replace('./icon.svg', 'data:image/svg+xml,' + encodeURIComponent(logo))
  .replace('<link rel="stylesheet" href="./app.css">', () => '<style>' + style + '</style>')
  .replace('<script src="./app.js"></script>', () => '<script>' + script.replace(/<\/script/gi, '<\\/script') + '</script>')
await writeFile('dist/AgentAtlas.html', page(js, css, terms))

// The portable HTTP runtime and its worker travel together as one atomic update.
await build({
  ...shared, entryPoints: ['src/host/server.ts'], outfile: 'dist/server.cjs',
  platform: 'node', format: 'cjs', target: 'node22',
  banner: { js: '// AgentAtlas Portable v' + version },
  define: { ATLAS_VERSION: JSON.stringify(version), WEB_FILES: JSON.stringify([html, js, css, logo, weights.toString('base64')]) },
})

// Codex launches this single file directly over stdio; no localhost or external assets.
const part = suffix => view.outputFiles.find(f => f.path.endsWith(suffix)).text
const ui = page(part('.js'), part('.css'), await notices(bundledPackages(view)), '__ATLAS_TOPIC_DATA__')
  .replace('<title>AgentAtlas · Codex 探索工作台</title>', '<title>AgentAtlas</title>')
const icon = 'data:image/png;base64,' + (await readFile('assets/icon.png')).toString('base64')
const server = await build({
  ...shared, entryPoints: ['src/host/codex.ts'], outfile: 'dist/agentatlas-mcp.cjs',
  platform: 'node', format: 'cjs', target: 'node22', write: false, metafile: true,
  banner: { js: '// AgentAtlas Codex panel v' + version },
  define: { ...panel, PANEL_HTML: JSON.stringify(ui), PANEL_ICON: JSON.stringify(icon),
    PANEL_TOPICS: JSON.stringify(weights.toString('base64')) },
})
const legal = await notices(bundledPackages(view, server))
await writeFile('dist/agentatlas-mcp.cjs', server.outputFiles[0].text + '\n/*\n' + legal.replaceAll('*/', '* /') + '*/\n')
