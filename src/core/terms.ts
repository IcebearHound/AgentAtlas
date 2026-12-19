import type { Entry, Teaching } from './types.ts'
import { clean } from './sanitize.ts'

export type ProjectTerm = { id: string; label: string; aliases: string[]; probe: string }
export const NO_TERMS: ProjectTerm[] = []
export const MAX_TERMS = 40

export function prepareTerm(id: string, name: string, synonyms: string, question: string): ProjectTerm {
  const label = clean(name, 36)
  const aliases = [...new Set(synonyms.split(/[,，、\n]/).map(s => clean(s, 64).toLowerCase())
    .filter(s => s && s !== label.toLowerCase()))]
  return { id, label, aliases, probe: clean(question, 160) }
}

export function termError(term: ProjectTerm, other: ProjectTerm[], titles: string[]) {
  if (term.label.length < 2 || term.label.length > 36) return '术语名需为 2–36 个字符。'
  if (term.aliases.length > 8 || term.aliases.some(a => a.length < 2 || a.length > 64)) return '可填写至多 8 个别名，每个 2–64 个字符。'
  if ([term.label, ...term.aliases, term.probe].some(t => t.includes('〈已隐藏〉'))) return '请移除疑似凭据的内容。'
  if (other.length >= MAX_TERMS) return `本项目最多保留 ${MAX_TERMS} 个自定义术语。`
  if ([...other.map(t => t.label), ...titles].some(t => t.toLowerCase() === term.label.toLowerCase())) return '已有同名概念，请使用更具体的名字。'
  return ''
}

/** Literal matching only. Neither terminal output nor a user's request is evidence
 * that the agent encountered a concept. Never evaluate user-provided patterns. */
const cache = new WeakMap<Entry, string>()
function source(e: Entry) {
  if (e.kind === 'task' || e.kind === 'end') return ''
  if (cache.has(e)) return cache.get(e)!
  const text = (e.checkTarget || [e.text || (!e.command && !e.diff ? e.title : ''), e.command, e.diff, e.files?.join('\n')].join('\n')).toLowerCase()
  cache.set(e, text)
  return text
}
export function termMatch(term: ProjectTerm, entry: Entry) {
  const text = source(entry)
  return !!text && (text.includes(term.label.toLowerCase()) || term.aliases.some(a => text.includes(a)))
}
export function termTeaching(term: ProjectTerm): Teaching {
  return {
    label: term.label,
    group: '自定义术语',
    explanation: '根据你定义的名称' + (term.aliases.length ? '或别名「' + term.aliases.join('、') + '」' : '') + '匹配公开说明、命令、路径和代码变更。',
    probe: term.probe || `这次修改使用了「${term.label}」的哪条约定？如果这条约定不成立，哪个用例会先失败？`,
  }
}
