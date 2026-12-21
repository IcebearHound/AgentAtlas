// Optional, reproducible offline conversion. Builds use the committed table.
// node scripts/pack-topics.mjs <folder containing model.safetensors and tokenizer.json>
// Source: minishlab/blink-multilingual-64M-int8 @ 6221f95907a4522e78e9e7663ec65bf86edcffa7
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const dir = process.argv[2]
if (!dir) throw Error('Supply the folder containing the two files listed in scripts/pack-topics.mjs')
const weights = await readFile(join(dir, 'model.safetensors'))
const tokenizer = JSON.parse(await readFile(join(dir, 'tokenizer.json'), 'utf8'))
const start = 8 + Number(weights.readBigUInt64LE())
const { embeddings } = JSON.parse(weights.subarray(8, start).toString())
if (embeddings.dtype !== 'I8' || embeddings.shape.join() !== '250000,256' ||
    embeddings.data_offsets.join() !== '0,64000000' || start + 64000000 !== weights.length ||
    tokenizer.model.type !== 'WordPiece') throw Error('Unexpected Blink release or file format')
const rows = new Int8Array(weights.buffer, weights.byteOffset + start)
const terms = [...Object.entries(tokenizer.model.vocab), ...tokenizer.added_tokens.map(t => [t.content, t.id])]
  .filter(([word, id]) => (id < 240000 && /^\p{Script=Han}+$/u.test(word)) || (id < 100000 && /^(?:##)?[a-z]+$/.test(word)))
  .sort((a,b) => a[1] - b[1])
if (terms.length < 50000 || terms.length !== new Set(terms.map(([term]) => term)).size) throw Error('Unexpected vocabulary')

// Each token retains its own fitted four signed centroids, including its
// original magnitude. This matters for frequency weighting before pooling.
function pack(row, out) {
  const rms = Math.hypot(...row) / 16
  const levels = [-1.5,-0.45,0.45,1.5].map(x => Math.round(x * rms))
  for (let iteration = 0; iteration < 10; iteration++) {
    const sums = [0,0,0,0], counts = [0,0,0,0]
    const boundaries = levels.slice(1).map((x,i) => (x + levels[i]) / 2)
    for (let i = 0; i < 256; i++) {
      const v = row[i]
      const k = v < boundaries[1] ? (v < boundaries[0] ? 0 : 1) : (v < boundaries[2] ? 2 : 3)
      counts[k]++
      sums[k] += v
      if (i % 4 === 0) out[4 + (i >> 2)] = 0
      out[4 + (i >> 2)] |= k << ((i % 4) * 2)
    }
    if (iteration === 9) break
    const next = sums.map((v,i) => counts[i] ? Math.round(v / counts[i]) : levels[i])
    if (next.every((v,i) => levels[i] === v)) break
    levels.splice(0, 4, ...next)
  }
  out.set(levels)
}
const vocab = Buffer.from(terms.map(t => t[0]).join('\n'))
const data = Buffer.alloc(8 + vocab.length + 68 * terms.length)
data.write('ATQ2')
data.writeUInt32LE(vocab.length, 4)
data.set(vocab, 8)
terms.forEach(([, id], i) => pack(rows.subarray(id * 256, id * 256 + 256), data.subarray(8 + vocab.length + 68 * i)))
await writeFile('assets/topics.bin', data)
console.log(terms.length + ' tokens · ' + data.length + ' bytes')
