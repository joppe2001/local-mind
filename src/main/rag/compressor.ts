import { COMPRESSION_INSTRUCTION } from './prompts'

export interface CompressionOptions {
  maxChars?: number
  model?: string
  baseUrl?: string
  debug?: boolean
  signal?: AbortSignal
}

export async function compressContext(
  query: string,
  chunks: string[],
  options: CompressionOptions = {}
): Promise<string> {
  const maxChars = options.maxChars ?? 8_000
  const debug = !!options.debug
  const cleanedChunks = chunks.map(c => c.trim()).filter(Boolean)
  if (cleanedChunks.length === 0) return ''

  const merged = cleanedChunks.join('\n\n---\n\n')
  if (merged.length <= maxChars) return merged

  const heuristicallyCompressed = compressHeuristically(query, cleanedChunks, maxChars)
  if (heuristicallyCompressed.length <= maxChars * 0.9) {
    return heuristicallyCompressed
  }

  if (!options.baseUrl || !options.model) {
    return heuristicallyCompressed.slice(0, maxChars)
  }

  try {
    const prompt = `${COMPRESSION_INSTRUCTION.replace('{query}', query)}

TEXT TO COMPRESS:
${heuristicallyCompressed.slice(0, maxChars * 2)}

COMPRESSED OUTPUT:`

    const res = await fetch(`${options.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: options.model,
        prompt,
        stream: false,
        options: { temperature: 0.1 }
      }),
      signal: options.signal
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json() as { response?: string }
    const out = String(data.response || '').trim()
    if (!out) throw new Error('empty compression response')
    return out.slice(0, maxChars)
  } catch (err: any) {
    if (debug) console.log('[RAG:Compressor] fallback', err?.message || String(err))
    return heuristicallyCompressed.slice(0, maxChars)
  }
}

function compressHeuristically(query: string, chunks: string[], maxChars: number): string {
  const qTerms = new Set((query.toLowerCase().match(/[a-z0-9]{2,}/g) || []))
  const scored = chunks.map(chunk => ({
    chunk: trimChunk(chunk),
    score: scoreChunk(chunk, qTerms)
  })).sort((a, b) => b.score - a.score)

  const out: string[] = []
  let total = 0
  for (const item of scored) {
    if (!item.chunk) continue
    const sep = out.length > 0 ? 7 : 0 // "\n\n---\n\n"
    if (total + sep + item.chunk.length > maxChars) continue
    out.push(item.chunk)
    total += sep + item.chunk.length
    if (total >= maxChars * 0.88) break
  }

  if (out.length === 0) {
    return scored.map(s => s.chunk).join('\n\n---\n\n').slice(0, maxChars)
  }

  return out.join('\n\n---\n\n')
}

function scoreChunk(chunk: string, queryTerms: Set<string>): number {
  const terms = new Set(chunk.toLowerCase().match(/[a-z0-9]{2,}/g) || [])
  let overlap = 0
  for (const term of queryTerms) {
    if (terms.has(term)) overlap++
  }
  const density = overlap / Math.max(1, terms.size)
  const lengthPenalty = Math.min(1, chunk.length / 1200)
  return overlap * 0.8 + density * 2 - lengthPenalty * 0.2
}

function trimChunk(chunk: string): string {
  const oneLine = chunk.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= 900) return oneLine
  return `${oneLine.slice(0, 900)}…`
}
