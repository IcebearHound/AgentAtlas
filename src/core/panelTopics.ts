import { ROW_LIMIT } from './panel.ts'
import { ROW_BYTES, TopicEncoder } from './topicEncoder.ts'

// Only public model rows survive a render. Projections, token sequences and
// embeddings stay local to the current snapshot (including history/replay).
export class PanelTopics {
  private rows = new Map<number, Int8Array>()
  private encoder: TopicEncoder
  private collecting?: Set<number>
  private read: (indices: number[]) => Promise<Uint8Array>

  constructor(vocabulary: Uint8Array, read: (indices: number[]) => Promise<Uint8Array>) {
    this.read = read
    this.encoder = new TopicEncoder(vocabulary, i => {
      const row = this.rows.get(i)
      if (!row) this.collecting?.add(i)
      return row
    })
  }

  // Inference can discover further terms once similarity scores are known.
  // Never expose a projection computed with a missing vector.
  project<T>(compute: (encoder: TopicEncoder) => T) {
    const missing = this.collecting = new Set<number>()
    try {
      const result = compute(this.encoder)
      return missing.size ? { missing: [...missing].sort((a,b) => a-b) } : { result }
    } finally { this.collecting = undefined }
  }

  async fill(indices: number[]) {
    for (let offset = 0; offset < indices.length; offset += ROW_LIMIT) {
      const part = indices.slice(offset,offset + ROW_LIMIT)
      const bytes = await this.read(part)
      if (bytes.length !== part.length * ROW_BYTES) throw Error('主题模型数据不完整。')
      part.forEach((id,i) => this.rows.set(id, new Int8Array(bytes.buffer,bytes.byteOffset + i * ROW_BYTES,ROW_BYTES)))
    }
  }
}
