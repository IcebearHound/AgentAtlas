import { readFile, readdir } from 'node:fs/promises'

const runtime = ['react', 'react-dom', 'scheduler', 'd3-hierarchy', 'lucide-react', '@fontsource-variable/inter', '@fontsource/ibm-plex-mono', 'zod']
export async function notices(packages = runtime) {
  const parts = ['Third-party software, fonts and model weights distributed with AgentAtlas',
    (await readFile('assets/topics.LICENSE.txt', 'utf8')).trim()]
  for (const name of packages) {
    const path = 'node_modules/' + name
    const { version } = JSON.parse(await readFile(path + '/package.json', 'utf8'))
    const license = (await readdir(path)).find(f => /^license(?:\.(?:md|txt))?$/i.test(f))
    if (!license) throw new Error('Missing license: ' + name)
    const terms = await readFile(path + '/' + license, 'utf8')
    parts.push('=================================================\n' + name + ' ' + version + '\n\n' + terms.trim())
  }
  return parts.join('\n\n') + '\n'
}

export function bundledPackages(...results) {
  const names = new Set()
  for (const result of results) {
    for (const file of Object.values(result.metafile.outputs)) {
      for (const [path, { bytesInOutput }] of Object.entries(file.inputs)) {
        const name = /^node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path)?.[1]
        if (name && bytesInOutput) names.add(name)
      }
    }
  }
  return [...names].sort()
}
