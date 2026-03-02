import React, { useState } from 'react'
import { Plus, Settings, Bot, Trash2, MessageSquare, ChevronRight, Search } from 'lucide-react'
import { useAgentStore } from '../../store/useAgentStore'
import { useChatStore } from '../../store/useChatStore'
import { AgentModal } from '../agents/AgentModal'
import { SettingsModal } from '../agents/SettingsModal'
import { Button } from '../ui/Button'
import { Agent } from '../../../shared/types'
import { cn } from '../../lib/utils'

type Page = 'home' | 'chat' | 'tasks'

interface SidebarProps {
  onNavigate: (page: Page) => void
}

export function Sidebar({ onNavigate }: SidebarProps) {
  const { agents, activeAgentId, setActiveAgent, deleteAgent } = useAgentStore()
  const { activeConversationId, setActiveConversation, createConversation, getConversationsForAgent } = useChatStore()
  const [agentModalOpen, setAgentModalOpen] = useState(false)
  const [editingAgent, setEditingAgent] = useState<Agent | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [expandedAgents, setExpandedAgents] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')

  const normalizedQuery = query.trim().toLowerCase()

  const handleSelectAgent = async (agentId: string) => {
    setActiveAgent(agentId)
    const agentConvs = getConversationsForAgent(agentId)
    if (agentConvs.length > 0) {
      setActiveConversation(agentConvs[agentConvs.length - 1].id)
    } else {
      const conv = await createConversation(agentId)
      setActiveConversation(conv.id)
    }
    onNavigate('chat')
  }

  const toggleExpand = (agentId: string, e: React.MouseEvent) => {
    e.stopPropagation()
    setExpandedAgents(prev => {
      const next = new Set(prev)
      next.has(agentId) ? next.delete(agentId) : next.add(agentId)
      return next
    })
  }

  return (
    <div className="w-64 flex flex-col bg-slate-950/40 border-r border-white/10 shrink-0 backdrop-blur-md">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <span className="text-xs font-semibold text-slate-300/70 uppercase tracking-wider">Agents</span>
        <button
          onClick={() => { setEditingAgent(null); setAgentModalOpen(true) }}
          className="p-1 rounded-md hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
          title="New Agent"
        >
          <Plus size={14} />
        </button>
      </div>

      <div className="px-3 py-2 border-b border-white/10">
        <label className="relative block">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search agents or chats"
            className="w-full rounded-lg bg-slate-900/75 border border-slate-600/30 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-400/70 focus:outline-none focus:ring-2 focus:ring-cyan-400/40 focus:border-cyan-300/45 transition-colors"
          />
        </label>
      </div>

      {/* Agent list */}
      <div className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5">
        {agents.length === 0 && (
          <div className="flex flex-col items-center justify-center h-32 gap-3 px-4">
            <Bot size={24} className="text-slate-500" />
            <p className="text-xs text-slate-400/80 text-center">No agents yet. Create one to get started.</p>
            <Button
              size="sm"
              variant="primary"
              onClick={() => { setEditingAgent(null); setAgentModalOpen(true) }}
            >
              Create Agent
            </Button>
          </div>
        )}
        {agents
          .filter(agent => {
            if (!normalizedQuery) return true
            if (agent.name.toLowerCase().includes(normalizedQuery)) return true
            return getConversationsForAgent(agent.id).some(c => c.title.toLowerCase().includes(normalizedQuery))
          })
          .map(agent => {
          const agentConvs = getConversationsForAgent(agent.id)
          const visibleConvs = normalizedQuery
            ? agentConvs.filter(c => c.title.toLowerCase().includes(normalizedQuery))
            : agentConvs
          const isActive = activeAgentId === agent.id
          const isExpanded = expandedAgents.has(agent.id) || !!normalizedQuery

          return (
            <div key={agent.id}>
              <div
                className={cn(
                  'group flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-all',
                  isActive ? 'bg-cyan-400/20 border border-cyan-300/30 text-white' : 'hover:bg-white/6 text-slate-300/80 hover:text-white'
                )}
                onClick={() => handleSelectAgent(agent.id)}
              >
                <button
                  onClick={(e) => toggleExpand(agent.id, e)}
                  className={cn(
                    'p-0.5 rounded transition-transform',
                    isExpanded ? 'rotate-90' : 'rotate-0'
                  )}
                >
                  <ChevronRight size={10} className="text-slate-400" />
                </button>
                <Bot size={13} className={isActive ? 'text-cyan-300' : 'text-slate-400'} />
                <span className="flex-1 text-sm truncate">{agent.name}</span>
                <div className="opacity-0 group-hover:opacity-100 flex gap-0.5">
                  <button
                    onClick={(e) => { e.stopPropagation(); setEditingAgent(agent); setAgentModalOpen(true) }}
                    className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
                    title="Edit"
                  >
                    <Settings size={11} />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); deleteAgent(agent.id) }}
                    className="p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 transition-colors"
                    title="Delete"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>

              {/* Conversations for agent */}
              {isExpanded && visibleConvs.length > 0 && (
                <div className="ml-6 mt-0.5 space-y-0.5 border-l border-white/10 pl-2">
                  {visibleConvs.slice().reverse().map(conv => (
                    <div
                      key={conv.id}
                      className={cn(
                        'group/conv flex items-center gap-1.5 px-2 py-1 rounded-md cursor-pointer text-xs transition-all',
                        activeConversationId === conv.id
                          ? 'bg-cyan-400/16 text-white'
                          : 'hover:bg-white/8 text-slate-300/70 hover:text-white'
                      )}
                      onClick={() => { setActiveAgent(agent.id); setActiveConversation(conv.id); onNavigate('chat') }}
                    >
                      <MessageSquare size={10} className="shrink-0" />
                      <span className="flex-1 truncate">{conv.title}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          const { deleteConversation } = useChatStore.getState()
                          deleteConversation(conv.id)
                        }}
                        className="opacity-0 group-hover/conv:opacity-100 p-0.5 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 transition-all shrink-0"
                        title="Delete chat"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        {agents.length > 0 && normalizedQuery && agents.filter(agent => {
          if (agent.name.toLowerCase().includes(normalizedQuery)) return true
          return getConversationsForAgent(agent.id).some(c => c.title.toLowerCase().includes(normalizedQuery))
        }).length === 0 && (
          <div className="px-3 py-8 text-center text-xs text-slate-400/80">
            No matches for <span className="text-slate-200">"{query}"</span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="p-2 border-t border-white/10">
        <button
          onClick={() => setSettingsOpen(true)}
          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/8 text-slate-300/80 hover:text-white transition-colors text-sm"
        >
          <Settings size={14} />
          <span>Settings</span>
        </button>
      </div>

      <AgentModal
        open={agentModalOpen}
        onOpenChange={setAgentModalOpen}
        editingAgent={editingAgent}
      />
      <SettingsModal open={settingsOpen} onOpenChange={setSettingsOpen} />
    </div>
  )
}
