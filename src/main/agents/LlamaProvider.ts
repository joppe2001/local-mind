// node-llama-cpp is loaded at runtime only — no static import — so that Vite/Rollup
// never statically analyzes it.  node-llama-cpp ships optional platform-specific
// binary packages (@node-llama-cpp/mac-x64, win-x64, etc.) and only the current
// platform's package is installed; static analysis causes build failures when Rollup
// tries to resolve the non-installed platform variants.
import { v4 as uuidv4 } from 'uuid'
import { LLMProvider, LLMStreamChunk, LLMMessage } from './providers'
import { ToolDefinition } from '../tools/ToolRegistry'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _llamaModule: any = null

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getLlamaCppModule(): Promise<any> {
  if (!_llamaModule) {
    // The Function constructor creates a dynamic import that is completely opaque
    // to static bundlers — neither Rollup nor Vite will try to resolve it.
    // eslint-disable-next-line no-new-func
    _llamaModule = await (new Function('m', 'return import(m)'))('node-llama-cpp')
  }
  return _llamaModule
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyModel = any

interface CachedModel {
  llama: AnyModel
  model: AnyModel
}

const modelCache = new Map<string, Promise<CachedModel>>()

async function getOrLoadModel(modelPath: string): Promise<CachedModel> {
  if (!modelCache.has(modelPath)) {
    const promise = (async () => {
      const { getLlama } = await getLlamaCppModule()
      const llama = await getLlama()
      const model = await llama.loadModel({ modelPath })
      return { llama, model }
    })()
    modelCache.set(modelPath, promise)
    promise.catch(() => modelCache.delete(modelPath))
  }
  return modelCache.get(modelPath)!
}

export async function unloadLlamaModel(modelPath: string): Promise<void> {
  const entry = modelCache.get(modelPath)
  if (entry) {
    modelCache.delete(modelPath)
    const { model } = await entry
    await model.dispose()
  }
}

export function listLoadedLlamaModels(): string[] {
  return [...modelCache.keys()]
}

type ToolExecutor = (name: string, input: Record<string, unknown>, signal?: AbortSignal) => Promise<string>

export class LlamaProvider implements LLMProvider {
  private toolExecutor: ToolExecutor | null = null

  constructor(
    private modelPath: string,
    private temperature: number,
    private maxTokens: number,
    private topP?: number,
    private topK?: number,
    private repeatPenalty?: number,
    private seed?: number,
    private contextSize?: number
  ) {}

  setToolExecutor(executor: ToolExecutor): void {
    this.toolExecutor = executor
  }

  async streamTurn(
    systemPrompt: string,
    messages: LLMMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
    onChunk?: (chunk: LLMStreamChunk) => void
  ): Promise<LLMStreamChunk> {
    const { LlamaChatSession, defineChatSessionFunction } = await getLlamaCppModule()
    const { model } = await getOrLoadModel(this.modelPath)
    const context = await model.createContext(
      this.contextSize ? { contextSize: this.contextSize } : undefined
    )

    try {
      // Many GGUF models ship with Jinja templates that use features node-llama-cpp's
      // Jinja engine doesn't yet support (e.g. `length` on undefined). node-llama-cpp
      // catches this internally and falls back to auto-detecting the correct chat wrapper,
      // so the session always works — the log line is just noise. Suppress it here.
      const _warn = console.warn
      const _error = console.error
      const jinjaFilter = (s: unknown) => String(s).includes('Jinja template')
      console.warn  = (...a: unknown[]) => { if (!jinjaFilter(a[0])) _warn.apply(console, a) }
      console.error = (...a: unknown[]) => { if (!jinjaFilter(a[0])) _error.apply(console, a) }
      const session = new LlamaChatSession({
        contextSequence: context.getSequence(),
        systemPrompt,
        autoDisposeSequence: true
      })
      console.warn  = _warn
      console.error = _error

      // Replay prior conversation turns
      const priorMessages = messages.slice(0, -1)
      if (priorMessages.length > 0) {
        const history = buildChatHistory(priorMessages)
        if (history.length > 0) session.setChatHistory(history)
      }

      const lastMsg = messages[messages.length - 1]
      const userText = msgToText(lastMsg)

      // Build function map when tools are enabled and we have an executor
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let functions: Record<string, any> | undefined
      if (tools.length > 0 && this.toolExecutor) {
        functions = {}
        for (const tool of tools) {
          const toolName = tool.name
          const executor = this.toolExecutor
          functions[toolName] = defineChatSessionFunction({
            description: tool.description,
            params: tool.inputSchema,
            async handler(params: Record<string, unknown>) {
              if (signal?.aborted) return 'Aborted'

              const toolCallId = uuidv4()
              onChunk?.({
                type: 'tool_call_start',
                toolCall: { id: toolCallId, name: toolName, input: params }
              })

              try {
                const output = await executor(toolName, params, signal)
                onChunk?.({ type: 'tool_call_end', toolCallId, toolName, output, isError: false })
                return output
              } catch (err: unknown) {
                const msg = err instanceof Error ? err.message : String(err)
                onChunk?.({ type: 'tool_call_end', toolCallId, toolName, output: msg, isError: true })
                return `Error: ${msg}`
              }
            }
          })
        }
      }

      const promptOptions: Record<string, unknown> = {
        temperature: this.temperature,
        maxTokens: this.maxTokens > 0 ? this.maxTokens : undefined,
        onTextChunk(chunk: string) {
          if (signal?.aborted) return
          onChunk?.({ type: 'text_delta', delta: chunk })
        },
        functions,
        signal
      }
      if (this.topP !== undefined)          promptOptions.topP = this.topP
      if (this.topK !== undefined)          promptOptions.topK = this.topK
      if (this.repeatPenalty !== undefined) promptOptions.repeatPenalty = this.repeatPenalty
      if (this.seed !== undefined)          promptOptions.seed = this.seed

      await session.prompt(userText, promptOptions)

      return { type: 'done', finishReason: 'stop' }
    } finally {
      await context.dispose()
    }
  }
}

function msgToText(msg: LLMMessage): string {
  if (typeof msg.content === 'string') return msg.content
  return (msg.content as any[])
    .filter(b => b.type === 'text')
    .map(b => b.text || '')
    .join('')
}

function buildChatHistory(messages: LLMMessage[]): any[] {
  const history: any[] = []
  for (const msg of messages) {
    if (msg.role === 'user') {
      const text = msgToText(msg)
      if (text) history.push({ type: 'user', text })
    } else if (msg.role === 'assistant') {
      const text = msgToText(msg)
      if (text) history.push({ type: 'model', response: [text] })
    }
    // tool_result messages: skipped — node-llama-cpp manages tool results internally
  }
  return history
}
