import { BrowserWindow } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import { Agent, Message, AssistantMessage, ToolCall, Conversation, StreamEvent, ToolName, Memory, FileAttachment, UserMessage, UsageLevel } from '../../shared/types'
import { IPC } from '../../shared/types'
import { AppStore } from '../store/AppStore'
import { ToolRegistry } from '../tools/ToolRegistry'
import { OllamaProviderWithModel } from './OllamaProvider'
import { AnthropicProvider } from './AnthropicProvider'
import { LlamaProvider } from './LlamaProvider'
import { LLMProvider, LLMMessage, LLMContentBlock } from './providers'
import { RAGPipeline, RAGRefinement } from '../rag/pipeline'

const MAX_ITERATIONS = 20
const DEBUG_RUN = process.env.LOCALMIND_DEBUG === '1'

function debugRun(...args: unknown[]) {
  if (!DEBUG_RUN) return
  console.log('[AgentRunner]', ...args)
}

export class AgentRunner {
  private toolRegistry: ToolRegistry
  private abortControllers: Map<string, AbortController> = new Map()
  private ragDatasetFingerprintByAgent: Map<string, string> = new Map()

  constructor() {
    this.toolRegistry = new ToolRegistry()
  }

  abort(conversationId: string): void {
    this.abortControllers.get(conversationId)?.abort()
    this.abortControllers.delete(conversationId)
  }

