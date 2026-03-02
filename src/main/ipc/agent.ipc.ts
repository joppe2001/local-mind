import { ipcMain, BrowserWindow } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import { IPC, Agent, Conversation, RunAgentParams, OllamaPullProgress } from '../../shared/types'
import { AppStore } from '../store/AppStore'
import { AgentRunner } from '../agents/AgentRunner'
import { OllamaProviderWithModel } from '../agents/OllamaProvider'
import { listLoadedLlamaModels, unloadLlamaModel } from '../agents/LlamaProvider'

const runner = new AgentRunner()

export function registerAgentIpc(getWindow: () => BrowserWindow | null): void {
  const emitPullProgress = (payload: OllamaPullProgress) => {
    const window = getWindow()
    if (!window) return
    window.webContents.send(IPC.MODELS_PULL_PROGRESS, payload)
  }

  ipcMain.handle(IPC.AGENT_GET_ALL, async () => {
    return AppStore.getAgents()
  })

  ipcMain.handle(IPC.AGENT_CREATE, async (_, agent: Omit<Agent, 'id' | 'createdAt' | 'updatedAt'>) => {
    const agents = await AppStore.getAgents()
    const newAgent: Agent = {
      ...agent,
      id: uuidv4(),
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
    agents.push(newAgent)
    await AppStore.setAgents(agents)
    return newAgent
  })

  ipcMain.handle(IPC.AGENT_UPDATE, async (_, updated: Agent) => {
    const agents = await AppStore.getAgents()
    const idx = agents.findIndex(a => a.id === updated.id)
    if (idx < 0) throw new Error('Agent not found')
    agents[idx] = { ...updated, updatedAt: Date.now() }
    await AppStore.setAgents(agents)
    return agents[idx]
  })

  ipcMain.handle(IPC.AGENT_DELETE, async (_, id: string) => {
    const agents = await AppStore.getAgents()
    await AppStore.setAgents(agents.filter(a => a.id !== id))
  })

  ipcMain.handle(IPC.CONVERSATION_GET_ALL, async () => {
    return AppStore.getConversations()
  })

  ipcMain.handle(IPC.CONVERSATION_CREATE, async (_, agentId: string) => {
    const conversations = await AppStore.getConversations()
    const newConv: Conversation = {
      id: uuidv4(),
      agentId,
      title: 'New conversation',
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
    conversations.push(newConv)
    await AppStore.setConversations(conversations)
    return newConv
  })

  ipcMain.handle(IPC.CONVERSATION_CLEAR, async (_, conversationId: string) => {
    const conversations = await AppStore.getConversations()
    const idx = conversations.findIndex(c => c.id === conversationId)
    if (idx >= 0) {
      conversations[idx].messages = []
      conversations[idx].title = 'New conversation'
      conversations[idx].updatedAt = Date.now()
      await AppStore.setConversations(conversations)
    }
  })

  ipcMain.handle(IPC.CONVERSATION_DELETE, async (_, conversationId: string) => {
    const conversations = await AppStore.getConversations()
    await AppStore.setConversations(conversations.filter(c => c.id !== conversationId))
  })

  ipcMain.handle(IPC.AGENT_RUN, async (_, params: RunAgentParams) => {
    const window = getWindow()
    if (!window) throw new Error('No window available')

    const agents = await AppStore.getAgents()
    const agent = agents.find(a => a.id === params.agentId)
    if (!agent) throw new Error('Agent not found')

    await runner.run(window, params.conversationId, agent, params.userMessage, params.attachments, params.usageLevel)
  })

  ipcMain.on(IPC.AGENT_ABORT, (_, conversationId: string) => {
    runner.abort(conversationId)
  })

  ipcMain.handle(IPC.MODELS_LIST, async () => {
    const settings = await AppStore.getSettings()
    const provider = new OllamaProviderWithModel('', settings.ollamaBaseUrl)
    return await provider.listModels()
  })

  ipcMain.handle(IPC.MODELS_LIBRARY_LIST, async () => {
    try {
      const settings = await AppStore.getSettings()
      const provider = new OllamaProviderWithModel('', settings.ollamaBaseUrl)
      return await provider.listLibraryModels()
    } catch {
      return []
    }
  })

  ipcMain.handle(IPC.MODELS_LOADED, async () => {
    try {
      const settings = await AppStore.getSettings()
      const provider = new OllamaProviderWithModel('', settings.ollamaBaseUrl)
      return await provider.listLoadedModels()
    } catch {
      return []
    }
  })

  ipcMain.handle(
    IPC.MODELS_PULL,
    async (_, payload: { modelId: string; requestId: string }) => {
      const { modelId, requestId } = payload
      try {
        const settings = await AppStore.getSettings()
        const provider = new OllamaProviderWithModel(modelId, settings.ollamaBaseUrl)
        let lastProgress = { status: 'starting', completed: 0, total: 0 }
        await provider.pullModel((progress) => {
          lastProgress = progress
          emitPullProgress({
            requestId,
            model: modelId,
            status: progress.status,
            completed: progress.completed,
            total: progress.total
          })
        })
        emitPullProgress({
          requestId,
          model: modelId,
          status: 'success',
          completed: lastProgress.completed,
          total: lastProgress.total,
          done: true
        })
      } catch (err: any) {
        emitPullProgress({
          requestId,
          model: modelId,
          status: 'error',
          completed: 0,
          total: 0,
          done: true,
          error: err?.message || 'Failed to pull model'
        })
        throw new Error(`Failed to pull model: ${err?.message || err}`)
      }
    }
  )

  ipcMain.handle(IPC.MODELS_UNLOAD, async (_, modelId: string) => {
    try {
      const settings = await AppStore.getSettings()
      const provider = new OllamaProviderWithModel(modelId, settings.ollamaBaseUrl)
      await provider.unloadModel()
    } catch (err: any) {
      throw new Error(`Failed to unload model: ${err.message}`)
    }
  })

  ipcMain.handle(IPC.MODELS_LLAMA_LIST, () => {
    return listLoadedLlamaModels()
  })

  ipcMain.handle(IPC.MODELS_LLAMA_UNLOAD, async (_, modelPath: string) => {
    await unloadLlamaModel(modelPath)
  })
}
