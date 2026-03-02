import { RetrievedChunk, VectorMemory } from './memory'
import { QueryExpander } from './query_expander'

export interface RetrieveOptions {
  useWeb?: boolean
  nResults?: number
  expansionCount?: number
  signal?: AbortSignal
}

export interface RetrieveResult {
  chunks: RetrievedChunk[]
  expandedQueries: string[]
  webQueries: string[]
}

export class Retriever {
  private memory: VectorMemory
  private expander: QueryExpander
  private webSearchFn?: (query: string, signal?: AbortSignal) => Promise<string | string[]>
  private debug: boolean

  constructor(params: {
    memory: VectorMemory
    expander: QueryExpander
    webSearchFn?: (query: string, signal?: AbortSignal) => Promise<string | string[]>
    debug?: boolean
  }) {
    this.memory = params.memory
    this.expander = params.expander
    this.webSearchFn = params.webSearchFn
    this.debug = !!params.debug
  }

  async retrieve(query: string, options: RetrieveOptions = {}): Promise<RetrieveResult> {
    const {
      useWeb = true,
      nResults = 10,
      expansionCount = 3,
      signal
    } = options

    const expandedQueries = await this.expander.expandQuery(query, expansionCount, signal)
    const deduped = new Map<string, RetrievedChunk>()

    const perQuery = Math.max(2, Math.ceil(nResults / Math.max(1, expandedQueries.length)))
    for (const q of expandedQueries) {
      const results = await this.memory.queryDocuments(q, perQuery, signal)
      for (const result of results) {
        if (!deduped.has(result.id)) deduped.set(result.id, result)
      }
    }

    const webQueries: string[] = []
    if (useWeb && this.webSearchFn) {
      for (const q of expandedQueries.slice(0, 2)) {
        webQueries.push(q)
        try {
          const raw = await this.webSearchFn(q, signal)
          const asList = Array.isArray(raw) ? raw : [raw]
          for (const item of asList) {
            const text = String(item || '').trim()
            if (!text) continue
            const chunks = this.memory.chunkText(parseWebPayload(text), 220, 40)
            if (chunks.length === 0) continue
            await this.memory.addDocuments(chunks, `web:${q.slice(0, 64)}`, signal)
            for (const chunk of chunks) {
              const id = stableId(`web:${q}:${chunk}`)
              if (deduped.has(id)) continue
              deduped.set(id, {
                id,
                text: chunk,
                source: 'web',
                score: 0.75
              })
            }
          }
        } catch (err: any) {
          this.log('web:failed', { query: q, error: err?.message || String(err) })
        }
      }
    }

    return {
      chunks: [...deduped.values()],
      expandedQueries,
      webQueries
    }
  }

  private log(...args: unknown[]): void {
    if (!this.debug) return
    console.log('[RAG:Retriever]', ...args)
  }
}

function parseWebPayload(raw: string): string {
  // Keep useful lines from the tool output format.
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean)
  const kept = lines.filter(line =>
    /^(\d+\.)/.test(line) ||
    /^URL:/i.test(line) ||
    !/^stdout$/i.test(line) ||
    line.length > 25
  )
  return (kept.length > 0 ? kept : lines).join('\n')
}

function stableId(input: string): string {
  let hash = 2166136261
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = (hash * 16777619) >>> 0
  }
  return `rag-${hash.toString(16)}`
}