  async run(
    window: BrowserWindow,
    conversationId: string,
    agent: Agent,
    userMessage: string,
    attachments?: FileAttachment[],
    usageLevel: UsageLevel = 'medium'
  ): Promise<void> {
    const controller = new AbortController()
    this.abortControllers.set(conversationId, controller)
    const { signal } = controller
    let conversationForError: Conversation | null = null

    const pushEvent = (event: StreamEvent) => {
      if (!window.isDestroyed()) {
        window.webContents.send(IPC.STREAM_EVENT, event)
      }
    }

    try {
      debugRun('run:start', { conversationId, agentId: agent.id, provider: agent.modelConfig.provider, model: agent.modelConfig.modelId, usageLevel })
      const settings = await AppStore.getSettings()
      const conversations = await AppStore.getConversations()
      let conversation = conversations.find(c => c.id === conversationId)

      if (!conversation) {
        throw new Error(`Conversation ${conversationId} not found`)
      }
      conversationForError = conversation

      // Add user message
      const userMsg: UserMessage = {
        id: uuidv4(),
        role: 'user',
        content: userMessage,
        attachments: attachments?.length ? attachments : undefined,
        timestamp: Date.now()
      }
      conversation.messages.push(userMsg)
      conversation.updatedAt = Date.now()

      // Auto-title from first message (word-boundary aware)
      if (conversation.messages.filter(m => m.role === 'user').length === 1) {
        conversation.title = wordTruncate(userMessage, 60)
      }

      await this.saveConversation(conversation)

      // Build provider
      const provider = this.buildProvider(
        agent,
        settings.anthropicApiKey,
        settings.ollamaBaseUrl,
        settings.ollamaKeepAlive ?? '5m',
        usageLevel
      )

      // Memory: load + inject into system prompt + add remember tool
      let effectiveSystemPrompt = agent.systemPrompt
      let toolDefs = this.toolRegistry.getDefinitions(agent.enabledTools as ToolName[])
      const webGrounding = this.getWebGroundingPlan(userMessage)
      const bypassRagCache = webGrounding.force
      const forceVisibleWebSearch =
        webGrounding.reason === 'explicit_request' &&
        webGrounding.force &&
        agent.enabledTools.includes('web_search')
      const rag = agent.ragEnabled === false
        ? null
        : new RAGPipeline({
          baseUrl: settings.ollamaBaseUrl,
          chatModel: agent.modelConfig.provider === 'ollama' ? agent.modelConfig.modelId : 'llama3.2:latest',
          webSearchFn: agent.enabledTools.includes('web_search')
            ? (query, sig) => this.toolRegistry.execute('web_search', { query }, sig)
            : undefined,
          debug: DEBUG_RUN,
          // Forced web-grounded requests must not short-circuit from semantic cache.
          enableCache: !bypassRagCache,
          enableCompression: true,
          enableChainRetrieval: true
        })

      let ragUsedWeb = false
      let ragPrepared = false
      if (rag) {
        try {
          await this.ensureAgentRagDatasetsIndexed(agent, rag, signal)
          const ragPrep = await rag.prepare({
            query: userMessage,
            history: conversation.messages.slice(0, -1),
            // Explicit web-search requests should be visible as tool calls in chat;
            // keep RAG retrieval local-only in that case and run forced visible search below.
            useWeb: webGrounding.force && agent.enabledTools.includes('web_search') && !forceVisibleWebSearch,
            signal
          })
          ragPrepared = true
          ragUsedWeb = ragPrep.usedWeb

          if (ragPrep.cacheHit) {
            const cachedMsgId = uuidv4()
            const cachedAssistant: AssistantMessage = {
              id: cachedMsgId,
              role: 'assistant',
              content: ragPrep.cacheHit,
              toolCalls: [],
              isStreaming: false,
              timestamp: Date.now()
            }
            conversation.messages.push(cachedAssistant)
            conversation.updatedAt = Date.now()
            await this.saveConversation(conversation)
            pushEvent({
              type: 'text_delta',
              conversationId,
              messageId: cachedMsgId,
              delta: ragPrep.cacheHit
            })
            pushEvent({ type: 'turn_end', conversationId, messageId: cachedMsgId })
            debugRun('rag:cache_hit', { conversationId })
            return
          }

          if (ragPrep.context) {
            effectiveSystemPrompt = rag.buildContextInjection(
              effectiveSystemPrompt,
              userMessage,
              conversation.messages.slice(0, -1),
              ragPrep.context
            )
            debugRun('rag:context_injected', {
              conversationId,
              retrievedCount: ragPrep.retrievedCount,
              expandedQueries: ragPrep.expandedQueries
            })
          }
        } catch (err: any) {
          debugRun('rag:prepare_failed', { message: err?.message || String(err) })
        }
      }

      if (webGrounding.force && agent.enabledTools.includes('web_search') && (!ragUsedWeb || forceVisibleWebSearch)) {
        const rewrittenQuery = await this.rewriteWebSearchQueryWithModel(
          provider,
          userMessage,
          webGrounding.query,
          signal
        )
        const searchQuery = this.finalizeWebSearchQuery(rewrittenQuery ?? webGrounding.query, userMessage)
        const groundingResult = await this.runForcedWebGrounding({
          conversation,
          conversationId,
          query: searchQuery,
          signal,
          pushEvent,
          allowWebFetch: agent.enabledTools.includes('web_fetch') && this.shouldFetchWebPagesForGrounding(userMessage)
        })
        if (groundingResult.searchSucceeded) {
          effectiveSystemPrompt += `\n\n[Web grounding]
Web search results were already retrieved for this request.
Use those results for time-sensitive/factual claims and cite sources inline as [1], [2], etc.
If the results are incomplete or conflicting, say that explicitly.
Fetched pages: ${groundingResult.fetchCount}
[/Web grounding]`
        } else {
          effectiveSystemPrompt += '\n\n[Web grounding]\nWeb search was attempted but failed. Do not pretend you browsed. Be explicit about uncertainty.\n[/Web grounding]'
        }
        debugRun('web:forced', {
          reason: webGrounding.reason,
          baseQuery: webGrounding.query,
          query: searchQuery,
          usedModelRewrite: !!rewrittenQuery,
          forceVisibleWebSearch,
          ragPrepared,
          searchSucceeded: groundingResult.searchSucceeded,
          fetchCount: groundingResult.fetchCount
        })
      } else if (webGrounding.force && !agent.enabledTools.includes('web_search')) {
        effectiveSystemPrompt += '\n\n[Tool availability]\nThe user explicitly requested web search, but this agent does not have the web_search tool enabled. Do not claim to have searched the web. State this limitation clearly and ask to enable web_search.\n[/Tool availability]'
        debugRun('web:requested_but_tool_disabled', { reason: webGrounding.reason, query: webGrounding.query })
      }

      if (agent.memoryEnabled) {
        const memories = await AppStore.getMemories()
        const agentMemories = memories.filter(m => m.agentId === agent.id)
        if (agentMemories.length > 0) {
          const memoryBlock = agentMemories.map(m => `- ${m.content}`).join('\n')
          effectiveSystemPrompt = `[Memories about the user]\n${memoryBlock}\n[End memories]\n\n${agent.systemPrompt}`
        }
        // Inject the remember tool definition
        toolDefs = [
          ...toolDefs,
          {
            name: 'remember' as ToolName,
            description: 'Save an important fact about the user to remember in future conversations. Use proactively when the user shares preferences, goals, facts about themselves, or context you should retain.',
            inputSchema: {
              type: 'object' as const,
              properties: { content: { type: 'string', description: 'The fact to remember, written as a short declarative sentence.' } },
              required: ['content']
            }
          }
        ]
      }

      // For GGUF models, tool execution happens inside the provider (node-llama-cpp manages
      // the function-calling loop). Inject the tool executor so it can run tools directly.
      if (provider instanceof LlamaProvider) {
        provider.setToolExecutor((name, input, sig) =>
          this.toolRegistry.execute(name as ToolName, input, sig)
        )
      }

      // ReAct loop
      const toolCallCache = new Map<string, string>() // signature → output
      let iterations = 0
      while (iterations < MAX_ITERATIONS && !signal.aborted) {
        iterations++
        debugRun('turn:start', { conversationId, iteration: iterations })

        const assistantMsgId = uuidv4()
        const assistantMsg: AssistantMessage = {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          toolCalls: [],
          isStreaming: true,
          timestamp: Date.now()
        }
        conversation.messages.push(assistantMsg)

        const llmMessages = this.buildLLMMessages(conversation.messages.slice(0, -1))
        const pendingToolCalls: ToolCall[] = []
        // Llama tool results collected during streaming (already executed by the provider)
        const llamaToolResults: Array<{ toolCall: ToolCall; output: string; isError: boolean }> = []
        let suppressLeakedToolJsonText = false

        const result = await provider.streamTurn(
          effectiveSystemPrompt,
          llmMessages,
          toolDefs,
          signal,
          (chunk) => {
            if (DEBUG_RUN) {
              if (chunk.type === 'text_delta') debugRun('chunk:text_delta', { len: chunk.delta?.length ?? 0 })
              else if (chunk.type === 'thinking_delta') debugRun('chunk:thinking_delta', { len: chunk.delta?.length ?? 0 })
              else if (chunk.type === 'tool_call') debugRun('chunk:tool_call', { name: chunk.toolCall?.name })
              else if (chunk.type === 'tool_call_start') debugRun('chunk:tool_call_start', { name: chunk.toolCall?.name })
              else if (chunk.type === 'tool_call_end') debugRun('chunk:tool_call_end', { toolCallId: chunk.toolCallId, isError: chunk.isError })
            }
            if (chunk.type === 'thinking_delta' && chunk.delta) {
              assistantMsg.thinking = (assistantMsg.thinking || '') + chunk.delta
              pushEvent({
                type: 'thinking_delta',
                conversationId,
                messageId: assistantMsgId,
                delta: chunk.delta
              })
            } else if (chunk.type === 'text_delta' && chunk.delta) {
              assistantMsg.content += chunk.delta
              if (!suppressLeakedToolJsonText) {
                const tail = assistantMsg.content.slice(-500)
                if (this.containsTextualToolCallMarker(tail)) {
                  suppressLeakedToolJsonText = true
                } else {
                  pushEvent({
                    type: 'text_delta',
                    conversationId,
                    messageId: assistantMsgId,
                    delta: chunk.delta
                  })
                }
              }
            } else if (chunk.type === 'tool_call' && chunk.toolCall) {
              // Ollama / Anthropic path — tool will be executed by AgentRunner after the stream
              const toolCall: ToolCall = {
                id: chunk.toolCall.id,
                name: chunk.toolCall.name as ToolName,
                input: chunk.toolCall.input,
                status: 'running',
                startedAt: Date.now()
              }
              pendingToolCalls.push(toolCall)
              assistantMsg.toolCalls.push(toolCall)
              pushEvent({ type: 'tool_call_start', conversationId, messageId: assistantMsgId, toolCall })
            } else if (chunk.type === 'tool_call_start' && chunk.toolCall) {
              // LlamaProvider path — tool is currently executing inside the provider
              const toolCall: ToolCall = {
                id: chunk.toolCall.id,
                name: chunk.toolCall.name as ToolName,
                input: chunk.toolCall.input,
                status: 'running',
                startedAt: Date.now()
              }
              assistantMsg.toolCalls.push(toolCall)
              pushEvent({ type: 'tool_call_start', conversationId, messageId: assistantMsgId, toolCall })
            } else if (chunk.type === 'tool_call_end' && chunk.toolCallId) {
              // LlamaProvider path — tool execution finished, update in-memory state
              const tc = assistantMsg.toolCalls.find(t => t.id === chunk.toolCallId)
              if (tc) {
                tc.status = chunk.isError ? 'error' : 'done'
                tc.output = chunk.output
                tc.endedAt = Date.now()
                llamaToolResults.push({ toolCall: tc, output: chunk.output ?? '', isError: !!chunk.isError })
              }
              pushEvent({
                type: 'tool_call_end',
                conversationId,
                toolCallId: chunk.toolCallId,
                output: chunk.output ?? '',
                isError: !!chunk.isError
              })
            }
          }
        )

        // Persist tool_result messages for any tools executed inside LlamaProvider
        for (const { toolCall, output, isError } of llamaToolResults) {
          conversation.messages.push({
            id: uuidv4(),
            role: 'tool_result',
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            content: output,
            isError,
            timestamp: Date.now()
          })
        }

        assistantMsg.isStreaming = false

        // Fallback: some models output tool-call JSON as plain text instead of
        // emitting structured tool_call chunks. Convert those into real tool calls.
        const textualCalls = this.extractTextualToolCalls(assistantMsg.content, agent.enabledTools as ToolName[])
        if (textualCalls.length > 0) {
          const existing = new Set(pendingToolCalls.map(tc => `${tc.name}:${JSON.stringify(tc.input)}`))
          let added = 0
          for (const call of textualCalls) {
            const sig = `${call.name}:${JSON.stringify(call.input)}`
            if (existing.has(sig)) continue
            existing.add(sig)
            const toolCall: ToolCall = {
              id: uuidv4(),
              name: call.name,
              input: call.input,
              status: 'running',
              startedAt: Date.now()
            }
            pendingToolCalls.push(toolCall)
            assistantMsg.toolCalls.push(toolCall)
            pushEvent({ type: 'tool_call_start', conversationId, messageId: assistantMsgId, toolCall })
            added += 1
          }

          // Remove leaked tool JSON from assistant text once we've captured it.
          assistantMsg.content = this.stripToolCallJsonFromContent(assistantMsg.content)

          debugRun('tool:fallback_from_text', {
            conversationId,
            iteration: iterations,
            parsed: textualCalls.length,
            added,
            names: textualCalls.map(c => c.name)
          })
        }

        // Surface a visible message when the model returns an empty turn.
        if (!assistantMsg.content.trim() && assistantMsg.toolCalls.length === 0) {
          const hasThinking = !!assistantMsg.thinking?.trim()
          assistantMsg.content = hasThinking
            ? '⚠️ Model returned no final answer text (thinking trace captured above).'
            : '⚠️ Model returned an empty response.'
          debugRun('turn:empty_response', { conversationId, iteration: iterations, hasThinking })
        }

        debugRun('turn:result', {
          conversationId,
          iteration: iterations,
          finishReason: result.finishReason,
          textLen: assistantMsg.content.length,
          thinkingLen: assistantMsg.thinking?.length ?? 0,
          toolCalls: pendingToolCalls.length
        })
        await this.saveConversation(conversation)

        if (pendingToolCalls.length === 0) {
          pushEvent({ type: 'turn_end', conversationId, messageId: assistantMsgId })

          let finalResponseText = assistantMsg.content
          if (rag) {
            try {
              const refinement = await rag.maybeBuildRefinement(userMessage, assistantMsg.content, signal)
              if (refinement) {
                debugRun('rag:uncertainty_refine', {
                  uncertainty: refinement.uncertainty,
                  followupQuery: refinement.followupQuery
                })
                const refined = await this.runRefinementPass({
                  conversation,
                  conversationId,
                  provider,
                  effectiveSystemPrompt,
                  refinement,
                  signal,
                  pushEvent
                })
                if (refined) finalResponseText = refined
              }
            } catch (err: any) {
              debugRun('rag:refine_failed', { message: err?.message || String(err) })
            }

            try {
              if (!bypassRagCache) {
                await rag.storeResponse(userMessage, finalResponseText, signal)
              }
              void rag.ingestText(finalResponseText, `assistant:${agent.id}`, signal)
            } catch (err: any) {
              debugRun('rag:cache_store_failed', { message: err?.message || String(err) })
            }
          }
          break
        }

        // Execute tools
        for (const toolCall of pendingToolCalls) {
          if (signal.aborted) break

          let output = ''
          let isError = false

          // Special handling: remember tool saves to persistent memory store
          if (toolCall.name === 'remember' && agent.memoryEnabled) {
            const content = String(toolCall.input.content ?? '').trim()
            if (content) {
              const newMemory: Memory = { id: uuidv4(), agentId: agent.id, content, createdAt: Date.now() }
              const allMemories = await AppStore.getMemories()
              await AppStore.setMemories([...allMemories, newMemory])
              // Notify renderer so MemoryPanel updates live
              if (!window.isDestroyed()) {
                window.webContents.send(IPC.MEMORY_UPDATED, newMemory)
              }
            }
            output = 'Remembered.'
            toolCall.status = 'done'
            toolCall.output = output
          }

          // Deduplicate: if exact same tool+input was already run, reuse cached output
          const callSignature = `${toolCall.name}:${JSON.stringify(toolCall.input)}`
          const cached = toolCallCache.get(callSignature)
          if (cached !== undefined && toolCall.name !== 'remember') {
            output = `[already retrieved]\n${cached}`
            toolCall.status = 'done'
            toolCall.output = output
          } else if (toolCall.name !== 'remember') {
            try {
              output = await this.toolRegistry.execute(toolCall.name, toolCall.input, signal)
              toolCall.status = 'done'
              toolCall.output = output
              toolCallCache.set(callSignature, output)
            } catch (err: any) {
              isError = true
              output = err.message || String(err)
              toolCall.status = 'error'
              toolCall.error = output
            }
          }

          toolCall.endedAt = Date.now()

          pushEvent({
            type: 'tool_call_end',
            conversationId,
            toolCallId: toolCall.id,
            output,
            isError
          })

          // Add tool result message to conversation
          const toolResultMsg: Message = {
            id: uuidv4(),
            role: 'tool_result',
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            content: output,
            isError,
            timestamp: Date.now()
          }
          conversation.messages.push(toolResultMsg)
          if (rag && !isError && output.trim()) {
            void rag.ingestText(output, `tool:${toolCall.name}`, signal)
          }
        }

        await this.saveConversation(conversation)
        pushEvent({ type: 'turn_end', conversationId, messageId: assistantMsg.id })
      }

      // Notify when the agent hit the iteration cap
      if (iterations >= MAX_ITERATIONS && !signal.aborted) {
        debugRun('run:max_iterations', { conversationId, iterations })
        pushEvent({
          type: 'error',
          conversationId,
          error: `Agent reached the maximum of ${MAX_ITERATIONS} tool-use iterations and stopped automatically. You can continue by sending another message.`
        })
      }
    } catch (err: any) {
      if (err.message !== 'Aborted') {
        const errorText = err.message || String(err)
        debugRun('run:error', { conversationId, error: errorText, stack: err?.stack })
        pushEvent({ type: 'error', conversationId, error: errorText })

        // Persist visible error into the conversation so renderer reload does not hide failures.
        if (conversationForError) {
          let surfaced = false
          for (let i = conversationForError.messages.length - 1; i >= 0; i--) {
            const msg = conversationForError.messages[i]
            if (msg.role === 'assistant' && (msg as AssistantMessage).isStreaming) {
              const assistant = msg as AssistantMessage
              assistant.isStreaming = false
              if (!assistant.content) assistant.content = `⚠️ ${errorText}`
              surfaced = true
              break
            }
          }
          if (!surfaced) {
            conversationForError.messages.push({
              id: uuidv4(),
              role: 'assistant',
              content: `⚠️ ${errorText}`,
              toolCalls: [],
              isStreaming: false,
              timestamp: Date.now()
            })
          }
          conversationForError.updatedAt = Date.now()
          await this.saveConversation(conversationForError)
        }
      }
    } finally {
      debugRun('run:end', { conversationId })
      this.abortControllers.delete(conversationId)
    }
  }

