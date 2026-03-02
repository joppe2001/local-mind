import { create } from 'zustand'
import { Memory } from '../../shared/types'

interface MemoryStore {
  memoriesByAgent: Record<string, Memory[]>
  loadMemories: (agentId: string) => Promise<void>
  addMemory: (agentId: string, content: string) => Promise<void>
  deleteMemory: (agentId: string, id: string) => Promise<void>
  clearMemories: (agentId: string) => Promise<void>
  pushMemory: (memory: Memory) => void   // called from onMemoryUpdated IPC event
}

export const useMemoryStore = create<MemoryStore>((set, get) => ({
  memoriesByAgent: {},

  loadMemories: async (agentId) => {
    const memories = await window.api.getMemories(agentId)
    set(s => ({ memoriesByAgent: { ...s.memoriesByAgent, [agentId]: memories } }))
  },

  addMemory: async (agentId, content) => {
    const memory = await window.api.addMemory(agentId, content)
    set(s => ({
      memoriesByAgent: {
        ...s.memoriesByAgent,
        [agentId]: [...(s.memoriesByAgent[agentId] ?? []), memory]
      }
    }))
  },

  deleteMemory: async (agentId, id) => {
    await window.api.deleteMemory(id)
    set(s => ({
      memoriesByAgent: {
        ...s.memoriesByAgent,
        [agentId]: (s.memoriesByAgent[agentId] ?? []).filter(m => m.id !== id)
      }
    }))
  },

  clearMemories: async (agentId) => {
    await window.api.clearMemories(agentId)
    set(s => ({ memoriesByAgent: { ...s.memoriesByAgent, [agentId]: [] } }))
  },

  pushMemory: (memory) => {
    const { memoriesByAgent } = get()
    // Only push if we've already loaded this agent's memories (avoid stale state)
    if (!memoriesByAgent[memory.agentId]) return
    set(s => ({
      memoriesByAgent: {
        ...s.memoriesByAgent,
        [memory.agentId]: [...(s.memoriesByAgent[memory.agentId] ?? []), memory]
      }
    }))
  }
}))
