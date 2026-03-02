import { ToolDefinition } from '../tools/ToolRegistry'

export interface LLMStreamChunk {
  type: 'text_delta' | 'thinking_delta' | 'tool_call' | 'tool_call_start' | 'tool_call_end' | 'done'
  delta?: string
  toolCall?: {
    id: string
    name: string
    input: Record<string, unknown>
  }
  // tool_call_start / tool_call_end — emitted by LlamaProvider when it executes tools internally
  toolCallId?: string
  toolName?: string
  output?: string
  isError?: boolean
  finishReason?: 'stop' | 'tool_use' | 'max_tokens' | 'error'
}

export interface LLMMessage {
  role: 'user' | 'assistant' | 'tool'
  content: string | LLMContentBlock[]
  tool_call_id?: string
  name?: string
}

export interface LLMContentBlock {
  type: 'text' | 'tool_use' | 'tool_result' | 'image'
  id?: string
  name?: string
  input?: Record<string, unknown>
  content?: string
  text?: string
  // image fields
  mimeType?: string
  imageData?: string  // base64
}

export interface LLMProvider {
  streamTurn(
    systemPrompt: string,
    messages: LLMMessage[],
    tools: ToolDefinition[],
    signal?: AbortSignal,
    onChunk?: (chunk: LLMStreamChunk) => void
  ): Promise<LLMStreamChunk>
}
