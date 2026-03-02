import Anthropic from '@anthropic-ai/sdk'
import { LLMProvider, LLMStreamChunk, LLMMessage, LLMContentBlock } from './providers'
import { ToolDefinition } from '../tools/ToolRegistry'

export class AnthropicProvider implements LLMProvider {
  private client: Anthropic
  private modelId: string
  private temperature: number
  private maxTokens: number
  private topP?: number

  constructor(apiKey: string, modelId: string, temperature: number = 0.7, maxTokens: number = 4096, topP?: number) {
    this.client = new Anthropic({ apiKey })
    this.modelId = modelId
    this.temperature = temperature
    this.maxTokens = maxTokens
    this.topP = topP
  }

  async streamTurn(
    systemPrompt: string,
    messages: LLMMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
    onChunk?: (chunk: LLMStreamChunk) => void
  ): Promise<LLMStreamChunk> {
    const anthropicMessages = messages.map(m => this.convertMessage(m))
    const anthropicTools = tools.map(t => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema
    }))

    const stream = await this.client.messages.stream({
      model: this.modelId,
      max_tokens: this.maxTokens,
      temperature: this.temperature,
      ...(this.topP !== undefined && { top_p: this.topP }),
      system: systemPrompt,
      messages: anthropicMessages,
      tools: anthropicTools.length > 0 ? anthropicTools : undefined
    })

    for await (const event of stream) {
      if (signal?.aborted) break

      if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') {
          onChunk?.({ type: 'text_delta', delta: event.delta.text })
        } else if (event.delta.type === 'thinking_delta') {
          onChunk?.({ type: 'thinking_delta', delta: (event.delta as any).thinking })
        }
      }
    }

    // Use finalMessage to get fully-parsed tool inputs
    const finalMsg = await stream.finalMessage()

    const toolCalls = finalMsg.content
      .filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use')

    if (toolCalls.length > 0) {
      for (const tc of toolCalls) {
        onChunk?.({
          type: 'tool_call',
          toolCall: {
            id: tc.id,
            name: tc.name,
            input: tc.input as Record<string, unknown>
          }
        })
      }
      return { type: 'done', finishReason: 'tool_use' }
    }

    const stopReason = finalMsg.stop_reason
    return {
      type: 'done',
      finishReason: stopReason === 'tool_use' ? 'tool_use' : 'stop'
    }
  }

  private convertMessage(m: LLMMessage): Anthropic.MessageParam {
    if (m.role === 'user') {
      if (typeof m.content === 'string') {
        return { role: 'user', content: m.content }
      }
      // tool result / image / text blocks
      const blocks = (m.content as LLMContentBlock[]).map(b => {
        if (b.type === 'tool_result') {
          return {
            type: 'tool_result' as const,
            tool_use_id: b.id!,
            content: b.content || ''
          }
        }
        if (b.type === 'image') {
          return {
            type: 'image' as const,
            source: {
              type: 'base64' as const,
              media_type: (b.mimeType || 'image/jpeg') as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
              data: b.imageData || ''
            }
          }
        }
        return { type: 'text' as const, text: b.text || '' }
      })
      return { role: 'user', content: blocks }
    }

    if (m.role === 'assistant') {
      if (typeof m.content === 'string') {
        return { role: 'assistant', content: m.content }
      }
      const blocks = (m.content as LLMContentBlock[]).map(b => {
        if (b.type === 'tool_use') {
          return {
            type: 'tool_use' as const,
            id: b.id!,
            name: b.name!,
            input: b.input || {}
          }
        }
        return { type: 'text' as const, text: b.text || '' }
      })
      return { role: 'assistant', content: blocks }
    }

    // tool role → convert to user message with tool_result
    return {
      role: 'user',
      content: [{
        type: 'tool_result' as const,
        tool_use_id: m.tool_call_id || '',
        content: typeof m.content === 'string' ? m.content : ''
      }]
    }
  }
}
