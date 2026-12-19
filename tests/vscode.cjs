const vscode = require('vscode')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')

const tabs = () => vscode.window.tabGroups.all.flatMap(g=>g.tabs).filter(t=>t.input instanceof vscode.TabInputWebview && t.label.startsWith('AgentAtlas'))
exports.run = async function () {
  const fixture = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
  assert.equal(path.basename(fixture), 'AtlasFixture')
  assert.equal(await fs.realpath(process.env.CODEX_HOME), await fs.realpath(path.resolve(fixture, '..', 'codex')))
  const ext = vscode.extensions.getExtension('agentatlas-local.agentatlas')
  assert.ok(ext?.packageJSON.contributes.commands.some(c => c.command === 'agentatlas.open'))
  assert.ok(ext?.packageJSON.contributes.menus['explorer/context'].some(item => item.command === 'agentatlas.openTrace'))
  await vscode.commands.executeCommand('agentatlas.open')
  assert.ok(ext.isActive && (await vscode.commands.getCommands()).includes('agentatlas.open'))
  const deadline = Date.now() + 30000
  while (Date.now() < deadline && !tabs().some(t=>t.label==='AgentAtlas · AtlasFixture')) await new Promise(ok=>setTimeout(ok,160))
  assert.deepEqual(tabs().map(t=>t.label),['AgentAtlas · AtlasFixture'])
  await vscode.commands.executeCommand('agentatlas.open')
  assert.equal(tabs().length,1)
  const trace = path.join(fixture,'only.ndjson')
  await fs.writeFile(trace, [
    {type:'session_meta',payload:{id:'trace',cwd:path.join(fixture,'SeparateTrace')}},
    {type:'item.completed',item:{type:'command_execution',command:'npm run check',exit_code:0}},
  ].map(x=>JSON.stringify(x)).join('\n')+'\n')
  await vscode.commands.executeCommand('agentatlas.openTrace',vscode.Uri.file(trace))
  const until = Date.now() + 30000
  while (Date.now() < until && !tabs().some(t=>t.label==='AgentAtlas · SeparateTrace')) await new Promise(ok=>setTimeout(ok,160))
  assert.deepEqual(tabs().map(t=>t.label).sort(),['AgentAtlas · AtlasFixture','AgentAtlas · SeparateTrace'])
  await vscode.commands.executeCommand('agentatlas.openTrace',vscode.Uri.file(trace))
  assert.equal(tabs().length,2)
  const closed = await vscode.window.tabGroups.close(tabs())
  assert.ok(closed)
  await fs.writeFile(path.join(process.env.CODEX_HOME,'verified'),'ok')
}
