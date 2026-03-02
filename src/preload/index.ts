import { contextBridge, ipcRenderer } from 'electron'
import { IPC, Agent, AppSettings, RunAgentParams, StreamEvent, Task, Memory, OllamaPullProgress } from '../shared/types'

const api = {
  // Agents
  getAgents: () => ipcRenderer.invoke(IPC.AGENT_GET_ALL),
  createAgent: (agent: Omit<Agent, 'id' | 'createdAt' | 'updatedAt'>) =>
    ipcRenderer.invoke(IPC.AGENT_CREATE, agent),
  updateAgent: (agent: Agent) => ipcRenderer.invoke(IPC.AGENT_UPDATE, agent),
  deleteAgent: (id: string) => ipcRenderer.invoke(IPC.AGENT_DELETE, id),

  // Conversations
  getConversations: () => ipcRenderer.invoke(IPC.CONVERSATION_GET_ALL),
  createConversation: (agentId: string) => ipcRenderer.invoke(IPC.CONVERSATION_CREATE, agentId),
  clearConversation: (id: string) => ipcRenderer.invoke(IPC.CONVERSATION_CLEAR, id),
  deleteConversation: (id: string) => ipcRenderer.invoke(IPC.CONVERSATION_DELETE, id),

  // Agent run
  runAgent: (params: RunAgentParams) => ipcRenderer.invoke(IPC.AGENT_RUN, params),
  abortAgent: (conversationId: string) => ipcRenderer.send(IPC.AGENT_ABORT, conversationId),

  // Stream events
  onStreamEvent: (handler: (event: StreamEvent) => void) => {
    const listener = (_: Electron.IpcRendererEvent, event: StreamEvent) => handler(event)
    ipcRenderer.on(IPC.STREAM_EVENT, listener)
    return () => ipcRenderer.off(IPC.STREAM_EVENT, listener)
  },

  // Settings
  getSettings: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke(IPC.SETTINGS_SAVE, settings),

  // Models
  listModels: () => ipcRenderer.invoke(IPC.MODELS_LIST),
  listOllamaLibraryModels: () => ipcRenderer.invoke(IPC.MODELS_LIBRARY_LIST),
  pullOllamaModel: async (modelId: string, onProgress?: (event: OllamaPullProgress) => void) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
    const listener = (_: Electron.IpcRendererEvent, event: OllamaPullProgress) => {
      if (event.requestId === requestId) onProgress?.(event)
    }
    ipcRenderer.on(IPC.MODELS_PULL_PROGRESS, listener)
    try {
      await ipcRenderer.invoke(IPC.MODELS_PULL, { modelId, requestId })
    } finally {
      ipcRenderer.off(IPC.MODELS_PULL_PROGRESS, listener)
    }
  },
  listLoadedModels: () => ipcRenderer.invoke(IPC.MODELS_LOADED),
  unloadModel: (modelId: string) => ipcRenderer.invoke(IPC.MODELS_UNLOAD, modelId),
  listLoadedLlamaModels: () => ipcRenderer.invoke(IPC.MODELS_LLAMA_LIST),
  unloadLlamaModel: (modelPath: string) => ipcRenderer.invoke(IPC.MODELS_LLAMA_UNLOAD, modelPath),

  // Tasks
  getTasks: () => ipcRenderer.invoke(IPC.TASK_GET_ALL),
  createTask: (params: { agentId: string; title: string; goal: string }) =>
    ipcRenderer.invoke(IPC.TASK_CREATE, params),
  replyToTask: (taskId: string, message: string) =>
    ipcRenderer.invoke(IPC.TASK_REPLY, { taskId, message }),
  pauseTask: (id: string) => ipcRenderer.invoke(IPC.TASK_PAUSE, id),
  resumeTask: (id: string) => ipcRenderer.invoke(IPC.TASK_RESUME, id),
  editTask: (taskId: string, title: string, goal: string) =>
    ipcRenderer.invoke(IPC.TASK_EDIT, { taskId, title, goal }),
  rerunTask: (id: string) => ipcRenderer.invoke(IPC.TASK_RERUN, id),
  completeTask: (id: string) => ipcRenderer.invoke(IPC.TASK_COMPLETE, id),
  cancelTask: (id: string) => ipcRenderer.invoke(IPC.TASK_CANCEL, id),
  deleteTask: (id: string) => ipcRenderer.invoke(IPC.TASK_DELETE, id),
  onTaskUpdated: (handler: (task: Task) => void) => {
    const listener = (_: Electron.IpcRendererEvent, task: Task) => handler(task)
    ipcRenderer.on(IPC.TASK_UPDATED, listener)
    return () => ipcRenderer.off(IPC.TASK_UPDATED, listener)
  },

  // Memories
  getMemories: (agentId: string) => ipcRenderer.invoke(IPC.MEMORY_GET, agentId),
  addMemory: (agentId: string, content: string) => ipcRenderer.invoke(IPC.MEMORY_ADD, { agentId, content }),
  deleteMemory: (id: string) => ipcRenderer.invoke(IPC.MEMORY_DELETE, id),
  clearMemories: (agentId: string) => ipcRenderer.invoke(IPC.MEMORY_CLEAR, agentId),
  onMemoryUpdated: (handler: (memory: Memory) => void) => {
    const listener = (_: Electron.IpcRendererEvent, memory: Memory) => handler(memory)
    ipcRenderer.on(IPC.MEMORY_UPDATED, listener)
    return () => ipcRenderer.off(IPC.MEMORY_UPDATED, listener)
  },

  // File reading
  readFile: (filePath: string) => ipcRenderer.invoke(IPC.FILE_READ, filePath),

  // Native file dialog
  openGGUFFile: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_FILE, {
    title: 'Select GGUF Model File',
    filters: [{ name: 'GGUF Models', extensions: ['gguf'] }],
    properties: ['openFile']
  } as Electron.OpenDialogOptions),
  openDatasetPaths: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_FILE, {
    title: 'Select Dataset Files or Folders',
    properties: ['openFile', 'openDirectory', 'multiSelections']
  } as Electron.OpenDialogOptions),

  // Window controls
  minimize: () => ipcRenderer.send(IPC.WINDOW_MINIMIZE),
  maximize: () => ipcRenderer.send(IPC.WINDOW_MAXIMIZE),
  close: () => ipcRenderer.send(IPC.WINDOW_CLOSE)
}

contextBridge.exposeInMainWorld('api', api)
