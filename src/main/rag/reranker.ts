import { RetrievedChunk, VectorMemory } from './memory'

export interface RerankedChunk extends RetrievedChunk {
  rerankScore: number
  semanticScore: number
  lexicalScore: number
}

export class Reranker {
  private memory: VectorMemory
  private debug: boolean

  constructor(memory: VectorMemory, debug = false) {
    this.memory = memory
    this.debug = debug
  }

  async rerank(query: string, chunks: RetrievedChunk[], topK = 6, signal?: AbortSignal): Promise<RerankedChunk[]> {
    if (chunks.length === 0) return []
    const texts = chunks.map(c => c.text)
    const [queryEmbedding, ...chunkEmbeddings] = await this.memory.embed([query, ...texts], signal)
    const queryTerms = terms(query)

    const ranked = chunks.map((chunk, i) => {
      const semanticScore = cosineSimilarity(queryEmbedding, chunkEmbeddings[i] || [])
      const lexicalScore = overlap(queryTerms, terms(chunk.text))
      const priorScore = clamp(chunk.score, 0, 1)
      const rerankScore = (semanticScore * 0.72) + (lexicalScore * 0.22) + (priorScore * 0.06)
      return {
        ...chunk,
        semanticScore,
        lexicalScore,
        rerankScore
      }
    }).sort((a, b) => b.rerankScore - a.rerankScore)

    const out = ranked.slice(0, Math.max(1, Math.min(topK, ranked.length)))
    if (this.debug) {
      console.log('[RAG:Reranker]', out.map(c => ({
        source: c.source,
        rerankScore: Number(c.rerankScore.toFixed(3)),
        semanticScore: Number(c.semanticScore.toFixed(3)),
        lexicalScore: Number(c.lexicalScore.toFixed(3))
      })))
    }
    return out
  }
}

function terms(text: string): Set<string> {
  const tokens = text.toLowerCase().match(/[a-z0-9]{2,}/g) || []
  return new Set(tokens)
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let common = 0
  for (const t of a) {
    if (b.has(t)) common++
  }
  return common / Math.sqrt(a.size * b.size)
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length)
  if (len === 0) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb)
  if (!denom) return 0
  return dot / denom
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}
