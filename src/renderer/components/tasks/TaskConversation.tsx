import React, { useEffect, useRef, useState, KeyboardEvent } from 'react'
import {
  ChevronDown, ChevronRight, Loader2, CheckCircle2, AlertCircle,
  Terminal, FileText, Globe, Search, Code2,
  Send, CheckCheck, X, Pause, Play, RotateCcw, Pencil, Save, BrainCircuit
} from 'lucide-react'
import { useChatStore } from '../../store/useChatStore'
import { useTaskStore } from '../../store/useTaskStore'
import { Task, AssistantMessage, ToolCall, ToolName } from '../../../shared/types'
import { MarkdownContent } from '../ui/MarkdownContent'
import { cn } from '../../lib/utils'

// ─── helpers ───────────────────────────────────────────────────────────────

function elapsed(startedAt: number, endedAt?: number): string {
  const ms = (endedAt ?? Date.now()) - startedAt
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`
}

const TOOL_ICONS: Record<ToolName, React.ReactNode> = {
  bash:       <Terminal size={11} />,
  fs_read:    <FileText size={11} />,
  fs_write:   <FileText size={11} />,
  web_fetch:  <Globe size={11} />,
  web_search: <Search size={11} />,
  code_exec:  <Code2 size={11} />
}

const TOOL_COLOR: Record<ToolName, string> = {
  bash:       'text-amber-400',
  fs_read:    'text-sky-400',
  fs_write:   'text-sky-400',
  web_fetch:  'text-violet-400',
  web_search: 'text-violet-400',
  code_exec:  'text-emerald-400'
}

function inputSummary(toolCall: ToolCall): string {
  const inp = toolCall.input as Record<string, string>
  switch (toolCall.name) {
    case 'bash':       return inp.command ?? ''
    case 'fs_read':    return inp.path ?? ''
    case 'fs_write':   return inp.path ?? ''
    case 'web_search': return inp.query ?? ''
    case 'web_fetch':  return inp.url ?? ''
    case 'code_exec':  return (inp.language ? inp.language + ': ' : '') + (inp.code?.split('\n')[0] ?? '')
    default:           return JSON.stringify(toolCall.input)
  }
}

function renderInput(toolCall: ToolCall): React.ReactNode {
  const inp = toolCall.input as Record<string, string>
  switch (toolCall.name) {
    case 'bash':
      return <span className="text-amber-300/80">$ {inp.command}</span>
    case 'fs_read':
    case 'fs_write': {
      const lines = inp.content?.split('\n').slice(0, 8).join('\n')
      return (
        <div className="space-y-1">
          <span className="text-white/50">path: <span className="text-sky-300/80">{inp.path}</span></span>
          {lines && <pre className="text-white/40 mt-1 text-[10px]">{lines}{inp.content && inp.content.split('\n').length > 8 ? '\n…' : ''}</pre>}
        </div>
      )
    }
    case 'web_search':
      return <span className="text-white/50">query: <span className="text-violet-300/80">{inp.query}</span></span>
    case 'web_fetch':
      return <span className="text-violet-300/80 break-all">{inp.url}</span>
    case 'code_exec': {
      const code = inp.code ?? ''
      return (
        <div className="space-y-1">
          {inp.language && <span className="text-emerald-400/60 text-[10px]">{inp.language}</span>}
          <pre className="text-emerald-300/70 text-[10px] leading-relaxed">{code.slice(0, 300)}{code.length > 300 ? '\n…' : ''}</pre>
        </div>
      )
    }
    default:
      return <pre className="text-white/40 text-[10px]">{JSON.stringify(toolCall.input, null, 2)}</pre>
  }
}

// ─── ToolCallBlock ──────────────────────────────────────────────────────────

function ToolCallBlock({ toolCall }: { toolCall: ToolCall }) {
  const [open, setOpen] = useState(toolCall.status !== 'done')
  const color = TOOL_COLOR[toolCall.name] ?? 'text-white/50'

  return (
    <div className="rounded-lg border border-white/8 overflow-hidden text-xs font-mono">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 px-3 py-2 bg-white/4 hover:bg-white/6 transition-colors text-left"
      >
        {open ? <ChevronDown size={10} className="text-white/30 shrink-0" /> : <ChevronRight size={10} className="text-white/30 shrink-0" />}
        <span className={cn('shrink-0', color)}>{TOOL_ICONS[toolCall.name]}</span>
        <span className={cn('font-semibold shrink-0', color)}>{toolCall.name}</span>
        <span className="text-white/30 truncate flex-1">{inputSummary(toolCall)}</span>
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {toolCall.status === 'running' && <Loader2 size={9} className="animate-spin text-blue-400" />}
          {toolCall.status === 'done'    && <CheckCircle2 size={9} className="text-emerald-400" />}
          {toolCall.status === 'error'   && <AlertCircle size={9} className="text-red-400" />}
          {toolCall.endedAt && <span className="text-white/20 text-[10px]">{elapsed(toolCall.startedAt, toolCall.endedAt)}</span>}
        </div>
      </button>

      {open && (
        <div className="bg-[#080808] border-t border-white/5">
          <div className="px-3 py-2.5 border-b border-white/5 text-[11px] leading-relaxed">
            {renderInput(toolCall)}
          </div>
          {(toolCall.output || toolCall.error) ? (
            <div className={cn(
              'px-3 py-2.5 text-[11px] leading-relaxed max-h-52 overflow-y-auto whitespace-pre-wrap',
              toolCall.status === 'error' ? 'text-red-400/70' : 'text-white/40'
            )}>
              {toolCall.output || toolCall.error}
            </div>
          ) : toolCall.status === 'running' ? (
            <div className="px-3 py-2 flex items-center gap-1.5 text-white/25 text-[10px]">
              <Loader2 size={9} className="animate-spin" /> running…
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

// ─── ThinkingBlock ──────────────────────────────────────────────────────────

function ThinkingBlock({ thinking, isThinking }: { thinking?: string; isThinking: boolean }) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="rounded-lg border border-cyan-300/20 bg-cyan-400/8 overflow-hidden text-xs font-mono">
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/4 transition-colors text-left"
      >
        <BrainCircuit size={12} className={isThinking ? 'text-cyan-300 animate-pulse' : 'text-cyan-200/70'} />
        <span className="text-cyan-100/80 font-sans text-[11px]">
          {isThinking ? 'Thinking…' : 'Thought process'}
        </span>
        {thinking && (
          <span className="flex-1 text-cyan-100/45 truncate text-[10px]">
            {!expanded && thinking.slice(0, 80)}
          </span>
        )}
        {thinking && (
          expanded
            ? <ChevronDown size={11} className="text-white/25 shrink-0" />
            : <ChevronRight size={11} className="text-white/25 shrink-0" />
        )}
      </button>
      {expanded && thinking && (
        <div className="border-t border-cyan-300/20 px-3 py-2">
          <pre className="text-cyan-100/45 text-[10px] leading-relaxed whitespace-pre-wrap break-all max-h-64 overflow-y-auto">
            {thinking}
          </pre>
        </div>
      )}
    </div>
  )
}

// ─── EditForm ───────────────────────────────────────────────────────────────

interface EditFormProps {
  task: Task
  onDone: () => void
}

function EditForm({ task, onDone }: EditFormProps) {
  const [title, setTitle] = useState(task.title)
  const [goal, setGoal] = useState(task.goal)
  const [saving, setSaving] = useState(false)
  const { editTask } = useTaskStore()

  const handleSave = async () => {
    if (!goal.trim() || saving) return
    setSaving(true)
    try {
      await editTask(task.id, title.trim() || goal.slice(0, 60), goal.trim())
      onDone()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="px-4 py-3 space-y-2 border-t border-white/5 bg-[#111]">
      <p className="text-[10px] text-white/30 font-sans uppercase tracking-wider">Edit task</p>
      <input
        value={title}
        onChange={e => setTitle(e.target.value)}
        placeholder="Title"
        className="w-full bg-white/5 border border-white/10 rounded-md px-3 py-1.5 text-xs text-white placeholder:text-white/25 focus:outline-none focus:border-cyan-300/45 font-sans"
      />
      <textarea
        value={goal}
        onChange={e => setGoal(e.target.value)}
        placeholder="Goal / instructions"
        rows={3}
        className="w-full bg-white/5 border border-white/10 rounded-md px-3 py-1.5 text-xs text-white placeholder:text-white/25 resize-none focus:outline-none focus:border-cyan-300/45 font-sans leading-relaxed"
      />
      <div className="flex items-center gap-2">
        <button
          onClick={handleSave}
          disabled={!goal.trim() || saving}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-400/80 hover:bg-cyan-300 text-slate-950 text-xs font-sans transition-colors disabled:opacity-40"
        >
          <Save size={11} /> {saving ? 'Saving…' : 'Save'}
        </button>
        <button
          onClick={onDone}
          className="px-3 py-1.5 rounded-md text-white/40 hover:text-white text-xs font-sans transition-colors"
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

// ─── TaskConversation ───────────────────────────────────────────────────────

interface TaskConversationProps {
  task: Task
}

export function TaskConversation({ task }: TaskConversationProps) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const [reply, setReply] = useState('')
  const [sending, setSending] = useState(false)
  const [editing, setEditing] = useState(false)
  const { replyToTask, pauseTask, resumeTask, rerunTask, completeTask, cancelTask } = useTaskStore()

  const messages = useChatStore(state =>
    state.conversations.find(c => c.id === task.conversationId)?.messages ?? []
  )

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'instant' as ScrollBehavior })
  }, [messages.length, messages[messages.length - 1]])

  const handleReply = async () => {
    const msg = reply.trim()
    if (!msg || sending) return
    setReply('')
    setSending(true)
    try { await replyToTask(task.id, msg) } finally { setSending(false) }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleReply() }
  }

  const isRunning = task.status === 'running'
  const isWaiting = task.status === 'waiting_for_input'
  const isPaused  = task.status === 'paused'
  const isDone    = task.status === 'completed' || task.status === 'failed' || task.status === 'cancelled'
  const canRerun  = isDone || isPaused

  return (
    <div className="h-full flex flex-col bg-[#0d0d0d]">
      {/* Messages */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4 font-mono text-[12px]">
        {messages.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-16">
            {isRunning ? (
              <>
                <Loader2 size={18} className="text-blue-400/60 animate-spin" />
                <span className="text-sm text-white/40 font-sans">Agent is starting…</span>
              </>
            ) : isPaused ? (
              <span className="text-sm text-white/35 font-sans">Task paused.</span>
            ) : (
              <span className="text-sm text-white/25 font-sans">No messages yet</span>
            )}
          </div>
        )}

        {messages.map(msg => {
          if (msg.role === 'tool_result') return null

          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex gap-2 items-start">
                <span className="text-white/25 shrink-0 mt-0.5">{'>'}</span>
                <span className="text-white/70 leading-relaxed whitespace-pre-wrap break-words">
                  {typeof msg.content === 'string' ? msg.content : ''}
                </span>
              </div>
            )
          }

          if (msg.role === 'assistant') {
            const aMsg = msg as AssistantMessage
            return (
              <div key={msg.id} className="space-y-2">
                {(aMsg.thinking || aMsg.isThinking) && (
                  <ThinkingBlock thinking={aMsg.thinking} isThinking={!!aMsg.isThinking} />
                )}
                {aMsg.toolCalls.map(tc => <ToolCallBlock key={tc.id} toolCall={tc} />)}
                {aMsg.content && (
                  <MarkdownContent content={aMsg.content} streaming={aMsg.isStreaming} compact />
                )}
                {aMsg.isStreaming && !aMsg.content && aMsg.toolCalls.length === 0 && !aMsg.thinking && (
                  <div className="flex items-center gap-1.5 text-white/30 text-[11px]">
                    <Loader2 size={10} className="animate-spin" /> thinking…
                  </div>
                )}
              </div>
            )
          }
          return null
        })}

        {isRunning && messages.length > 0 && !(messages[messages.length - 1] as AssistantMessage)?.isStreaming && (
          <div className="flex items-center gap-1.5 text-white/25 text-[11px]">
            <Loader2 size={9} className="animate-spin" /> processing…
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Edit form (inline) */}
      {editing && <EditForm task={task} onDone={() => setEditing(false)} />}

      {/* Footer */}
      {!editing && (
        <div className="shrink-0 border-t border-white/5">
          {/* Running */}
          {isRunning && (
            <div className="px-4 py-2.5 flex items-center gap-2 text-xs font-sans">
              <Loader2 size={11} className="animate-spin text-blue-400" />
              <span className="text-blue-400/70 flex-1">Agent is running…</span>
              <ActionBtn icon={<Pause size={11} />} label="Pause"  onClick={() => pauseTask(task.id)}  className="text-amber-400/70 hover:text-amber-400" />
              <ActionBtn icon={<X size={11} />}     label="Cancel" onClick={() => cancelTask(task.id)} className="text-white/30 hover:text-red-400" />
            </div>
          )}

          {/* Paused */}
          {isPaused && (
            <div className="px-4 py-2.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] text-amber-400/60 font-sans">
                <Pause size={10} /> Paused
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ActionBtn icon={<Play size={11} />}       label="Resume" onClick={() => resumeTask(task.id)}  className="text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 px-2.5 py-1 rounded-md" />
                <ActionBtn icon={<Pencil size={11} />}     label="Edit"   onClick={() => setEditing(true)}      className="text-white/50 hover:text-white" />
                <ActionBtn icon={<RotateCcw size={11} />}  label="Rerun"  onClick={() => rerunTask(task.id)}   className="text-white/40 hover:text-white" />
                <ActionBtn icon={<X size={11} />}          label="Cancel" onClick={() => cancelTask(task.id)}  className="text-white/25 hover:text-red-400" />
              </div>
            </div>
          )}

          {/* Waiting for input */}
          {isWaiting && (
            <div className="p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] text-amber-400/60 font-sans">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400/60 animate-pulse" />
                Waiting for your reply
              </div>
              <div className="flex items-end gap-2">
                <textarea
                  value={reply}
                  onChange={e => setReply(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Reply… (Enter to send, Shift+Enter for newline)"
                  rows={1}
                  className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder:text-white/25 resize-none focus:outline-none focus:border-cyan-300/45 font-sans leading-relaxed"
                  style={{ minHeight: 36, maxHeight: 120 }}
                />
                <button
                  onClick={handleReply}
                  disabled={!reply.trim() || sending}
                  className={cn(
                    'shrink-0 w-8 h-8 rounded-lg flex items-center justify-center transition-all',
                    reply.trim() && !sending
                      ? 'bg-cyan-300 hover:bg-cyan-200 text-slate-950'
                      : 'bg-white/5 text-white/20 cursor-not-allowed'
                  )}
                >
                  <Send size={13} />
                </button>
              </div>
              <div className="flex items-center gap-3 px-0.5">
                <ActionBtn icon={<CheckCheck size={10} />} label="Mark as done" onClick={() => completeTask(task.id)} className="text-emerald-400/60 hover:text-emerald-400" />
                <ActionBtn icon={<Pencil size={10} />}     label="Edit"         onClick={() => setEditing(true)}       className="text-white/30 hover:text-white/60" />
                <ActionBtn icon={<Pause size={10} />}      label="Pause"        onClick={() => pauseTask(task.id)}     className="text-white/30 hover:text-amber-400" />
                <ActionBtn icon={<X size={10} />}          label="Cancel"       onClick={() => cancelTask(task.id)}    className="text-white/25 hover:text-red-400" />
              </div>
            </div>
          )}

          {/* Done states */}
          {isDone && (
            <div className="px-4 py-2.5 flex items-center gap-3 flex-wrap">
              <span className={cn(
                'flex items-center gap-1.5 text-xs font-sans flex-1',
                task.status === 'completed' ? 'text-emerald-400/70' :
                task.status === 'failed'    ? 'text-red-400/70' :
                                              'text-white/30'
              )}>
                {task.status === 'completed' && <CheckCircle2 size={12} />}
                {task.status === 'failed'    && <AlertCircle size={12} />}
                {task.status === 'cancelled' && <X size={12} />}
                {task.status === 'completed' ? 'Completed' :
                 task.status === 'failed'    ? (task.error ?? 'Failed') : 'Cancelled'}
              </span>
              {canRerun && (
                <>
                  <ActionBtn icon={<RotateCcw size={11} />} label="Rerun"  onClick={() => rerunTask(task.id)}  className="text-white/50 hover:text-white" />
                  <ActionBtn icon={<Pencil size={11} />}    label="Edit"   onClick={() => setEditing(true)}     className="text-white/35 hover:text-white/70" />
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── small helper button ────────────────────────────────────────────────────
function ActionBtn({ icon, label, onClick, className }: {
  icon: React.ReactNode; label: string; onClick: () => void; className?: string
}) {
  return (
    <button
      onClick={onClick}
      className={cn('flex items-center gap-1 text-[11px] font-sans transition-colors', className)}
    >
      {icon}{label}
    </button>
  )
}
