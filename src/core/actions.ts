import { base, brief, type Action, type Entry } from './types.ts'
import { clean, diagnostic } from './sanitize.ts'

export type Obj = Record<string, unknown>
export const obj = (x: unknown): Obj => x && typeof x === 'object' && !Array.isArray(x) ? x as Obj : {}
export const array = (x: unknown): unknown[] => Array.isArray(x) ? x : []
export const number = (x: unknown) => typeof x === 'number' && Number.isFinite(x) ? x : undefined
export const str = (x: unknown) => typeof x === 'string' ? x : ''
export const compact = (x: unknown) => str(x).replace(/[_./-]/g, '').toLowerCase()
export const parseObject = (s: string) => { try { return obj(JSON.parse(s)) } catch { return {} } }
export function content(raw: unknown) {
  if (typeof raw === 'string') return raw
  return array(raw).filter(item => ['inputtext', 'outputtext', 'text'].includes(compact(obj(item).type)))
    .map(item => str(obj(item).text)).join('\n')
}
export function millis(o: Obj) {
  const duration = obj(o.duration)
  return number(o.durationMs ?? o.duration_ms) ??
    (number(duration.secs) == null ? undefined : Math.round(Number(duration.secs) * 1000 + (number(duration.nanos) ?? 0) / 1e6))
}
export type Fragment = Pick<Entry, 'kind' | 'title'> & Partial<Entry>

