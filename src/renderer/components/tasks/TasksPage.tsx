import React, { useState } from 'react'
import { Plus, Bot, Trash2, X, CheckCircle2, AlertCircle, Clock, Loader2, Zap, MessageSquareDot } from 'lucide-react'
import { useAgentStore } from '../../store/useAgentStore'
import { useTaskStore } from '../../store/useTaskStore'
import { NewTaskModal } from './NewTaskModal'
import { TaskConversation } from './TaskConversation'
import { Button } from '../ui/Button'
import { TaskStatus } from '../../../shared/types'
import { cn } from '../../lib/utils'

type Page = 'home' | 'chat' | 'tasks'

interface TasksPageProps {
  onNavigate: (page: Page) => void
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

const STATUS_CONFIG: Record<TaskStatus, { label: string; classes: string; icon: React.ReactNode }> = {
  pending:          { label: 'Pending',   classes: 'text-slate-200/80 bg-white/8 border-white/20',                   icon: <Clock size={10} /> },
  running:          { label: 'Running',   classes: 'text-cyan-100 bg-cyan-400/15 border-cyan-300/30',               icon: <Loader2 size={10} className="animate-spin" /> },
  waiting_for_input:{ label: 'Waiting',   classes: 'text-amber-100 bg-amber-400/18 border-amber-300/34',            icon: <MessageSquareDot size={10} /> },
  paused:           { label: 'Paused',    classes: 'text-slate-200/75 bg-white/8 border-white/20',                  icon: <Clock size={10} /> },
  completed:        { label: 'Completed', classes: 'text-emerald-100 bg-emerald-400/15 border-emerald-300/30',      icon: <CheckCircle2 size={10} /> },
  failed:           { label: 'Failed',    classes: 'text-red-100 bg-red-400/15 border-red-300/30',                  icon: <AlertCircle size={10} /> },
  cancelled:        { label: 'Cancelled', classes: 'text-slate-200/70 bg-white/8 border-white/20',                  icon: <X size={10} /> }
}

function StatusBadge({ status }: { status: TaskStatus }) {
  const cfg = STATUS_CONFIG[status]
  return (
    <span className={cn('inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border', cfg.classes)}>
      {cfg.icon}
      {cfg.label}
    </span>
  )
}

const FILTERS = ['all', 'running', 'waiting_for_input', 'paused', 'completed', 'failed', 'cancelled'] as const
type Filter = typeof FILTERS[number]

export function TasksPage({ onNavigate: _onNavigate }: TasksPageProps) {
  const [newTaskOpen, setNewTaskOpen] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const { agents } = useAgentStore()
  const { tasks, deleteTask } = useTaskStore()

  const filtered = filter === 'all' ? tasks : tasks.filter(t => t.status === filter)
  const selectedTask = tasks.find(t => t.id === selectedId) ?? null

  const activeCount  = tasks.filter(t => t.status === 'running').length
  const waitingCount = tasks.filter(t => t.status === 'waiting_for_input' || t.status === 'paused').length

  // Auto-select first task when list loads
  React.useEffect(() => {
    if (!selectedId && tasks.length > 0) setSelectedId(tasks[0].id)
  }, [tasks.length])

  // If selected task was deleted, fall back to first
  React.useEffect(() => {
    if (selectedId && !tasks.find(t => t.id === selectedId)) {
      setSelectedId(tasks[0]?.id ?? null)
    }
  }, [tasks])

  return (
    <div className="h-full flex overflow-hidden animate-fade-up">
      {/* ── Left panel: task list ─────────────────────────────── */}
      <div className="w-72 shrink-0 flex flex-col border-r border-white/10 bg-slate-950/35 backdrop-blur-md">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-200/90">Tasks</span>
            {activeCount > 0 && (
              <span className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] text-cyan-100 bg-cyan-400/15">
                <Loader2 size={8} className="animate-spin" />{activeCount}
              </span>
            )}
            {waitingCount > 0 && (
              <span className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] text-amber-100 bg-amber-400/16">
                <MessageSquareDot size={8} />{waitingCount}
              </span>
            )}
          </div>
          <Button variant="primary" size="sm" onClick={() => setNewTaskOpen(true)}>
            <Plus size={12} />
            New
          </Button>
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-1 px-3 py-2 border-b border-white/10 shrink-0 flex-wrap">
          {FILTERS.map(f => {
            const count = f === 'all' ? tasks.length : tasks.filter(t => t.status === f).length
            if (f !== 'all' && count === 0) return null
            return (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  'px-2 py-0.5 rounded text-[10px] transition-colors capitalize',
                  filter === f ? 'bg-cyan-400/18 text-cyan-50 border border-cyan-300/30' : 'text-slate-300/70 hover:text-white'
                )}
              >
                {f === 'waiting_for_input' ? 'waiting' : f}{count > 0 && ` ${count}`}
              </button>
            )
          })}
        </div>

        {/* List */}
        <div className="flex-1 min-h-0 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-16 px-4">
              <Zap size={20} className="text-slate-500/70" />
              <p className="text-xs text-slate-300/70 text-center">
                {tasks.length === 0 ? 'No tasks yet' : `No ${filter} tasks`}
              </p>
              {tasks.length === 0 && (
                <Button variant="primary" size="sm" onClick={() => setNewTaskOpen(true)}>
                  <Plus size={12} /> New Task
                </Button>
              )}
            </div>
          ) : (
            filtered.map(task => {
              const agent = agents.find(a => a.id === task.agentId)
              const isSelected = selectedId === task.id
              const isWaiting = task.status === 'waiting_for_input' || task.status === 'paused'
              const isRunning = task.status === 'running'

              return (
                <div
                  key={task.id}
                  onClick={() => setSelectedId(task.id)}
                  className={cn(
                    'group relative mx-2 my-0.5 px-3 py-2.5 rounded-lg cursor-pointer transition-all',
                    isSelected
                      ? 'bg-cyan-400/14 border border-cyan-300/30'
                      : 'hover:bg-white/8 border border-transparent'
                  )}
                >
                  {/* Coloured left bar */}
                  <div className={cn(
                    'absolute left-0 top-2 bottom-2 w-0.5 rounded-full',
                    isRunning  ? 'bg-cyan-300' :
                    isWaiting  ? 'bg-amber-400' :
                    task.status === 'paused'    ? 'bg-white/30' :
                    task.status === 'completed' ? 'bg-emerald-400/50' :
                    task.status === 'failed'    ? 'bg-red-400/50' :
                    'bg-white/10'
                  )} />

                  <div className="flex items-start justify-between gap-1.5 pl-1">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-slate-100/95 truncate leading-tight">{task.title}</p>
                      <div className="flex items-center gap-1.5 mt-1">
                        <StatusBadge status={task.status} />
                        {agent && <span className="text-[10px] text-slate-300/65 truncate">{agent.name}</span>}
                      </div>
                      <p className="text-[10px] text-slate-300/60 mt-1">{timeAgo(task.createdAt)}</p>
                    </div>

                    <button
                      onClick={e => { e.stopPropagation(); deleteTask(task.id) }}
                      className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-white/20 hover:text-red-400 hover:bg-red-500/10 transition-all shrink-0"
                      title="Delete"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* ── Right panel: task detail ──────────────────────────── */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {selectedTask ? (
          <>
            {/* Detail header */}
            <div className="shrink-0 flex items-center gap-3 px-5 py-3 border-b border-white/10 bg-slate-950/35 backdrop-blur-md">
              <div className={cn(
                'w-7 h-7 rounded-lg flex items-center justify-center shrink-0',
                selectedTask.status === 'running'           ? 'bg-cyan-400/15' :
                selectedTask.status === 'waiting_for_input' ? 'bg-amber-500/10' :
                selectedTask.status === 'completed'         ? 'bg-emerald-500/10' :
                                                              'bg-white/5'
              )}>
                <Bot size={13} className={
                  selectedTask.status === 'running'           ? 'text-cyan-100' :
                  selectedTask.status === 'waiting_for_input' ? 'text-amber-400' :
                  selectedTask.status === 'completed'         ? 'text-emerald-400' :
                                                                'text-white/30'
                } />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-100 truncate">{selectedTask.title}</p>
                <p className="text-xs text-slate-300/70 truncate mt-0.5">{selectedTask.goal}</p>
              </div>
              <StatusBadge status={selectedTask.status} />
            </div>

            {/* Conversation */}
            <div className="flex-1 min-h-0 overflow-hidden">
              <TaskConversation task={selectedTask} />
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3">
            <Zap size={28} className="text-slate-500/65" />
            <p className="text-sm text-slate-300/75">Select a task to view its progress</p>
            <Button variant="primary" size="sm" onClick={() => setNewTaskOpen(true)}>
              <Plus size={12} /> New Task
            </Button>
          </div>
        )}
      </div>

      <NewTaskModal open={newTaskOpen} onOpenChange={setNewTaskOpen} onCreated={() => {
        // Auto-select the newly created task (it'll be first in the list)
        setTimeout(() => {
          const latest = useTaskStore.getState().tasks[0]
          if (latest) setSelectedId(latest.id)
        }, 100)
      }} />
    </div>
  )
}
