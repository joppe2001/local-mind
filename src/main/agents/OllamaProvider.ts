import { Ollama, ProgressResponse } from 'ollama'
import { load } from 'cheerio'
import { LLMProvider, LLMStreamChunk, LLMMessage } from './providers'
import { ToolDefinition } from '../tools/ToolRegistry'
import { v4 as uuidv4 } from 'uuid'
import { UsageLevel } from '../../shared/types'

const DEBUG_OLLAMA = process.env.LOCALMIND_DEBUG === '1'

function debugOllama(...args: unknown[]) {
  if (!DEBUG_OLLAMA) return
  console.log('[OllamaProvider]', ...args)
}

export class OllamaProviderWithModel implements LLMProvider {
  private client: Ollama
  private modelId: string
  private baseUrl: string
  private keepAlive: string
  private temperature: number
  private topP?: number
  private topK?: number
  private repeatPenalty?: number
  private seed?: number
  private usageLevel: UsageLevel

  constructor(
    modelId: string,
    baseUrl: string = 'http://localhost:11434',
    keepAlive: string = '5m',
    temperature: number = 0.7,
    topP?: number,
    topK?: number,
    repeatPenalty?: number,
    seed?: number,
    usageLevel: UsageLevel = 'medium'
  ) {
    this.client = new Ollama({ host: baseUrl })
    this.modelId = modelId
    this.baseUrl = baseUrl
    this.keepAlive = keepAlive
    this.temperature = temperature
    this.topP = topP
    this.topK = topK
    this.repeatPenalty = repeatPenalty
    this.seed = seed
    this.usageLevel = usageLevel
  }