export function filesIn(s: string) {
  const re = /(?:^|[\s(`=,])(?:"([^"\r\n]{1,512})"|'([^'\r\n]{1,512})'|((?:[\p{L}\p{M}\p{N}_@~.:+-]*[\\/])*[\p{L}\p{M}\p{N}_@.-]+))(?=$|[\s:)"',;`])/gu
  const ext = /\.(?:[cm]?[jt]sx?|vue|html?|css|scss|go|py|rs|c|cpp|h|hpp|java|kt|rb|swift|sh|ps1|bat|cmd|yml|yaml|toml|jsonl?|md|sql|cs|dart|php|m|r|lua|svelte|xml|ipynb|txt|gd|zig|scala|jl)$/i
  const files = new Set<string>()
  for (const m of s.slice(0, 2500).matchAll(re)) {
    const token = m[1] || m[2] || m[3]
    if (ext.test(token) && !/[<>|;*?]|:\/\//.test(token)) files.add(token)
    if (files.size === 18) break
  }
  return [...files]
}
function fileLabel(files: string[]) {
  if (!files.length) return '文件'
  return base(files[0]) + (files.length > 1 ? ` 等 ${files.length} 个文件` : '')
}
function commandText(raw: unknown) {
  let cmd = str(raw)
  const parts = array(raw).map(str)
  if (parts.length) {
    const shell = /(?:^|[\\/])(?:bash|zsh|sh|pwsh|powershell|cmd)(?:\.exe)?$/i.test(parts[0])
    const flag = shell ? parts.findIndex(x => /^(?:-l?c|-command|\/c)$/i.test(x)) : -1
    cmd = parts.slice(flag < 0 ? 0 : flag + 1).join(' ')
  }
  const wrapped = cmd.match(/^(?:(?:[\w:\\/.-]+[\\/])?(?:bash|zsh|sh|pwsh|powershell)(?:\.exe)?)\s+(?:-l?c|-command)\s+([\s\S]+)$/i)
  return clean(wrapped ? wrapped[1].replace(/^(['"])([\s\S]*)\1$/, '$2') : cmd, 6000)
}
const isCheck = /^(?:(?:npx|uv run|pnpm (?:exec|dlx)|bunx|yarn) +)?(?:pytest|vitest|jest|mocha|tsc|playwright test|eslint|ruff check|mypy|cargo (?:check|test|clippy)|go (?:test|vet)|dotnet test|phpunit|mvn (?:verify|test)|gradle\w* test|ctest|make (?:test|check)|git diff --check|(?:python3?|py) -m (?:unittest|pytest)|(?:node|tsx) (?:--[\w=-]+ +)*--test|(?:npm|pnpm|bun|yarn|deno) (?:run +)?(?:test|check|typecheck|type-check|lint|verify|build|e2e)(?::[\w:.-]+)?)(?=\s|$)/i
const isRead = /^(?:rg|grep|find|ls|dir|pwd|type|cat|head|tail|sed -n|wc|tree|Get-(?:Content|ChildItem|Item|Location|Command)|Select-String|git (?:status|show|diff|log|blame|branch|ls-files)|read_file|fd)\b/i
// A common console pattern saves a test's exit code, displays the end of
// its report, then explicitly returns that saved code. Recognize only this
// shape. Even a successful log reader by itself says nothing about the test.
function forwardedCheck(script: string) {
  const parts = script.split(/[;\n]/).map(s => s.trim()).filter(Boolean)
  if (parts.length !== 4) return
  const [run,save,read,exit] = parts
  const match = run.match(/^(.{2,1800}?)\s+\*?>\s*('[^']{1,260}'|"[^"]{1,260}"|[\w./\\:-]{1,260})(?:\s+2>&1)?$/)
  if (!match || !isCheck.test(match[1]) || /[|&{}`$()<>\\\r\n"']|(?:^|\s)#/.test(match[1])) return
  const path = match[2]
  if (/[$`|&<>(){}*?]/.test(path)) return
  const ps = save.match(/^(\$[a-z_]\w*)\s*=\s*\$LASTEXITCODE$/i)
  if (ps) {
    if (exit.match(/^exit\s+(\$\w+)$/i)?.[1].toLowerCase() !== ps[1].toLowerCase()) return
    const file = read.match(/^(?:Get-Content|gc|cat)\s+(?:-LiteralPath\s+)?(.+?)(?:\s+-Encoding\s+(?:utf8|ascii|unicode))?(?:\s+-Tail\s+\d+|\s*\|\s*select(?:-object)?\s+-Last\s+\d+)?$/i)?.[1]
    if (file === path) return match[1].trim()
  }
  const sh = save.match(/^([a-zA-Z_]\w*)=\$\?$/)
  if (sh && exit.match(/^exit\s+(?:"\$(\w+)"|\$(\w+))$/)?.slice(1).includes(sh[1]) &&
      read.match(/^(?:cat|tail(?: -n \d+)?)\s+(.*)$/)?.[1] === path) return match[1].trim()
}

export function command(raw: unknown, exit?: number, output?: unknown, cwd?: unknown): Fragment {
  const cmd = commandText(raw)
  const primary = cmd.replace(/^(?:(?:cd|set-location|pushd)\s+[^;|\n&]+(?:;|&&)\s*|\$env:\w+\s*=\s*(?:'[^'\n]*'|"[^"\n]*"|[\w./-]+)\s*;\s*|(?:[\w_]+=\S+\s+)|&\s*)+/i, '')
  const lines = primary.split(/[\n;]|&&/).map(l => l.trim()).filter(Boolean)
  const line = lines[0] || ''
  const separate = lines.length > 1 && !/^(?:@["']|<<|\$|(?:python3?|node) -(?:\s|$)|node <<)/.test(line)
  const files = filesIn(cmd)
  let kind: Action = 'run'
  let title = line || '执行命令'
  let checkTarget: string | undefined
  const forwarded = separate && !cmd.endsWith('\n…') ? forwardedCheck(primary) : undefined
  if (forwarded) {
    kind = 'check'
    checkTarget = forwarded
    title = '检查并读取报告 · ' + brief(forwarded,63)
  } else if (separate && !lines.every(l => isRead.test(l))) {
    const checks = lines.filter(l => isCheck.test(l))
    const last = lines.at(-1)!
    // A sequence's exit code cannot certify all earlier commands. Only accept an
    // unambiguous terminal check, never conditionals, embedded scripts or pipelines.
    if (isCheck.test(last) && lines.every(l => isCheck.test(l) || isRead.test(l)) &&
      !/[|&{}`<>"']/.test(primary) && !cmd.endsWith('\n…')) {
      kind = 'check'
      checkTarget = last
      title = '末项检查 · ' + brief(last, 63)
    } else {
      const description = checks[0] || lines.find(l => !isRead.test(l)) || line
      title = `组合命令 · ${brief(description, 63)}`
    }
  } else if (isCheck.test(line) && !/[|&]/.test(line) && !cmd.endsWith('\n…')) {
    kind = 'check'
    title = (/build\b/i.test(line) ? '构建检查' : /(?:lint|tsc|typecheck|check)/i.test(line) ? '静态检查' : '运行测试') + ' · ' +
      (files.length ? base(files[0]) : line.replace(/\s+--.*$/, ''))
  } else if (/^git (?:revert|restore|reset|checkout --)(?:\s|$)/i.test(line)) {
    kind = 'revert'
    title = '回退 · ' + (files.length ? fileLabel(files) : line)
  } else if (/^(?:rg|grep|Select-String)\b/i.test(line)) {
    kind = 'search'
    const search = line.match(/["'](.{1,90}?)["']/)?.[1] || line.replace(/^\S+\s+(?:-\S+\s+)*/, '')
    title = '查找 ' + (search || '项目文件')
  } else if (isRead.test(line)) {
    kind = 'read'
    title = files.length ? '读取 ' + fileLabel(files) : /^git /i.test(line) ? '检查 ' + line : '查看 ' + line.replace(/^(?:dir|ls|Get-ChildItem)\b/i, '目录')
  } else if (/^(?:set-content|add-content|out-file|apply_patch|touch|mkdir|new-item)\b/i.test(line) ||
    /\|\s*(?:set-content|add-content|out-file)\b/i.test(cmd)) {
    kind = 'edit'
    title = '写入 ' + fileLabel(files)
  } else if (/^(?:@["']|<<|\$|python3? -|node -|node <<)/.test(line)) {
    title = '执行脚本' + (files.length ? ' · ' + fileLabel(files) : '')
  }
  const noHits = !separate && exit === 1 && /^(?:rg|grep)\b/i.test(line) && !str(output).trim()
  const visible = diagnostic(output)
  return { kind, title: brief(title, 88), command: cmd, cwd: clean(cwd, 512) || undefined, checkTarget, files, exit, output: noHits ? '无匹配结果' : visible.output,
    checkInvocation: forwarded ? cmd.slice(0,cmd.length-primary.length) + forwarded : undefined,
    result: noHits ? 'observed' : exit == null ? undefined : exit === 0 ? 'ok' : 'error',
    truncated: cmd.endsWith('\n…') || visible.truncated }
}

export function change(raw: unknown, rawPatch?: unknown): Fragment {
  const paths: string[] = []
  const sections: string[] = []
  if (typeof rawPatch === 'string') {
    for (const match of rawPatch.matchAll(/^(?:\*{3} (?:Add|Update|Delete) File: |\+{3} (?:b\/)?)([^\n\r]+)/gm)) paths.push(clean(match[1], 400))
    sections.push(rawPatch)
  }
  const changes: [string, Obj][] = Array.isArray(raw)
    ? raw.map(x => [str(obj(x).path), obj(x)])
    : Object.entries(obj(raw)).map(([path, x]) => [path, obj(x)])
  for (const [path, item] of changes.slice(0, 120)) {
    const file = clean(path, 400)
    if (file) paths.push(file)
    const kind = compact(item.type ?? obj(item.kind).type ?? item.kind)
    const prefix = kind === 'add' ? '+' : kind === 'delete' ? '-' : ''
    const body = str(item.diff ?? item.unified_diff ?? item.unifiedDiff)
      || str(item.content).slice(0, 24576).split('\n').map(l => prefix + l).join('\n')
    if (body) sections.push(`*** ${kind || 'update'}: ${file}\n${body}`)
  }
  const files = [...new Set(paths)]
  const diff = clean(sections.join('\n'), 24000)
  return { kind: 'edit', title: brief('修改 ' + fileLabel(files), 88), files, diff, truncated: diff.endsWith('\n…') || changes.length > 120 }
}

/** A progress report is neither a new proposal nor a successful execution. */
export function plan(raw: unknown, explanation?: unknown): Fragment {
  let completed = 0, active = false
  const steps: string[] = []
  for (const part of array(raw)) {
    const item = obj(part)
    const description = clean(item.step || item.text, 400)
    if (!description) continue
    const state = compact(item.status)
    const done = item.completed === true || state === 'completed'
    const running = state === 'inprogress'
    if (done) completed++
    if (running) active = true
    steps.push((done ? '已完成' : running ? '进行中' : '待开始') + ' · ' + description)
    if (steps.length >= 100) break
  }
  const progress = completed > 0 || active
  return { kind: progress ? 'note' : 'plan', title: progress ? `计划进度 · ${completed} / ${steps.length}` : '更新计划',
    text: clean([str(explanation), ...steps].filter(Boolean).join('\n')) }
}

export function tool(name: string, args: Obj, input?: string): Fragment {
  switch (compact(name)) {
    case 'execcommand': case 'shell': case 'shellcommand': case 'localshell': case 'terminal':
      return command(args.command ?? args.cmd, undefined, undefined, args.cwd || args.workdir)
    case 'applypatch': return change(undefined, input ?? args.patch ?? args.input)
    case 'updateplan': return plan(args.plan, args.explanation)
    case 'js': case 'mcpcuarepljs': case 'mcpnoderepljs':
      return { kind: 'tool', title: brief(clean(args.title) || '运行脚本', 88) }
    case 'requestuserinputasync': return { kind: 'tool', title: '请用户确认选择' }
    case 'sendmessagetouserasync': return { kind: 'tool', title: '向用户说明进展' }
    case 'websearch': case 'webrun': return { kind: 'search', title: brief('检索 ' + (clean(args.query) || '外部资料'), 88) }
    case 'readfile': case 'viewimage': {
      const f = clean(args.path ?? args.file_path, 400)
      return { kind: 'read', title: brief('查看 ' + (f ? base(f) : '文件'), 88), files: f ? [f] : [] }
    }
    default: return { kind: 'tool', title: brief('调用 ' + clean(name, 120), 88) }
  }
}
