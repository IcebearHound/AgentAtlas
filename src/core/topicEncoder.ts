// Offline subset of MinishLab Blink (see assets/topics.LICENSE.txt).
// Only the vocabulary and weights are shared. Never cache conversation text
// or sentence vectors across projects, sessions, or replay boundaries.
export class TopicEncoder {
  private vocabulary = new Map<string, number>()
  private rows: Int8Array
  private longest = 1

  constructor(data: Uint8Array) {
    const read = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const start = 8 + read.getUint32(4, true)
    const words = new TextDecoder().decode(data.subarray(8, start)).split('\n')
    if (read.getUint32(0) !== 0x41545132 || start + 68 * words.length !== data.length)
      throw new Error('内置主题模型格式不符')
    this.rows = new Int8Array(data.buffer, data.byteOffset + start)
    words.forEach((word, i) => {
      this.vocabulary.set(word, 68 * i)
      this.longest = Math.max(this.longest, word.length)
    })
  }

  // Chinese added words have priority over single characters. Latin tokens
  // use the longest matching WordPiece, including continuation prefixes.
  tokens(text: string) {
    const words = text.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()
    const pieces: string[] = []
    for (const [part] of words.matchAll(/\p{Script=Han}+|[a-z]+/gu)) {
      const latin = /^[a-z]/.test(part)
      for (let i = 0; i < part.length;) {
        let end = Math.min(part.length, i + this.longest)
        while (end > i) {
          const piece = (latin && i ? '##' : '') + part.slice(i, end)
          if (this.vocabulary.has(piece)) { pieces.push(piece); break }
          end--
        }
        i = end > i ? end : i + 1
      }
    }
    return pieces
  }

  embed(text: string) {
    const sum = new Float32Array(256)
    for (const token of this.tokens(text)) {
      const at = this.vocabulary.get(token)!
      for (let k = 0; k < 64; k++) {
        const indices = this.rows[at + 4 + k]
        for (let j = 0; j < 4; j++) sum[k*4+j] += this.rows[at + ((indices >> (2*j)) & 3)]
      }
    }
    // Normalizing the sum is equivalent to mean pooling followed by L2.
    const norm = Math.hypot(...sum)
    if (norm) for (let i = 0; i < sum.length; i++) sum[i] /= norm
    return sum
  }
}
export function similarity(a: Float32Array, b: Float32Array) {
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i]
  return dot
}