  async listModels(): Promise<Array<{ name: string; sizeBytes: number; parameterSize?: string }>> {
    const dedupeByName = (models: Array<{ name: string; sizeBytes: number; parameterSize?: string }>) => {
      const byName = new Map<string, { name: string; sizeBytes: number; parameterSize?: string }>()
      for (const model of models) {
        const key = model.name.trim().toLowerCase()
        if (!key) continue
        const existing = byName.get(key)
        if (!existing || model.sizeBytes > existing.sizeBytes) {
          byName.set(key, {
            name: model.name.trim(),
            sizeBytes: Math.max(0, Math.floor(model.sizeBytes || 0)),
            parameterSize: normalizeParameterSize(model.parameterSize) ?? inferParameterSizeFromModelId(model.name)
          })
        } else if (!existing.parameterSize) {
          const inferred = normalizeParameterSize(model.parameterSize) ?? inferParameterSizeFromModelId(model.name)
          if (inferred) existing.parameterSize = inferred
        }
      }
      return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
    }

    try {
      const response = await this.client.list()
      let models = dedupeByName(
        response.models.map((m: any) => ({
          name: (m.name || m.model || '').trim(),
          sizeBytes: Number(m.size) || 0,
          parameterSize: m.details?.parameter_size
        }))
      )
      models = await this.fillMissingParameterSize(models)
      return models
    } catch {
      // Fallback for environments where ollama-js list() fails but /api/tags works.
      const res = await fetch(`${this.baseUrl}/api/tags`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json() as {
        models?: Array<{ name?: string; model?: string; size?: number; details?: { parameter_size?: string } }>
      }
      let models = dedupeByName(
        (data.models ?? []).map(m => ({
          name: (m.name || m.model || '').trim(),
          sizeBytes: Number(m.size) || 0,
          parameterSize: m.details?.parameter_size
        }))
      )
      models = await this.fillMissingParameterSize(models)
      return models
    }
  }

  /** Returns model names listed on https://ollama.com/library. */
  async listLibraryModels(): Promise<Array<{ name: string }>> {
    const res = await fetch('https://ollama.com/library')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const html = await res.text()
    const $ = load(html)
    const names = new Set<string>()

    $('a[href^="/library/"]').each((_, el) => {
      const href = $(el).attr('href') || ''
      const match = href.match(/^\/library\/([^/?#]+)$/)
      if (!match) return
      const modelName = decodeURIComponent(match[1]).trim()
      if (!modelName) return
      names.add(modelName)
    })

    return [...names]
      .sort((a, b) => a.localeCompare(b))
      .map(name => ({ name }))
  }

  /** Returns models currently loaded in Ollama memory (from /api/ps). */
  async listLoadedModels(): Promise<Array<{ name: string; sizeBytes: number; expiresAt: string }>> {
    const res = await fetch(`${this.baseUrl}/api/ps`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json() as { models?: any[] }
    return (data.models ?? []).map((m: any) => ({
      name: m.name ?? m.model ?? '',
      sizeBytes: m.size_vram ?? m.size ?? 0,
      expiresAt: m.expires_at ?? ''
    }))
  }

  /** Force-unload the model from Ollama memory immediately. */
  async unloadModel(): Promise<void> {
    // /api/generate with keep_alive: 0 (no prompt needed) is the documented way to evict a model
    const res = await fetch(`${this.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: this.modelId, keep_alive: 0 })
    })
    if (!res.ok) {
      const text = await res.text()
      throw new Error(text || `HTTP ${res.status}`)
    }
  }

  /** Pull model and emit aggregated download progress updates. */
  async pullModel(onProgress?: (progress: { status: string; completed: number; total: number }) => void): Promise<void> {
    const stream = await this.client.pull({ model: this.modelId, stream: true })
    const layers = new Map<string, { total: number; completed: number }>()
    let lastStatus = ''

    for await (const part of stream as AsyncIterable<ProgressResponse>) {
      const status = part.status ?? lastStatus
      lastStatus = status

      const digest = (part.digest || '').trim()
      if (digest) {
        const current = layers.get(digest) ?? { total: 0, completed: 0 }
        const nextTotal = Number(part.total) || 0
        const nextCompleted = Number(part.completed) || 0
        if (nextTotal > current.total) current.total = nextTotal
        if (nextCompleted > current.completed) current.completed = nextCompleted
        if (current.total > 0 && current.completed > current.total) {
          current.completed = current.total
        }
        layers.set(digest, current)
      }

      let total = 0
      let completed = 0
      for (const layer of layers.values()) {
        if (layer.total > 0) {
          total += layer.total
          completed += Math.min(layer.completed, layer.total)
        }
      }

      // Early pull phases can have no per-layer byte totals yet.
      if (total === 0) {
        total = Number(part.total) || 0
        completed = Math.min(Number(part.completed) || 0, total || Number(part.completed) || 0)
      }

      onProgress?.({
        status,
        completed,
        total
      })
    }
  }

  async streamTurn(
    systemPrompt: string,
    messages: LLMMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
    onChunk?: (chunk: LLMStreamChunk) => void
  ): Promise<LLMStreamChunk> {
    const ollamaMessages = [
      { role: 'system' as const, content: systemPrompt },
      ...messages.map(m => this.convertMessage(m))
    ]

    const ollamaTools = tools.map(t => ({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema
      }
    }))

    return this.doStream(ollamaMessages, ollamaTools, signal, onChunk)
  }

  private async doStream(
    ollamaMessages: any[],
    ollamaTools: any[],
    signal: AbortSignal | undefined,
    onChunk: ((chunk: LLMStreamChunk) => void) | undefined,
    skipTools = false,
    disableThink = false,
    usedEmptyFallback = false
  ): Promise<LLMStreamChunk> {
    try {
      debugOllama('chat:start', {
        model: this.modelId,
        usageLevel: this.usageLevel,
        disableThink,
        skipTools,
        messageCount: ollamaMessages.length,
        toolCount: ollamaTools.length
      })
      const samplingOptions: Record<string, unknown> = { temperature: this.temperature }
      if (this.topP !== undefined)          samplingOptions.top_p = this.topP
      if (this.topK !== undefined)          samplingOptions.top_k = this.topK
      if (this.repeatPenalty !== undefined) samplingOptions.repeat_penalty = this.repeatPenalty
      if (this.seed !== undefined)          samplingOptions.seed = this.seed

      const response = await this.client.chat({
        model: this.modelId,
        messages: ollamaMessages,
        tools: (!skipTools && ollamaTools.length > 0) ? ollamaTools : undefined,
        keep_alive: this.keepAlive,
        stream: true,
        ...(!disableThink && this.usageLevel !== 'medium' ? { think: this.usageLevel } : {}),
        options: samplingOptions
      } as any)

      let textChars = 0
      let thinkingChars = 0
      for await (const part of response) {
        if (signal?.aborted) break

        // Thinking models (Qwen3, DeepSeek-R1, etc.) put reasoning in a separate field
        const thinkingDelta = (part.message as any)?.thinking || ''
        if (thinkingDelta) {
          thinkingChars += thinkingDelta.length
          onChunk?.({ type: 'thinking_delta', delta: thinkingDelta })
        }

        const delta = part.message?.content || ''
        if (delta) {
          textChars += delta.length
          onChunk?.({ type: 'text_delta', delta })
        }

        // Tool calls arrive on the final chunk in Ollama
        if (part.done && part.message?.tool_calls?.length) {
          debugOllama('chat:done:tool_use', { textChars, thinkingChars, toolCalls: part.message.tool_calls.length })
          for (const tc of part.message.tool_calls) {
            const toolCall = {
              id: uuidv4(),
              name: tc.function.name,
              input: (tc.function.arguments || {}) as Record<string, unknown>
            }
            onChunk?.({ type: 'tool_call', toolCall })
          }
          return { type: 'done', finishReason: 'tool_use' }
        }

        if (part.done) {
          const isEmpty = textChars === 0 && thinkingChars === 0
          if (isEmpty) {
            debugOllama('chat:done:empty', { disableThink, skipTools, usedEmptyFallback })
            // Retry with safer profiles before accepting an empty response.
            if (!disableThink && this.usageLevel !== 'medium') {
              debugOllama('chat:empty_retry_without_think')
              return this.doStream(ollamaMessages, ollamaTools, signal, onChunk, skipTools, true, usedEmptyFallback)
            }
            if (!skipTools && ollamaTools.length > 0) {
              debugOllama('chat:empty_retry_without_tools')
              return this.doStream(ollamaMessages, ollamaTools, signal, onChunk, true, disableThink, usedEmptyFallback)
            }
            if (!usedEmptyFallback) {
              debugOllama('chat:empty_retry_non_stream_fallback')
              return this.tryNonStreamFallback(ollamaMessages, signal, onChunk)
            }
          }
          debugOllama('chat:done:stop', { textChars, thinkingChars })
          return { type: 'done', finishReason: 'stop' }
        }
      }

      debugOllama('chat:done:loop_exit', { aborted: !!signal?.aborted, textChars, thinkingChars })
      return { type: 'done', finishReason: signal?.aborted ? 'error' : 'stop' }
    } catch (err: any) {
      debugOllama('chat:error', { message: err?.message || String(err), disableThink, skipTools })
      // Some models don't support tool calling — retry as plain chat
      if (!skipTools && ollamaTools.length > 0 && isToolsNotSupportedError(err)) {
        debugOllama('chat:retry_without_tools')
        return this.doStream(ollamaMessages, ollamaTools, signal, onChunk, true, disableThink, usedEmptyFallback)
      }
      // Some models don't support think/effort controls — retry once without `think`.
      if (!disableThink && this.usageLevel !== 'medium' && isThinkNotSupportedError(err)) {
        debugOllama('chat:retry_without_think')
        return this.doStream(ollamaMessages, ollamaTools, signal, onChunk, skipTools, true, usedEmptyFallback)
      }
      throw err
    }
  }

  private async tryNonStreamFallback(
    ollamaMessages: any[],
    signal: AbortSignal | undefined,
    onChunk: ((chunk: LLMStreamChunk) => void) | undefined
  ): Promise<LLMStreamChunk> {
    const samplingOptions: Record<string, unknown> = { temperature: this.temperature }
    if (this.topP !== undefined)          samplingOptions.top_p = this.topP
    if (this.topK !== undefined)          samplingOptions.top_k = this.topK
    if (this.repeatPenalty !== undefined) samplingOptions.repeat_penalty = this.repeatPenalty
    if (this.seed !== undefined)          samplingOptions.seed = this.seed

    const res: any = await this.client.chat({
      model: this.modelId,
      messages: ollamaMessages,
      keep_alive: this.keepAlive,
      stream: false,
      options: samplingOptions
    } as any)

    if (signal?.aborted) {
      return { type: 'done', finishReason: 'error' }
    }

    const thinking = (res?.message as any)?.thinking || ''
    const text = res?.message?.content || ''
    if (thinking) onChunk?.({ type: 'thinking_delta', delta: thinking })
    if (text) onChunk?.({ type: 'text_delta', delta: text })
    debugOllama('chat:non_stream_fallback:done', { textChars: text.length, thinkingChars: thinking.length })
    return { type: 'done', finishReason: 'stop' }
  }

  private convertMessage(m: LLMMessage): any {
    if (typeof m.content === 'string') {
      return { role: m.role, content: m.content }
    }

    const blocks = m.content as any[]

    // Anthropic-style tool_result blocks → Ollama expects role:'tool' with plain string content
    if (blocks.some((b: any) => b.type === 'tool_result')) {
      return {
        role: 'tool',
        content: blocks
          .filter((b: any) => b.type === 'tool_result')
          .map((b: any) => b.content || '')
          .join('\n')
      }
    }

    // Anthropic-style tool_use blocks → Ollama expects tool_calls on the assistant message
    if (blocks.some((b: any) => b.type === 'tool_use')) {
      const text = blocks
        .filter((b: any) => b.type === 'text')
        .map((b: any) => b.text || '')
        .join('')
      const tool_calls = blocks
        .filter((b: any) => b.type === 'tool_use')
        .map((b: any) => ({
          function: { name: b.name, arguments: b.input || {} }
        }))
      return { role: 'assistant', content: text, tool_calls }
    }

    // Image blocks — Ollama expects images: string[] alongside text content
    if (blocks.some((b: any) => b.type === 'image')) {
      const images = blocks
        .filter((b: any) => b.type === 'image')
        .map((b: any) => b.imageData as string)
      const text = blocks
        .filter((b: any) => b.type === 'text')
        .map((b: any) => b.text || '')
        .join('\n')
      return { role: m.role, content: text, images }
    }

    // Generic fallback
    const text = blocks
      .map((b: any) => b.text || b.content || '')
      .filter(Boolean)
      .join('\n')
    return { role: m.role, content: text }
  }

  private async fillMissingParameterSize(
    models: Array<{ name: string; sizeBytes: number; parameterSize?: string }>
  ): Promise<Array<{ name: string; sizeBytes: number; parameterSize?: string }>> {
    const missing = models.filter(m => !m.parameterSize)
    if (missing.length === 0) return models

    await Promise.all(
      missing.slice(0, 12).map(async (model) => {
        try {
          const showRes: any = await this.client.show({ model: model.name } as any)
          const fromDetails = normalizeParameterSize(showRes?.details?.parameter_size)
          const fromModelInfo = normalizeParameterSize(
            showRes?.modelinfo?.['general.parameter_count'] ||
            showRes?.model_info?.['general.parameter_count']
          )
          model.parameterSize = fromDetails || fromModelInfo || inferParameterSizeFromModelId(model.name)
        } catch {
          model.parameterSize = inferParameterSizeFromModelId(model.name)
        }
      })
    )

    return models
  }
}

function normalizeParameterSize(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const input = raw.trim().toLowerCase()
  if (!input) return undefined
  const match = input.match(/^(\d+(?:\.\d+)?)\s*([bmk])\b/)
  if (!match) return input
  const value = Number(match[1])
  if (!Number.isFinite(value)) return undefined
  const unit = match[2]
  if (unit === 'b') return `${trimTrailingZeros(value)}b`
  if (unit === 'm') return `${trimTrailingZeros(value / 1000)}b`
  if (unit === 'k') return `${trimTrailingZeros(value / 1000000)}b`
  return input
}

function trimTrailingZeros(value: number): string {
  return value.toFixed(2).replace(/\.?0+$/, '')
}

function inferParameterSizeFromModelId(modelId: string): string | undefined {
  if (!modelId) return undefined
  const text = modelId.toLowerCase().trim()
  const candidate = (text.split(':')[1] || text).replace(/[_-]/g, ' ')

  // Typical tags: 3b, 7b, 8b-instruct, 70b, 405b, 135m, etc.
  const bMatch = candidate.match(/\b(\d+(?:\.\d+)?)\s*b\b/)
  if (bMatch) {
    const value = Number(bMatch[1])
    if (Number.isFinite(value)) return `${trimTrailingZeros(value)}b`
  }

  const mMatch = candidate.match(/\b(\d+(?:\.\d+)?)\s*m\b/)
  if (mMatch) {
    const value = Number(mMatch[1])
    if (Number.isFinite(value)) return `${trimTrailingZeros(value / 1000)}b`
  }

  const kMatch = candidate.match(/\b(\d+(?:\.\d+)?)\s*k\b/)
  if (kMatch) {
    const value = Number(kMatch[1])
    if (Number.isFinite(value)) return `${trimTrailingZeros(value / 1000000)}b`
  }

  return undefined
}

function isToolsNotSupportedError(err: any): boolean {
  const msg: string = (err?.message || err?.toString() || '').toLowerCase()
  return (
    msg.includes('does not support tools') ||
    msg.includes('tool') && msg.includes('not support') ||
    msg.includes('tool_use') && msg.includes('not support') ||
    msg.includes('does not support functions') ||
    msg.includes('unknown field') && msg.includes('tool')
  )
}

function isThinkNotSupportedError(err: any): boolean {
  const msg: string = (err?.message || err?.toString() || '').toLowerCase()
  return (
    msg.includes('unknown field') && msg.includes('think') ||
    msg.includes('does not support') && msg.includes('think') ||
    msg.includes('invalid') && msg.includes('think')
  )
}
