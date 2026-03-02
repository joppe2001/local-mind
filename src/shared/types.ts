export type ToolName = 'bash' | 'fs_read' | 'fs_write' | 'web_fetch' | 'web_search' | 'code_exec'

export type Provider = 'ollama' | 'anthropic' | 'llama'

export interface ModelConfig {
  provider: Provider
  modelId: string
  modelPath?: string   // absolute path to .gguf file — only used when provider === 'llama'
  temperature: number
  maxTokens: number
  // Advanced sampling — all providers support topP; topK/repeatPenalty/seed are Ollama+Llama only
  topP?: number           // 0–1  nucleus sampling (all providers)
  topK?: number           // 1–200 top-k sampling  (Ollama + Llama)
  repeatPenalty?: number  // 0.5–2.0 repetition penalty (Ollama + Llama)
  seed?: number           // ≥0 for deterministic output; omit for random (Ollama + Llama)
  contextSize?: number    // override llama.cpp context window e.g. 4096–65536 (Llama only)
}

export interface Agent {
  id: string
  name: string
  systemPrompt: string
  modelConfig: ModelConfig
  enabledTools: ToolName[]
  templateId?: string   // which AgentTemplate was used to create this agent
  memoryEnabled?: boolean
  ragEnabled?: boolean
  ragDataSources?: string[] // absolute file/folder paths for pre-chat RAG ingestion
  createdAt: number
  updatedAt: number
}

export interface Memory {
  id: string
  agentId: string
  content: string
  createdAt: number
}

export interface FileAttachment {
  name: string
  type: 'image' | 'text'
  mimeType: string
  data: string   // base64 for images, plain text for text files
}

export interface UserMessage {
  id: string
  role: 'user'
  content: string
  attachments?: FileAttachment[]
  timestamp: number
}

export interface ToolCall {
  id: string
  name: ToolName
  input: Record<string, unknown>
  output?: string
  error?: string
  status: 'running' | 'done' | 'error'
  startedAt: number
  endedAt?: number
}

export interface AssistantMessage {
  id: string
  role: 'assistant'
  content: string
  thinking?: string      // reasoning trace from thinking models (Qwen3, etc.)
  isThinking?: boolean   // true while the model is still in the thinking phase
  toolCalls: ToolCall[]
  isStreaming: boolean
  timestamp: number
}

export interface ToolResultMessage {
  id: string
  role: 'tool_result'
  toolCallId: string
  toolName: ToolName
  content: string
  isError: boolean
  timestamp: number
}

export type Message = UserMessage | AssistantMessage | ToolResultMessage

export interface Conversation {
  id: string
  agentId: string
  title: string
  messages: Message[]
  createdAt: number
  updatedAt: number
}

export interface AppSettings {
  anthropicApiKey: string
  ollamaBaseUrl: string
  ollamaKeepAlive: string   // e.g. "0", "2m", "5m", "30m", "-1"
  theme: 'dark'
}

export interface OllamaLibraryModel {
  name: string
}

export interface OllamaInstalledModel {
  name: string
  sizeBytes: number
  parameterSize?: string
}

export interface OllamaPullProgress {
  requestId: string
  model: string
  status: string
  completed: number
  total: number
  done?: boolean
  error?: string
}

export type UsageLevel = 'low' | 'medium' | 'high'

export type TaskStatus = 'pending' | 'running' | 'waiting_for_input' | 'paused' | 'completed' | 'failed' | 'cancelled'

export interface Task {
  id: string
  agentId: string
  title: string
  goal: string
  status: TaskStatus
  conversationId: string
  createdAt: number
  startedAt?: number
  completedAt?: number
  error?: string
  runCount: number   // increments on each rerun
}

export interface StoreSchema {
  agents: Agent[]
  conversations: Conversation[]
  settings: AppSettings
  tasks: Task[]
  memories: Memory[]
}

// Stream events pushed main → renderer
export type StreamEvent =
  | { type: 'text_delta'; conversationId: string; messageId: string; delta: string }
  | { type: 'thinking_delta'; conversationId: string; messageId: string; delta: string }
  | { type: 'tool_call_start'; conversationId: string; messageId: string; toolCall: ToolCall }
  | { type: 'tool_call_end'; conversationId: string; toolCallId: string; output: string; isError: boolean }
  | { type: 'turn_end'; conversationId: string; messageId: string }
  | { type: 'error'; conversationId: string; error: string }

// IPC channel names
export const IPC = {
  AGENT_GET_ALL: 'agent:getAll',
  AGENT_CREATE: 'agent:create',
  AGENT_UPDATE: 'agent:update',
  AGENT_DELETE: 'agent:delete',
  CONVERSATION_GET_ALL: 'conversation:getAll',
  CONVERSATION_CREATE: 'conversation:create',
  CONVERSATION_CLEAR: 'conversation:clear',
  CONVERSATION_DELETE: 'conversation:delete',
  AGENT_RUN: 'agent:run',
  AGENT_ABORT: 'agent:abort',
  STREAM_EVENT: 'stream:event',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SAVE: 'settings:save',
  MODELS_LIST: 'models:list',
  MODELS_LIBRARY_LIST: 'models:library:list',
  MODELS_LOADED: 'models:loaded',
  MODELS_PULL: 'models:pull',
  MODELS_PULL_PROGRESS: 'models:pull:progress',
  MODELS_UNLOAD: 'models:unload',
  MODELS_LLAMA_LIST: 'models:llama:list',
  MODELS_LLAMA_UNLOAD: 'models:llama:unload',
  TASK_GET_ALL: 'task:getAll',
  TASK_CREATE: 'task:create',
  TASK_REPLY: 'task:reply',
  TASK_PAUSE: 'task:pause',
  TASK_RESUME: 'task:resume',
  TASK_EDIT: 'task:edit',
  TASK_RERUN: 'task:rerun',
  TASK_COMPLETE: 'task:complete',
  TASK_CANCEL: 'task:cancel',
  TASK_DELETE: 'task:delete',
  TASK_UPDATED: 'task:updated',
  MEMORY_GET: 'memory:get',
  MEMORY_ADD: 'memory:add',
  MEMORY_DELETE: 'memory:delete',
  MEMORY_CLEAR: 'memory:clear',
  MEMORY_UPDATED: 'memory:updated',
  FILE_READ: 'file:read',
  DIALOG_OPEN_FILE: 'dialog:openFile',
  WINDOW_MINIMIZE: 'window:minimize',
  WINDOW_MAXIMIZE: 'window:maximize',
  WINDOW_CLOSE: 'window:close'
} as const

export interface RunAgentParams {
  conversationId: string
  agentId: string
  userMessage: string
  attachments?: FileAttachment[]
  usageLevel?: UsageLevel
}
