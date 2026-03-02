import React from 'react'
import { Bot, MessageSquare, Zap, Clock, CheckCircle2, AlertCircle, Loader2, Trash2 } from 'lucide-react'
import { useAgentStore } from '../../store/useAgentStore'
import { useChatStore } from '../../store/useChatStore'
import { useTaskStore } from '../../store/useTaskStore'
import { TaskStatus } from '../../../shared/types'
import { cn } from '../../lib/utils'

type Page = 'home' | 'chat' | 'tasks'

interface HomePageProps {
  onNavigate: (page: Page, agentId?: string) => void
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

const STATUS_CONFIG: Record<TaskStatus, { label: string; color: string; icon: React.ReactNode }> = {
  pending:           { label: 'Pending',   color: 'text-white/40 bg-white/5',           icon: <Clock size={10} /> },
  running:           { label: 'Running',   color: 'text-cyan-200 bg-cyan-400/15',       icon: <Loader2 size={10} className="animate-spin" /> },
  waiting_for_input: { label: 'Waiting',   color: 'text-amber-400 bg-amber-500/10',     icon: <AlertCircle size={10} /> },
  paused:            { label: 'Paused',    color: 'text-white/40 bg-white/5',            icon: <Clock size={10} /> },
  completed:         { label: 'Done',      color: 'text-emerald-400 bg-emerald-500/10', icon: <CheckCircle2 size={10} /> },
  failed:            { label: 'Failed',    color: 'text-red-400 bg-red-500/10',         icon: <AlertCircle size={10} /> },
  cancelled:         { label: 'Cancelled', color: 'text-white/30 bg-white/5',           icon: <AlertCircle size={10} /> }
}

function TaskBadge({ status }: { status: TaskStatus }) {
  const cfg = STATUS_CONFIG[status]
  return (
    <span className={cn('inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium', cfg.color)}>
      {cfg.icon}{cfg.label}
    </span>
  )
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { agents, setActiveAgent } = useAgentStore()
  const { conversations, setActiveConversation, createConversation, deleteConversation } = useChatStore()
  const { tasks } = useTaskStore()

  const recentConvs = [...conversations]
    .filter(c => c.messages.length > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 6)

  const activeTasks = tasks.filter(t => t.status === 'running' || t.status === 'pending')
  const recentTasks = tasks.slice(0, 5)

  const totalMessages = conversations.reduce((acc, c) => acc + c.messages.filter(m => m.role !== 'tool_result').length, 0)
  const totalToolCalls = conversations.reduce((acc, c) =>
    acc + c.messages.reduce((a, m) => a + (m.role === 'assistant' && 'toolCalls' in m ? (m as any).toolCalls.length : 0), 0), 0)

  const handleSelectAgent = async (agentId: string) => {
    setActiveAgent(agentId)
    const agentConvs = conversations.filter(c => c.agentId === agentId)
    if (agentConvs.length > 0) {
      setActiveConversation(agentConvs[agentConvs.length - 1].id)
    } else {
      const conv = await createConversation(agentId)
      setActiveConversation(conv.id)
    }
    onNavigate('chat', agentId)
  }

  const handleSelectConv = (conv: { id: string; agentId: string }) => {
    setActiveAgent(conv.agentId)
    setActiveConversation(conv.id)
    onNavigate('chat')
  }

  return (
    <div className="flex-1 overflow-y-auto px-8 py-8 animate-fade-up">
      <div className="max-w-4xl mx-auto space-y-8">

        {/* Header */}
        <div>
          <h1 className="text-3xl font-semibold app-gradient-text">Good to see you</h1>
          <p className="text-sm text-slate-300/80 mt-1">
            {agents.length} agent{agents.length !== 1 ? 's' : ''} · {conversations.length} conversation{conversations.length !== 1 ? 's' : ''}
            {totalMessages > 0 && ` · ${totalMessages} messages`}
            {totalToolCalls > 0 && ` · ${totalToolCalls} tool calls`}
          </p>
        </div>

        {/* Active tasks */}
        {activeTasks.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-semibold text-slate-300/80 uppercase tracking-wider flex items-center gap-1.5">
                <Zap size={11} className="text-cyan-300" />
                Active Tasks
              </h2>
              <button onClick={() => onNavigate('tasks')} className="text-xs text-cyan-200 hover:text-cyan-100 transition-colors">View all</button>
            </div>
            <div className="space-y-2">
              {activeTasks.map(task => {
                const agent = agents.find(a => a.id === task.agentId)
                return (
                  <div key={task.id} className="app-card flex items-center gap-3 p-3 cursor-pointer"
                    onClick={() => onNavigate('tasks')}>
                    <Loader2 size={14} className="text-cyan-300 animate-spin shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-white truncate">{task.title}</p>
                      <p className="text-xs text-slate-300/70 truncate">{agent?.name} · {timeAgo(task.createdAt)}</p>
                    </div>
                    <TaskBadge status={task.status} />
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* Agents */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold text-slate-300/80 uppercase tracking-wider flex items-center gap-1.5">
              <Bot size={11} />
              Agents
            </h2>
          </div>
          {agents.length === 0 ? (
            <div className="p-6 rounded-lg border border-dashed border-slate-500/30 text-center app-panel-soft">
              <p className="text-sm text-slate-300/75">No agents yet — create one in the sidebar</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {agents.map(agent => {
                const convCount = conversations.filter(c => c.agentId === agent.id).length
                const providerLabel = agent.modelConfig.provider === 'anthropic' ? 'Anthropic' :
                  agent.modelConfig.provider === 'llama' ? 'Local GGUF' : 'Ollama'
                return (
                  <button
                    key={agent.id}
                    onClick={() => handleSelectAgent(agent.id)}
                    className="text-left p-3.5 app-card group"
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-cyan-400/14 flex items-center justify-center shrink-0 group-hover:bg-cyan-300/22 transition-colors">
                        <Bot size={14} className="text-cyan-200" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white truncate">{agent.name}</p>
                        <p className="text-xs text-slate-300/70 mt-0.5">{providerLabel} · {agent.modelConfig.modelId || 'local'}</p>
                        {convCount > 0 && (
                          <p className="text-xs text-slate-300/60 mt-0.5">{convCount} conversation{convCount !== 1 ? 's' : ''}</p>
                        )}
                      </div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        {/* Recent conversations */}
        {recentConvs.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-semibold text-slate-300/80 uppercase tracking-wider flex items-center gap-1.5">
                <MessageSquare size={11} />
                Recent Conversations
              </h2>
            </div>
            <div className="space-y-1.5">
              {recentConvs.map(conv => {
                const agent = agents.find(a => a.id === conv.agentId)
                const lastMsg = conv.messages.filter(m => m.role !== 'tool_result').slice(-1)[0]
                return (
                  <div
                    key={conv.id}
                    className="flex items-center gap-1 rounded-lg hover:bg-white/6 transition-colors group app-panel-soft"
                  >
                    <button
                      onClick={() => handleSelectConv(conv)}
                      className="flex-1 min-w-0 flex items-center gap-3 px-3 py-2.5 text-left"
                    >
                      <MessageSquare size={13} className="text-white/20 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline gap-2">
                          <p className="text-sm text-slate-100/90 group-hover:text-white truncate transition-colors">{conv.title}</p>
                          <span className="text-xs text-slate-300/60 shrink-0">{timeAgo(conv.updatedAt)}</span>
                        </div>
                        {lastMsg && (
                          <p className="text-xs text-slate-300/65 truncate mt-0.5">
                            {lastMsg.role === 'user' ? 'You: ' : ''}{typeof lastMsg.content === 'string' ? lastMsg.content : ''}
                          </p>
                        )}
                      </div>
                      {agent && <span className="text-[10px] text-slate-300/55 shrink-0">{agent.name}</span>}
                    </button>
                    <button
                      onClick={() => deleteConversation(conv.id)}
                      className={cn(
                        'mr-2 p-1.5 rounded-md text-white/0 group-hover:text-white/30',
                        'hover:!text-red-400 hover:bg-red-500/10 transition-all shrink-0'
                      )}
                      title="Delete conversation"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* Recent tasks */}
        {recentTasks.length > 0 && (
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-semibold text-slate-300/80 uppercase tracking-wider flex items-center gap-1.5">
                <Zap size={11} />
                Recent Tasks
              </h2>
              <button onClick={() => onNavigate('tasks')} className="text-xs text-cyan-200 hover:text-cyan-100 transition-colors">View all</button>
            </div>
            <div className="space-y-1.5">
              {recentTasks.map(task => {
                const agent = agents.find(a => a.id === task.agentId)
                return (
                  <div key={task.id} className="flex items-center gap-3 px-3 py-2.5 rounded-lg app-panel-soft hover:bg-white/10 transition-colors cursor-pointer"
                    onClick={() => onNavigate('tasks')}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm text-slate-100/90 truncate">{task.title}</p>
                        <TaskBadge status={task.status} />
                      </div>
                      <p className="text-xs text-slate-300/65 mt-0.5">{agent?.name} · {timeAgo(task.createdAt)}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* Empty state */}
        {agents.length === 0 && recentConvs.length === 0 && (
          <div className="text-center py-16 space-y-3">
            <Bot size={40} className="text-slate-500/40 mx-auto" />
            <p className="text-slate-300/70 text-sm">Create an agent in the sidebar to get started</p>
          </div>
        )}
      </div>
    </div>
  )
}
