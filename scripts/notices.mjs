import { readFile } from 'node:fs/promises'

const runtime = ['react', 'react-dom', 'scheduler', 'd3-hierarchy', 'lucide-react', '@fontsource-variable/inter', '@fontsource/ibm-plex-mono']
export async function notices() {
  const parts = ['Third-party software and fonts distributed with AgentAtlas']
  for (const name of runtime) {
    const path = 'node_modules/' + name
    const { version } = JSON.parse(await readFile(path + '/package.json', 'utf8'))
    const terms = await readFile(path + '/LICENSE', 'utf8')
    parts.push('=================================================\n' + name + ' ' + version + '\n\n' + terms.trim())
  }
  return parts.join('\n\n') + '\n'
}