  private buildProvider(
    agent: Agent,
    apiKey: string,
    ollamaUrl: string,
    ollamaKeepAlive: string,
    usageLevel: UsageLevel = 'medium'
  ): LLMProvider {
    const { provider, modelId, modelPath, temperature, maxTokens, topP, topK, repeatPenalty, seed, contextSize } = agent.modelConfig
    if (provider === 'anthropic') {
      if (!apiKey) throw new Error('Anthropic API key not configured. Set it in Settings.')
      return new AnthropicProvider(apiKey, modelId, temperature, maxTokens, topP)
    }
    if (provider === 'llama') {
      if (!modelPath) throw new Error('No GGUF file path configured. Edit the agent and select a model file.')
      return new LlamaProvider(modelPath, temperature, maxTokens, topP, topK, repeatPenalty, seed, contextSize)
    }
    return new OllamaProviderWithModel(
      modelId,
      ollamaUrl,
      ollamaKeepAlive,
      temperature,
      topP,
      topK,
      repeatPenalty,
      seed,
      usageLevel
    )
  }

  private buildLLMMessages(messages: Message[]): LLMMessage[] {
    const result: LLMMessage[] = []

    for (const msg of messages) {
      if (msg.role === 'user') {
        const uMsg = msg as UserMessage
        if (uMsg.attachments?.length) {
          const blocks: LLMContentBlock[] = []
          for (const att of uMsg.attachments) {
            if (att.type === 'image') {
              blocks.push({ type: 'image', mimeType: att.mimeType, imageData: att.data })
            } else {
              blocks.push({ type: 'text', text: `[Attached file: ${att.name}]\n${att.data}` })
            }
          }
          if (uMsg.content) blocks.push({ type: 'text', text: uMsg.content })
          result.push({ role: 'user', content: blocks })
        } else {
          result.push({ role: 'user', content: msg.content })
        }
      } else if (msg.role === 'assistant') {
        const aMsg = msg as AssistantMessage
        if (aMsg.toolCalls.length > 0) {
          const blocks: LLMContentBlock[] = []
          if (aMsg.content) blocks.push({ type: 'text', text: aMsg.content })
          for (const tc of aMsg.toolCalls) {
            blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.input })
          }
          result.push({ role: 'assistant', content: blocks })
        } else {
          result.push({ role: 'assistant', content: aMsg.content })
        }
      } else if (msg.role === 'tool_result') {
        const trMsg = msg as any
        // Find the preceding assistant message and group tool results
        const lastMsg = result[result.length - 1]
        if (lastMsg?.role === 'user' && Array.isArray(lastMsg.content)) {
          (lastMsg.content as LLMContentBlock[]).push({
            type: 'tool_result',
            id: trMsg.toolCallId,
            content: trMsg.content
          })
        } else {
          result.push({
            role: 'user',
            content: [{
              type: 'tool_result',
              id: trMsg.toolCallId,
              content: trMsg.content
            }]
          })
        }
      }
    }

    return result
  }

  private async runRefinementPass(params: {
    conversation: Conversation
    conversationId: string
    provider: LLMProvider
    effectiveSystemPrompt: string
    refinement: RAGRefinement
    signal: AbortSignal
    pushEvent: (event: StreamEvent) => void
  }): Promise<string | null> {
    const { conversation, conversationId, provider, effectiveSystemPrompt, refinement, signal, pushEvent } = params

    const assistantMsgId = uuidv4()
    const assistantMsg: AssistantMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      toolCalls: [],
      isStreaming: true,
      timestamp: Date.now()
    }
    conversation.messages.push(assistantMsg)
    await this.saveConversation(conversation)

    const llmMessages = this.buildLLMMessages(conversation.messages.slice(0, -1))
    llmMessages.push({ role: 'user', content: refinement.refinementPrompt })

    await provider.streamTurn(
      effectiveSystemPrompt,
      llmMessages,
      [],
      signal,
      (chunk) => {
        if (chunk.type === 'thinking_delta' && chunk.delta) {
          assistantMsg.thinking = (assistantMsg.thinking || '') + chunk.delta
          pushEvent({
            type: 'thinking_delta',
            conversationId,
            messageId: assistantMsgId,
            delta: chunk.delta
          })
        } else if (chunk.type === 'text_delta' && chunk.delta) {
          assistantMsg.content += chunk.delta
          pushEvent({
            type: 'text_delta',
            conversationId,
            messageId: assistantMsgId,
            delta: chunk.delta
          })
        }
      }
    )

    assistantMsg.isStreaming = false
    if (!assistantMsg.content.trim()) {
      assistantMsg.content = '⚠️ Refinement pass returned an empty response.'
    }
    conversation.updatedAt = Date.now()
    await this.saveConversation(conversation)
    pushEvent({ type: 'turn_end', conversationId, messageId: assistantMsgId })
    return assistantMsg.content
  }

  private async ensureAgentRagDatasetsIndexed(
    agent: Agent,
    rag: RAGPipeline,
    signal: AbortSignal
  ): Promise<void> {
    const sources = (agent.ragDataSources ?? []).map(s => s.trim()).filter(Boolean)
    if (sources.length === 0) return
    let indexedPaths = 0
    let indexedChunks = 0

    for (const source of sources) {
      if (signal.aborted) break
      try {
        const fingerprint = await rag.getPathFingerprint(source)
        const key = `${agent.id}:${source}`
        const previous = this.ragDatasetFingerprintByAgent.get(key)
        if (previous === fingerprint) continue

        const chunks = await rag.ingestPath(source, signal)
        this.ragDatasetFingerprintByAgent.set(key, fingerprint)
        indexedPaths += 1
        indexedChunks += chunks
      } catch (err: any) {
        debugRun('rag:ingest_source_failed', { source, message: err?.message || String(err) })
      }
    }

    if (indexedPaths > 0) {
      debugRun('rag:datasets_indexed', { agentId: agent.id, indexedPaths, indexedChunks })
    }
  }

  private getWebGroundingPlan(userMessage: string): { force: boolean; reason: string; query: string } {
    const text = userMessage.toLowerCase()
    const hasQuestionMark = /\?/.test(text)
    const explicitWebRequest =
      /\bweb[_\s-]?search(ing)?\b/.test(text) ||
      /\bsearch (the )?(web|internet|online)\b/.test(text) ||
      /\b(check|look)( it)? up online\b/.test(text) ||
      /\buse (the )?(web|internet)( search)?\b/.test(text) ||
      /\bbrowse (the )?(web|internet)\b/.test(text) ||
      /\bcheck online\b/.test(text)

    const timeSensitive =
      /\b(latest|most recent|current|today|right now|as of now|this week|this month|breaking)\b/.test(text) ||
      /\bwho is\b.+\b(richest|largest|best|top)\b/.test(text) ||
      /\b(ceo|president|prime minister|stock price|market cap|billionaire|net worth)\b/.test(text)

    // Force grounding for common real-world event/date questions.
    const geopoliticalTopic =
      /\b(us|u\.s\.|united states|israel|iran|russia|ukraine|china|taiwan|gaza|hamas|nato|military|war|attack|strike|bomb|sanction|president|prime minister|election)\b/.test(text)
    const eventDateQuestion =
      /\b(when did|when was|what date|which year)\b/.test(text) &&
      /\b(attack|invade|strike|bomb|elect|assassinat|happen|start|begin)\b/.test(text)
    const contestedEventQuestion =
      hasQuestionMark &&
      geopoliticalTopic &&
      /\b(did|has|have|was|were|when|what)\b/.test(text)

    const force = explicitWebRequest || timeSensitive || eventDateQuestion || contestedEventQuestion
    const reason = explicitWebRequest
      ? 'explicit_request'
      : timeSensitive
        ? 'time_sensitive'
        : eventDateQuestion
          ? 'event_date_question'
          : contestedEventQuestion
            ? 'contested_event_question'
            : 'none'
    const extracted = this.extractWebSearchQuery(userMessage)
    const query = this.finalizeWebSearchQuery(extracted, userMessage)
    return { force, reason, query }
  }

  private extractWebSearchQuery(userMessage: string): string {
    const raw = userMessage.trim()
    if (!raw) return ''
    let cleaned = raw

    // Prefer text after explicit web-search directives when present.
    const explicitTail = cleaned.match(
      /\b(?:web[_\s-]?search(?:ing)?|search(?:ing)?\s+(?:the\s+)?(?:web|internet|online)|look(?:\s+it)?\s+up(?:\s+online)?|check\s+online)\b(?:\s*(?:for|about|on))?\s*[:,\-]?\s*(.+)$/i
    )
    if (explicitTail?.[1]) cleaned = explicitTail[1].trim()

    cleaned = cleaned
      .replace(/\b(can|could|would|will)\s+you\b/gi, ' ')
      .replace(/\bplease\b/gi, ' ')
      .replace(/\bhey\b/gi, ' ')
      .replace(/\b(find|show|tell|give)\s+me\b/gi, ' ')
      .replace(/\b(do|using|by doing)\b/gi, ' ')
      .replace(/\buse\b\s+(a\s+)?(web|internet|online)\s*(search|lookup)?\b/gi, ' ')
      .replace(/\b(do|run)\s+(a\s+)?web[_\s-]?search\b/gi, ' ')
      .replace(/\b(search|check|look)\b\s+(the\s+)?(web|internet|online)\b/gi, ' ')
      .replace(/\bfor me\b/gi, ' ')
      .replace(/^\s*(and|then)\s+/i, ' ')
      .replace(/^["'`]+|["'`]+$/g, ' ')
      .replace(/[?!.]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()

    // Drop leading punctuation noise such as commas/colons from copied prompts.
    cleaned = cleaned.replace(/^[\s,;:()[\]{}-]+/, '').trim()

    const about = cleaned.match(/\babout\s+(.+)$/i)
    if (about?.[1]) cleaned = about[1].trim()

    if (cleaned.length < 8) cleaned = raw
    if (cleaned.length > 220) cleaned = cleaned.slice(0, 220).trim()
    return cleaned
  }

  private async rewriteWebSearchQueryWithModel(
    provider: LLMProvider,
    userMessage: string,
    fallbackQuery: string,
    signal: AbortSignal
  ): Promise<string | null> {
    if (!this.shouldRewriteQuery(userMessage, fallbackQuery)) return null

    let text = ''
    try {
      await provider.streamTurn(
        `You convert a user request into a concise web search query.
Rules:
- Return only the search query, no quotes, no markdown, no preface.
- Keep it under 12 words when possible.
- Keep key entities and intent.
- Remove assistant-directed phrasing (like "can you", "please", "find me", "web search").
If the request asks for best ways/methods, include practical-learning wording.`,
        [{ role: 'user', content: userMessage }],
        [],
        signal,
        (chunk) => {
          if (chunk.type === 'text_delta' && chunk.delta) text += chunk.delta
        }
      )
    } catch (err) {
      debugRun('web:rewrite_query_failed', { error: (err as any)?.message || String(err) })
      return null
    }

    const candidate = this.sanitizeModelQuery(text)
    const cleaned = this.finalizeWebSearchQuery(candidate, fallbackQuery)
    if (!cleaned || cleaned.length < 4) return null
    if (this.looksLikeInstructionalText(cleaned)) return null
    return cleaned
  }

  private shouldRewriteQuery(userMessage: string, fallbackQuery: string): boolean {
    const text = `${userMessage} ${fallbackQuery}`.toLowerCase()
    return (
      /\b(can you|could you|please|find me|tell me|give me)\b/.test(text) ||
      /\b(do|use)\s+(a\s+)?web[_\s-]?search\b/.test(text) ||
      /\bsearch (the )?(web|internet|online)\b/.test(text) ||
      /\blook( it)? up\b/.test(text)
    )
  }

  private sanitizeModelQuery(raw: string): string {
    if (!raw) return ''
    let text = raw
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\n+/g, ' ')
      .replace(/^["'`]+|["'`]+$/g, '')
      .replace(/^\s*(search query|query)\s*:\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim()

    text = text
      .replace(/\b(can you|could you|please|find me|tell me|give me)\b/gi, ' ')
      .replace(/\b(do|use)\s+(a\s+)?web[_\s-]?search\b/gi, ' ')
      .replace(/\bsearch (the )?(web|internet|online)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()

    // Keep first sentence/segment to avoid rambly outputs.
    const stopIdx = text.search(/[.!?;]\s/)
    if (stopIdx > 0) {
      text = text.slice(0, stopIdx).trim()
    }

    text = text.replace(/^[\s,;:()[\]{}\-–—"'`]+/, '').trim()
    if (text.length > 140) text = text.slice(0, 140).trim()
    return text
  }

  private finalizeWebSearchQuery(candidate: string | null | undefined, fallback: string): string {
    const fromCandidate = this.cleanWebSearchText(candidate ?? '')
    const fromFallback = this.cleanWebSearchText(fallback)

    let query = fromCandidate || this.extractWebSearchQuery(fromFallback) || fromFallback
    query = this.cleanWebSearchText(query)
    if (!query) return ''

    if (this.looksLikeInstructionalText(query) || query.split(/\s+/).length > 16) {
      const compact = this.compactToSearchKeywords(query)
      if (compact) query = compact
    }

    query = query.replace(/^[\s,;:()[\]{}\-–—"'`]+/, '').trim()
    if (query.length > 140) query = query.slice(0, 140).trim()
    return query
  }

  private cleanWebSearchText(text: string): string {
    return text
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[\r\n]+/g, ' ')
      .replace(/^["'`]+|["'`]+$/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  private looksLikeInstructionalText(text: string): boolean {
    if (!text) return false
    if (text.includes('\n')) return true
    return /\b(plan|implementing|first,|next,|step\s+\d+|let['’]s|i(?:'m| am| will)\b|researching|here(?:'s| is)\b)\b/i.test(text)
  }

  private compactToSearchKeywords(text: string): string {
    const stopwords = new Set([
      'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'do', 'doing',
      'for', 'from', 'hey', 'how', 'i', 'in', 'is', 'it', 'make', 'me', 'my', 'of',
      'on', 'or', 'please', 'should', 'some', 'that', 'the', 'their', 'them', 'then',
      'to', 'using', 'web', 'websearch', 'search', 'with', 'would', 'you', 'your'
    ])
    const tokens = (text.toLowerCase().match(/[a-z0-9][a-z0-9+._:-]*/g) ?? [])
      .filter(token => token.length > 1 && !stopwords.has(token))
    if (tokens.length === 0) return ''

    const deduped: string[] = []
    const seen = new Set<string>()
    for (const token of tokens) {
      if (seen.has(token)) continue
      seen.add(token)
      deduped.push(token)
      if (deduped.length >= 12) break
    }
    return deduped.join(' ')
  }

  private shouldFetchWebPagesForGrounding(userMessage: string): boolean {
    const text = userMessage.toLowerCase()
    const buildOrCreativeTask =
      /\b(make|build|create|generate|write|design|implement)\b/.test(text) &&
      /\b(html|css|javascript|js|typescript|ts|landing\s*page|website|app|component|template|ui|frontend|script|code)\b/.test(text)

    const inspirationRequest =
      /\b(inspiration|ideas|examples|template|starter|boilerplate)\b/.test(text)

    // For constructive prompts, search result snippets are usually enough and
    // avoid overloading the model with massive list-page fetches.
    if (buildOrCreativeTask || inspirationRequest) return false
    return true
  }

  private extractTextualToolCalls(
    text: string,
    enabledTools: ToolName[]
  ): Array<{ name: ToolName; input: Record<string, unknown> }> {
    if (!text) return []
    const allowed = new Set(enabledTools)
    const calls: Array<{ name: ToolName; input: Record<string, unknown> }> = []

    // Try full-content parse first (handles exact `{"name":"...","parameters":{...}}` outputs).
    const direct = this.parseTextualToolCallObject(text, allowed)
    if (direct) return [direct]

    // Then parse any fenced JSON blocks.
    const fenceMatches = text.match(/```(?:json)?\s*[\s\S]*?```/gi) ?? []
    for (const block of fenceMatches) {
      const body = block.replace(/```(?:json)?/i, '').replace(/```$/, '').trim()
      const parsed = this.parseTextualToolCallObject(body, allowed)
      if (parsed) calls.push(parsed)
    }

    // Finally, scan inline objects that start with {"name": ...}.
    const objectCandidates = text.match(/\{[\s\S]*?"name"\s*:\s*"[^"]+"[\s\S]*?"parameters"\s*:\s*\{[\s\S]*?\}\s*\}/gi) ?? []
    for (const candidate of objectCandidates) {
      const parsed = this.parseTextualToolCallObject(candidate, allowed)
      if (parsed) calls.push(parsed)
    }

    // Deduplicate exact tool+input duplicates.
    const unique: Array<{ name: ToolName; input: Record<string, unknown> }> = []
    const seen = new Set<string>()
    for (const call of calls) {
      const key = `${call.name}:${JSON.stringify(call.input)}`
      if (seen.has(key)) continue
      seen.add(key)
      unique.push(call)
    }
    return unique
  }

  private parseTextualToolCallObject(
    raw: string,
    allowed: Set<ToolName>
  ): { name: ToolName; input: Record<string, unknown> } | null {
    let parsed: any
    const candidate = raw.trim()
    if (!candidate.startsWith('{') || !candidate.endsWith('}')) return null

    try {
      parsed = JSON.parse(candidate)
    } catch {
      return null
    }

    const name = parsed?.name
    const input = parsed?.parameters
    if (typeof name !== 'string') return null
    if (!allowed.has(name as ToolName)) return null
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null
    return { name: name as ToolName, input }
  }

  private stripToolCallJsonFromContent(text: string): string {
    if (!text) return text
    const known = new Set<ToolName>(['bash', 'fs_read', 'fs_write', 'web_fetch', 'web_search', 'code_exec'])
    let output = text

    output = output.replace(/```(?:json)?\s*([\s\S]*?)```/gi, (match, body) => {
      const parsed = this.parseTextualToolCallObject(String(body ?? '').trim(), known)
      return parsed ? '' : match
    })

    output = output.replace(/\{[\s\S]*?"name"\s*:\s*"[^"]+"[\s\S]*?"parameters"\s*:\s*\{[\s\S]*?\}\s*\}/gi, (candidate) => {
      const parsed = this.parseTextualToolCallObject(candidate, known)
      return parsed ? '' : candidate
    })

    output = output.replace(/\n{3,}/g, '\n\n').trim()
    return output
  }

  private containsTextualToolCallMarker(text: string): boolean {
    if (!text) return false
    if (!/"name"\s*:\s*"/i.test(text)) return false
    if (!/"parameters"\s*:\s*\{/i.test(text)) return false
    return /"(web_fetch|web_search|fs_read|fs_write|bash|code_exec)"\s*,?/i.test(text)
  }

  private async runForcedWebGrounding(params: {
    conversation: Conversation
    conversationId: string
    query: string
    signal: AbortSignal
    pushEvent: (event: StreamEvent) => void
    allowWebFetch: boolean
  }): Promise<{ searchSucceeded: boolean; fetchCount: number }> {
    const { conversation, conversationId, query, signal, pushEvent, allowWebFetch } = params
    const searchRun = await this.runForcedToolCall({
      conversation,
      conversationId,
      toolName: 'web_search',
      input: { query },
      signal,
      pushEvent
    })
    if (!searchRun.succeeded || !allowWebFetch) {
      return { searchSucceeded: searchRun.succeeded, fetchCount: 0 }
    }

    const urls = this.extractUrlsFromWebSearchOutput(searchRun.output)
    if (urls.length === 0) {
      return { searchSucceeded: true, fetchCount: 0 }
    }

    let fetchCount = 0
    const topUrls = urls.slice(0, 2)
    for (const url of topUrls) {
      const fetchRun = await this.runForcedToolCall({
        conversation,
        conversationId,
        toolName: 'web_fetch',
        input: { url },
        signal,
        pushEvent
      })
      if (fetchRun.succeeded) fetchCount += 1
    }

    return { searchSucceeded: true, fetchCount }
  }

  private async runForcedToolCall(params: {
    conversation: Conversation
    conversationId: string
    toolName: ToolName
    input: Record<string, unknown>
    signal: AbortSignal
    pushEvent: (event: StreamEvent) => void
  }): Promise<{ succeeded: boolean; output: string }> {
    const { conversation, conversationId, toolName, input, signal, pushEvent } = params
    const toolCall: ToolCall = {
      id: uuidv4(),
      name: toolName,
      input,
      status: 'running',
      startedAt: Date.now()
    }

    const assistantMsgId = uuidv4()
    const assistantMsg: AssistantMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      toolCalls: [toolCall],
      isStreaming: false,
      timestamp: Date.now()
    }
    conversation.messages.push(assistantMsg)
    pushEvent({ type: 'tool_call_start', conversationId, messageId: assistantMsgId, toolCall })

    let output = ''
    let isError = false
    try {
      output = await this.toolRegistry.execute(toolName, input, signal)
      toolCall.status = 'done'
      toolCall.output = output
    } catch (err: any) {
      isError = true
      output = err?.message || String(err)
      toolCall.status = 'error'
      toolCall.error = output
    }
    toolCall.endedAt = Date.now()

    pushEvent({
      type: 'tool_call_end',
      conversationId,
      toolCallId: toolCall.id,
      output,
      isError
    })

    conversation.messages.push({
      id: uuidv4(),
      role: 'tool_result',
      toolCallId: toolCall.id,
      toolName,
      content: output,
      isError,
      timestamp: Date.now()
    })
    conversation.updatedAt = Date.now()
    await this.saveConversation(conversation)

    return { succeeded: !isError, output }
  }

  private extractUrlsFromWebSearchOutput(output: string): string[] {
    if (!output) return []
    const urls: string[] = []
    const seen = new Set<string>()

    const prefixed = output.match(/URL:\s*(https?:\/\/\S+)/gi) ?? []
    for (const line of prefixed) {
      const url = line.replace(/^URL:\s*/i, '').trim().replace(/[),.;]+$/, '')
      if (!/^https?:\/\//i.test(url)) continue
      const key = url.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      urls.push(url)
    }

    if (urls.length === 0) {
      const generic = output.match(/\bhttps?:\/\/[^\s)]+/gi) ?? []
      for (const urlRaw of generic) {
        const url = urlRaw.trim().replace(/[),.;]+$/, '')
        const key = url.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        urls.push(url)
      }
    }

    return urls
  }

  private async saveConversation(conversation: Conversation): Promise<void> {
    const conversations = await AppStore.getConversations()
    const idx = conversations.findIndex(c => c.id === conversation.id)
    if (idx >= 0) {
      conversations[idx] = conversation
    } else {
      conversations.push(conversation)
    }
    await AppStore.setConversations(conversations)
  }
}

function wordTruncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text
  const idx = text.lastIndexOf(' ', maxLen)
  return (idx > maxLen * 0.4 ? text.slice(0, idx) : text.slice(0, maxLen)) + '…'
}
