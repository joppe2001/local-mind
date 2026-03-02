import { Message } from '../../shared/types'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { SemanticResponseCache } from './cache'
import { compressContext } from './compressor'
import { CONTEXT_INJECTION_TEMPLATE } from './prompts'
import { QueryExpander } from './query_expander'
import { RetrievedChunk, VectorMemory } from './memory'
import { Reranker, RerankedChunk } from './reranker'
import { Retriever } from './retriever'
import { detectUncertainty, extractUncertainClaim } from './uncertainty'

export interface RAGPipelineOptions {
  baseUrl: string
  chatModel: string
  embeddingModel?: string
  persistPath?: string
  webSearchFn?: (query: string, signal?: AbortSignal) => Promise<string | string[]>
  debug?: boolean
  enableCache?: boolean
  enableCompression?: boolean
  enableChainRetrieval?: boolean
}

export interface RAGPrepareParams {
  query: string
  history: Message[]
  useWeb: boolean
  signal?: AbortSignal
}

export interface RAGPreparation {
  cacheHit: string | null
  context: string
  expandedQueries: string[]
  retrievedCount: number
  usedWeb: boolean
  reranked: RerankedChunk[]
}

export interface RAGRefinement {
  uncertainty: string
  followupQuery: string
  refinementPrompt: string
}

export class RAGPipeline {
  private memory: VectorMemory
  private retriever: Retriever
  private reranker: Reranker
  private cache: SemanticResponseCache
  private baseUrl: string
  private chatModel: string
  private debug: boolean
  private enableCache: boolean
  private enableCompression: boolean
  private enableChainRetrieval: boolean

  constructor(options: RAGPipelineOptions) {
    this.baseUrl = options.baseUrl
    this.chatModel = options.chatModel
    this.debug = !!options.debug
    this.enableCache = options.enableCache ?? true
    this.enableCompression = options.enableCompression ?? true
    this.enableChainRetrieval = options.enableChainRetrieval ?? true

    this.memory = new VectorMemory({
      baseUrl: options.baseUrl,
      embeddingModel: options.embeddingModel,
      persistPath: options.persistPath,
      debug: this.debug
    })
    this.cache = new SemanticResponseCache(this.memory, 0.92)
    const expander = new QueryExpander({
      baseUrl: options.baseUrl,
      model: options.chatModel,
      debug: this.debug
    })
    this.retriever = new Retriever({
      memory: this.memory,
      expander,
      webSearchFn: options.webSearchFn,
      debug: this.debug
    })
    this.reranker = new Reranker(this.memory, this.debug)
  }

  async prepare(params: RAGPrepareParams): Promise<RAGPreparation> {
    const { query, history, useWeb, signal } = params

    if (this.enableCache) {
      const cached = await this.cache.get(query, signal)
      if (cached) {
        this.log('cache:hit')
        return {
          cacheHit: cached,
          context: '',
          expandedQueries: [query],
          retrievedCount: 0,
          usedWeb: false,
          reranked: []
        }
      }
    }

    this.log('retrieve:start')
    const retrieved = await this.retriever.retrieve(query, {
      useWeb,
      nResults: 12,
      expansionCount: 3,
      signal
    })
    const reranked = await this.reranker.rerank(query, retrieved.chunks, 6, signal)
    const chunkTexts = reranked.map(c => c.text)
    const context = this.enableCompression
      ? await compressContext(query, chunkTexts, {
        maxChars: 8_000,
        model: this.chatModel,
        baseUrl: this.baseUrl,
        debug: this.debug,
        signal
      })
      : chunkTexts.join('\n\n---\n\n')

    if (context) {
      await this.memory.addDocuments(this.memory.chunkText(context, 280, 40), 'rag:context', signal)
    }

    this.log('retrieve:done', {
      expandedQueries: retrieved.expandedQueries,
      chunks: retrieved.chunks.length,
      reranked: reranked.length,
      contextChars: context.length
    })

    return {
      cacheHit: null,
      context,
      expandedQueries: retrieved.expandedQueries,
      retrievedCount: retrieved.chunks.length,
      usedWeb: retrieved.webQueries.length > 0,
      reranked
    }
  }

  buildContextInjection(baseSystemPrompt: string, query: string, history: Message[], context: string): string {
    if (!context.trim()) return baseSystemPrompt
    const historyText = this.formatHistory(history)
    const ragPrompt = CONTEXT_INJECTION_TEMPLATE
      .replace('{context}', context)
      .replace('{history}', historyText)
      .replace('{query}', query)
    return `${baseSystemPrompt}\n\n[RAG]\n${ragPrompt}\n[/RAG]`
  }

