import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { app } from 'electron'

interface StoredVectorDoc {
  id: string
  text: string
  source: string
  timestamp: number
  embedding: number[]
}

interface StoredCacheEntry {
  id: string
  query: string
  response: string
  timestamp: number
  embedding: number[]
}

interface VectorStoreFile {
  docs: StoredVectorDoc[]
  cache: StoredCacheEntry[]
}

export interface RetrievedChunk {
  id: string
  text: string
  source: string
  score: number
}

const DEFAULT_EMBEDDING_MODEL = 'nomic-embed-text'
const FALLBACK_EMBEDDING_DIM = 256

export class VectorMemory {
  private baseUrl: string
  private embeddingModel: string
  private persistPath: string
  private debug: boolean
  private loaded = false
  private store: VectorStoreFile = { docs: [], cache: [] }

  constructor(params: {
    baseUrl: string
    embeddingModel?: string
    persistPath?: string
    debug?: boolean
  }) {
    this.baseUrl = params.baseUrl
    this.embeddingModel = params.embeddingModel || DEFAULT_EMBEDDING_MODEL
    this.persistPath = params.persistPath || join(app.getPath('userData'), 'rag-memory.json')
    this.debug = !!params.debug
  }

  async embed(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    if (texts.length === 0) return []
    try {
      const embedded = await this.embedWithOllama(texts, signal)
      if (embedded.length === texts.length) return embedded.map(v => normalizeVector(v))
      throw new Error('unexpected embedding count')
    } catch (err: any) {
      this.log('embed:fallback', err?.message || String(err))
      return texts.map(text => fallbackEmbedding(text))
    }
  }

  async addDocuments(chunks: string[], source = 'unknown', signal?: AbortSignal): Promise<void> {
    const normalizedChunks = chunks.map(c => c.trim()).filter(Boolean)
    if (normalizedChunks.length === 0) return

    await this.ensureLoaded()
    const embeddings = await this.embed(normalizedChunks, signal)
    const byId = new Map(this.store.docs.map(doc => [doc.id, doc]))

    for (let i = 0; i < normalizedChunks.length; i++) {
      const text = normalizedChunks[i]
      const id = hashId(`${source}:${text}`)
      byId.set(id, {
        id,
        text,
        source,
        timestamp: Date.now(),
        embedding: embeddings[i]
      })
    }

    this.store.docs = [...byId.values()]
    await this.persist()
  }

  async queryDocuments(query: string, nResults = 10, signal?: AbortSignal): Promise<RetrievedChunk[]> {
    await this.ensureLoaded()
    if (this.store.docs.length === 0) return []

    const [queryEmbedding] = await this.embed([query], signal)
    const ranked = this.store.docs
      .map(doc => ({
        id: doc.id,
        text: doc.text,
        source: doc.source,
        score: cosineSimilarity(queryEmbedding, doc.embedding)
      }))
      .sort((a, b) => b.score - a.score)

    return ranked.slice(0, Math.max(1, Math.min(nResults, ranked.length)))
  }

  async addToCache(query: string, response: string, signal?: AbortSignal): Promise<void> {
    if (!query.trim() || !response.trim()) return
    await this.ensureLoaded()
    const [embedding] = await this.embed([query], signal)
    const id = hashId(`cache:${query}`)
    const byId = new Map(this.store.cache.map(entry => [entry.id, entry]))
    byId.set(id, {
      id,
      query,
      response,
      timestamp: Date.now(),
      embedding
    })
    this.store.cache = [...byId.values()]
    await this.persist()
  }

  async queryCache(query: string, threshold = 0.92, signal?: AbortSignal): Promise<string | null> {
    await this.ensureLoaded()
    if (this.store.cache.length === 0) return null

    const [embedding] = await this.embed([query], signal)
    let best: { score: number; response: string } | null = null

    for (const entry of this.store.cache) {
      const score = cosineSimilarity(embedding, entry.embedding)
      if (!best || score > best.score) {
        best = { score, response: entry.response }
      }
    }

    if (!best || best.score < threshold) return null
    return best.response
  }

  chunkText(text: string, chunkSize = 400, overlap = 50): string[] {
    const words = text.trim().split(/\s+/).filter(Boolean)
    if (words.length === 0) return []
    const step = Math.max(1, chunkSize - overlap)
    const chunks: string[] = []
    for (let i = 0; i < words.length; i += step) {
      const chunk = words.slice(i, i + chunkSize).join(' ')
      if (chunk) chunks.push(chunk)
    }
    return chunks
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return
    this.loaded = true
    try {
      const raw = await readFile(this.persistPath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<VectorStoreFile>
      this.store = {
        docs: Array.isArray(parsed.docs) ? parsed.docs : [],
        cache: Array.isArray(parsed.cache) ? parsed.cache : []
      }
    } catch {
      this.store = { docs: [], cache: [] }
    }
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.persistPath), { recursive: true })
    await writeFile(this.persistPath, JSON.stringify(this.store, null, 2), 'utf-8')
  }

  private async embedWithOllama(texts: string[], signal?: AbortSignal): Promise<number[][]> {
    // New endpoint (supports batch input)
    const batchRes = await fetch(`${this.baseUrl}/api/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.embeddingModel, input: texts }),
      signal
    })
    if (batchRes.ok) {
      const data = await batchRes.json() as { embeddings?: number[][] }
      if (Array.isArray(data.embeddings) && data.embeddings.length === texts.length) {
        return data.embeddings
      }
    }

    // Fallback endpoint (one request per text)
    const vectors: number[][] = []
    for (const text of texts) {
      const res = await fetch(`${this.baseUrl}/api/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.embeddingModel, prompt: text }),
        signal
      })
      if (!res.ok) throw new Error(`embedding request failed with HTTP ${res.status}`)
      const data = await res.json() as { embedding?: number[] }
      if (!Array.isArray(data.embedding) || data.embedding.length === 0) {
        throw new Error('invalid embedding payload')
      }
      vectors.push(data.embedding)
    }
    return vectors
  }

  private log(...args: unknown[]): void {
    if (!this.debug) return
    console.log('[RAG:Memory]', ...args)
  }
}

function hashId(text: string): string {
  return createHash('sha1').update(text).digest('hex')
}

function normalizeVector(vector: number[]): number[] {
  if (vector.length === 0) return vector
  let sum = 0
  for (const v of vector) sum += v * v
  const norm = Math.sqrt(sum) || 1
  return vector.map(v => v / norm)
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

function fallbackEmbedding(text: string): number[] {
  const vec = new Array<number>(FALLBACK_EMBEDDING_DIM).fill(0)
  const tokens = text.toLowerCase().match(/[a-z0-9]{2,}/g) || []
  if (tokens.length === 0) return vec

  for (const token of tokens) {
    const idx = fastHash(token) % FALLBACK_EMBEDDING_DIM
    vec[idx] += 1
  }
  return normalizeVector(vec)
}

function fastHash(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = (hash * 16777619) >>> 0
  }
  return hash >>> 0
}
