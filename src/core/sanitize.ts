import { brief } from './types.ts'

const REDACTED = '〈已隐藏〉'
/** Filter obvious secrets, not a guarantee of anonymity. Never put raw records in the UI. */
export function redact(value: string) {
  return value
    .replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/gi, REDACTED)
    .replace(/\b(?:sk-(?:proj-|svcacct-)?[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{15,}|github_pat_[a-z0-9_]{18,}|AKIA[A-Z0-9]{16}|xox[baprs]-[\w-]{12,}|eyJ[\w-]{12,}\.[\w-]+\.[\w-]+)/gi, REDACTED)
    .replace(/(https?:\/\/)[^/\s@]+:[^/\s@]+@/gi, '$1' + REDACTED + '@')
    .replace(/((?:authorization|proxy-authorization|cookie|set-cookie)["']?\s*[:=]\s*)[^\n\r]+/gi, '$1' + REDACTED)
    .replace(/(\bbearer\s+)[^\s"',;]+/gi, '$1' + REDACTED)
    .replace(/((?:\b[\w-]{0,80}(?:api[_-]?key|access[_-]?key|password|passwd|token|secret|credential|session[_-]?key)|[?&]sig)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,;&}\]]+)/gi, '$1' + REDACTED)
    .replace(/(--(?:password|token|api[-_]key|secret)\s+)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s;&]+)/gi, '$1' + REDACTED)
    .replace(/([A-Z]:[\\/]Users[\\/]|\/(?:home|Users)\/)[^\\/\s]+/gi, '$1~')
    .replace(/data:(?:image|audio|video)\/[\w+.-]+;base64,[A-Za-z0-9+/=]+/gi, '〈媒体已省略〉')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
}

export function clean(value: unknown, length = 4000): string {
  if (typeof value !== 'string') return ''
  const s = redact(value.slice(0, length + 256)).trim()
  return s.length > length ? s.slice(0, length) + '\n…' : s
}
/** Summaries, failing assertions and exit diagnostics often appear at the end.
 * Redact before cutting, so a value spanning the cut cannot leak into the tail. */
export function diagnostic(value: unknown) {
  const body = typeof value === 'string' ? redact(value).trim() : ''
  const truncated = body.length > 6000
  const output = truncated ? body.slice(0, 2200) + '\n… 中间输出已省略 …\n' + body.slice(-3760) : body
  return { output, truncated }
}
export function userText(raw: string) {
  const s = raw.trim()
  if (/^(?:#\s*AGENTS\.md instructions|<(?:environment_context|permissions|system|developer|instructions|turn_aborted|skills_instructions|collaboration_mode|user_instructions)(?:\s|>)|#\s*Context from my IDE:\s*$)/i.test(s)) return ''
  const request = /(?:^|\n)#*\s*(?:My request(?: for Codex)?|我的请求)\s*:\s*\n?/i.exec(s)
  const body = (request ? s.slice(request.index + request[0].length) : s).trim()
  if (body.startsWith('<send_user_message_question_reply>')) {
    const data = body.match(/^<send_user_message_question_reply>\s*([\s\S]*?)\s*<\/send_user_message_question_reply>$/)?.[1]
    if (!data) return ''
    try {
      const replies = JSON.parse(data)
      if (!Array.isArray(replies)) return ''
      const answers = replies.map(r => typeof r?.answer === 'string' ? clean(r.answer, r.answer.length) : '').filter(Boolean)
      return answers.length ? '用户选择：' + answers.join('；') : ''
    } catch { return '' }
  }
  // Keep the original prompt in its bounded evidence window. The all-history
  // index stores a prefix, with an explicit on-demand link to the full text.
  return clean(body.replace(/<image\s+name=[^>]*>(?:\s*<\/image>)?|<\/image>/gi, ''), body.length)
}
export function headline(text: string) {
  const line = text.split(/\n/).find(l => l.trim() && !/^```/.test(l.trim())) ?? text
  return brief(line.replace(/^[\s#>*_-]+/g, '').replace(/[*`]/g, '').split(/(?<=[。！？])\s*/)[0].replace(/[。；：:]$/, ''), 74)
}