  async maybeBuildRefinement(query: string, response: string, signal?: AbortSignal): Promise<RAGRefinement | null> {
    if (!this.enableChainRetrieval) return null
    const uncertainty = detectUncertainty(response)
    if (!uncertainty) return null

    const followupQuery = extractUncertainClaim(response) || query
    const extra = await this.retriever.retrieve(followupQuery, {
      useWeb: true,
      nResults: 6,
      expansionCount: 2,
      signal
    })
    const reranked = await this.reranker.rerank(followupQuery, extra.chunks, 3, signal)
    if (reranked.length === 0) return null

    const extraContext = await compressContext(
      followupQuery,
      reranked.map(c => c.text),
      {
        maxChars: 4_000,
        model: this.chatModel,
        baseUrl: this.baseUrl,
        debug: this.debug,
        signal
      }
    )
    if (!extraContext.trim()) return null

    const refinementPrompt = `You gave this initial response:
${response}

Here is additional retrieved information to resolve your uncertainties:
${extraContext}

Please provide an improved, more confident and accurate response to: ${query}`

    return { uncertainty, followupQuery, refinementPrompt }
  }

  async storeResponse(query: string, response: string, signal?: AbortSignal): Promise<void> {
    if (!this.enableCache) return
    if (!query.trim() || !response.trim()) return
    await this.cache.set(query, response, signal)
  }

  async ingestText(text: string, source = 'manual', signal?: AbortSignal): Promise<void> {
    const chunks = this.memory.chunkText(text, 300, 40)
    await this.memory.addDocuments(chunks, source, signal)
  }

  async ingestPath(targetPath: string, signal?: AbortSignal): Promise<number> {
    const stats = await stat(targetPath)
    if (stats.isDirectory()) {
      const files = await collectTextFiles(targetPath)
      let total = 0
      for (const filePath of files) {
        total += await this.ingestFile(filePath, signal)
      }
      this.log('ingest:directory', { targetPath, files: files.length, chunks: total })
      return total
    }
    const chunks = await this.ingestFile(targetPath, signal)
    this.log('ingest:file', { targetPath, chunks })
    return chunks
  }

  async ingestPaths(paths: string[], signal?: AbortSignal): Promise<number> {
    let total = 0
    for (const path of paths) {
      try {
        total += await this.ingestPath(path, signal)
      } catch (err: any) {
        this.log('ingest:path_failed', { path, error: err?.message || String(err) })
      }
    }
    return total
  }

  async getPathFingerprint(path: string): Promise<string> {
    const stats = await stat(path)
    return `${stats.isDirectory() ? 'd' : 'f'}:${Math.floor(stats.mtimeMs)}:${stats.size}`
  }

  private formatHistory(history: Message[]): string {
    const textOnly = history
      .filter(m => m.role === 'user' || m.role === 'assistant')
      .slice(-6)
      .map(m => {
        const role = m.role === 'assistant' ? 'Assistant' : 'User'
        return `${role}: ${m.content}`
      })
    return textOnly.length > 0 ? textOnly.join('\n') : 'No prior conversation.'
  }

  private log(...args: unknown[]): void {
    if (!this.debug) return
    console.log('[RAG:Pipeline]', ...args)
  }

  private async ingestFile(filePath: string, signal?: AbortSignal): Promise<number> {
    if (!isSupportedDatasetFile(filePath)) return 0
    const raw = await readFile(filePath, 'utf-8')
    if (signal?.aborted) return 0
    const clipped = raw.length > 400_000 ? `${raw.slice(0, 400_000)}\n[truncated]` : raw
    const chunks = this.memory.chunkText(clipped, 280, 40)
    if (chunks.length === 0) return 0
    await this.memory.addDocuments(chunks, `dataset:${filePath}`, signal)
    return chunks.length
  }
}

export type { RetrievedChunk }

const DATASET_TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonl', '.yaml', '.yml', '.toml',
  '.js', '.ts', '.tsx', '.jsx', '.py', '.rs', '.go', '.java', '.c', '.cpp',
  '.h', '.hpp', '.cs', '.rb', '.php', '.html', '.css', '.scss', '.sql',
  '.xml', '.csv', '.graphql', '.prisma', '.sh', '.zsh', '.bash', '.fish'
])

function isSupportedDatasetFile(filePath: string): boolean {
  const ext = extname(filePath).toLowerCase()
  if (DATASET_TEXT_EXTS.has(ext)) return true
  const base = basename(filePath).toLowerCase()
  return base === 'readme' || base === 'license'
}

async function collectTextFiles(root: string): Promise<string[]> {
  const out: string[] = []
  const stack = [root]
  while (stack.length > 0 && out.length < 500) {
    const current = stack.pop()!
    const entries = await readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'out' || entry.name === 'dist') continue
        stack.push(full)
      } else if (entry.isFile() && isSupportedDatasetFile(full)) {
        out.push(full)
      }
      if (out.length >= 500) break
    }
  }
  return out
}
