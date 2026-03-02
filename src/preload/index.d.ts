import {
  Agent,
  AppSettings,
  RunAgentParams,
  StreamEvent,
  Conversation,
  Task,
  Memory,
  OllamaLibraryModel,
  OllamaInstalledModel,
  OllamaPullProgress
} from '../shared/types'

export interface IElectronAPI {
  getAgents: () => Promise<Agent[]>
  createAgent: (agent: Omit<Agent, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Agent>
  updateAgent: (agent: Agent) => Promise<Agent>
  deleteAgent: (id: string) => Promise<void>
  getConversations: () => Promise<Conversation[]>
  createConversation: (agentId: string) => Promise<Conversation>
  clearConversation: (id: string) => Promise<void>
  deleteConversation: (id: string) => Promise<void>
  runAgent: (params: RunAgentParams) => Promise<void>
  abortAgent: (conversationId: string) => void
  onStreamEvent: (handler: (event: StreamEvent) => void) => () => void
  getSettings: () => Promise<AppSettings>
  saveSettings: (settings: AppSettings) => Promise<AppSettings>
  listModels: () => Promise<OllamaInstalledModel[]>
  listOllamaLibraryModels: () => Promise<OllamaLibraryModel[]>
  pullOllamaModel: (modelId: string, onProgress?: (event: OllamaPullProgress) => void) => Promise<void>
  listLoadedModels: () => Promise<Array<{ name: string; sizeBytes: number; expiresAt: string }>>
  unloadModel: (modelId: string) => Promise<void>
  listLoadedLlamaModels: () => Promise<string[]>
  unloadLlamaModel: (modelPath: string) => Promise<void>
  getTasks: () => Promise<Task[]>
  createTask: (params: { agentId: string; title: string; goal: string }) => Promise<Task>
  replyToTask: (taskId: string, message: string) => Promise<void>
  pauseTask: (id: string) => Promise<void>
  resumeTask: (id: string) => Promise<void>
  editTask: (taskId: string, title: string, goal: string) => Promise<Task>
  rerunTask: (id: string) => Promise<Task>
  completeTask: (id: string) => Promise<void>
  cancelTask: (id: string) => Promise<void>
  deleteTask: (id: string) => Promise<void>
  onTaskUpdated: (handler: (task: Task) => void) => () => void
  getMemories: (agentId: string) => Promise<Memory[]>
  addMemory: (agentId: string, content: string) => Promise<Memory>
  deleteMemory: (id: string) => Promise<void>
  clearMemories: (agentId: string) => Promise<void>
  onMemoryUpdated: (handler: (memory: Memory) => void) => () => void
  readFile: (filePath: string) => Promise<{ name: string; type: 'image' | 'text'; mimeType: string; data: string }>
  openGGUFFile: () => Promise<Electron.OpenDialogReturnValue>
  openDatasetPaths: () => Promise<Electron.OpenDialogReturnValue>
  minimize: () => void
  maximize: () => void
  close: () => void
}

declare global {
  interface Window {
    api: IElectronAPI
  }
}
