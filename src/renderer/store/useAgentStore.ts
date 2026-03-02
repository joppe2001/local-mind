import { create } from 'zustand'
import { Agent, ToolName } from '../../shared/types'

interface AgentStore {
  agents: Agent[]
  activeAgentId: string | null
  isLoaded: boolean

  loadAgents: () => Promise<void>
  createAgent: (agent: Omit<Agent, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Agent>
  updateAgent: (agent: Agent) => Promise<void>
  deleteAgent: (id: string) => Promise<void>
  setActiveAgent: (id: string | null) => void
  getActiveAgent: () => Agent | null
}

export const useAgentStore = create<AgentStore>((set, get) => ({
  agents: [],
  activeAgentId: null,
  isLoaded: false,

  loadAgents: async () => {
    const agents = await window.api.getAgents()
    set({ agents, isLoaded: true })
    // Auto-select first agent
    if (agents.length > 0 && !get().activeAgentId) {
      set({ activeAgentId: agents[0].id })
    }
  },

  createAgent: async (agentData) => {
    const agent = await window.api.createAgent(agentData)
    set(state => ({ agents: [...state.agents, agent] }))
    return agent
  },

  updateAgent: async (agent) => {
    const updated = await window.api.updateAgent(agent)
    set(state => ({
      agents: state.agents.map(a => a.id === updated.id ? updated : a)
    }))
  },

  deleteAgent: async (id) => {
    await window.api.deleteAgent(id)
    set(state => ({
      agents: state.agents.filter(a => a.id !== id),
      activeAgentId: state.activeAgentId === id ? (state.agents.find(a => a.id !== id)?.id || null) : state.activeAgentId
    }))
  },

  setActiveAgent: (id) => set({ activeAgentId: id }),

  getActiveAgent: () => {
    const { agents, activeAgentId } = get()
    return agents.find(a => a.id === activeAgentId) || null
  }
}))

export const DEFAULT_AGENT: Omit<Agent, 'id' | 'createdAt' | 'updatedAt'> = {
  name: 'New Agent',
  systemPrompt: 'You are a helpful AI assistant with access to tools. Use them when needed to complete tasks.',
  modelConfig: {
    provider: 'ollama',
    modelId: 'llama3.2',
    temperature: 0.7,
    maxTokens: 4096
  },
  enabledTools: ['bash', 'fs_read', 'fs_write', 'web_fetch', 'web_search', 'code_exec'] as ToolName[],
  ragEnabled: true,
  ragDataSources: []
}
