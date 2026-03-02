import React, { useState, useEffect } from 'react'
import { ToolCall, ToolName } from '../../../shared/types'
import { cn } from '../../lib/utils'
import {
  Terminal, FileText, Globe, Search, Code, FolderOpen,
  CheckCircle2, XCircle, ChevronDown, ChevronRight, Copy, Check
} from 'lucide-react'

const TOOL_META: Record<ToolName, { label: string; icon: React.ReactNode; color: string; bg: string }> = {
  bash:       { label: 'bash',       icon: <Terminal size={11} />,   color: 'text-emerald-400', bg: 'bg-emerald-400/10' },
  fs_read:    { label: 'fs_read',    icon: <FileText size={11} />,   color: 'text-sky-400',     bg: 'bg-sky-400/10' },
  fs_write:   { label: 'fs_write',   icon: <FolderOpen size={11} />, color: 'text-amber-400',   bg: 'bg-amber-400/10' },
  web_fetch:  { label: 'web_fetch',  icon: <Globe size={11} />,      color: 'text-cyan-400',    bg: 'bg-cyan-400/10' },
  web_search: { label: 'web_search', icon: <Search size={11} />,     color: 'text-cyan-300',    bg: 'bg-cyan-300/10' },
  code_exec:  { label: 'code_exec',  icon: <Code size={11} />,       color: 'text-orange-400',  bg: 'bg-orange-400/10' },
}

interface ToolCallBlockProps {
  toolCall: ToolCall
}

export function ToolCallBlock({ toolCall }: ToolCallBlockProps) {
  // Auto-expand while running; let user toggle after done
  const [expanded, setExpanded] = useState(toolCall.status === 'running')
  const [copiedOutput, setCopiedOutput] = useState(false)

  const handleCopyOutput = (e: React.MouseEvent) => {
    e.stopPropagation()
    const text = toolCall.output || toolCall.error || ''
    navigator.clipboard.writeText(text)
    setCopiedOutput(true)
    setTimeout(() => setCopiedOutput(false), 1500)
  }

  useEffect(() => {
    if (toolCall.status === 'running') setExpanded(true)
  }, [toolCall.status])

  const meta = TOOL_META[toolCall.name] ?? {
    label: toolCall.name,
    icon: <Terminal size={11} />,
    color: 'text-white/50',
    bg: 'bg-white/5',
  }

  const duration =
    toolCall.endedAt && toolCall.startedAt
      ? `${((toolCall.endedAt - toolCall.startedAt) / 1000).toFixed(1)}s`
      : null

  const formatted = formatInput(toolCall.name, toolCall.input)

  return (
    <div className={cn(
      'rounded-lg border font-mono text-xs overflow-hidden transition-colors',
      toolCall.status === 'error'
        ? 'border-red-500/25 bg-[#1a0f0f]'
        : toolCall.status === 'running'
        ? 'border-cyan-300/30 bg-[#0d1524]'
        : 'border-white/10 bg-[#0b1220]'
    )}>
      {/* Header row */}
      <button
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/4 transition-colors text-left"
      >
        {/* Status indicator */}
        <StatusDot status={toolCall.status} />

        {/* Tool badge */}
        <span className={cn('flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold', meta.color, meta.bg)}>
          {meta.icon}
          {meta.label}
        </span>

        {/* Primary command preview */}
        <span className="flex-1 truncate text-white/50 text-[11px]">
          {formatted.primary}
        </span>

        {/* Duration */}
        {duration && (
          <span className="text-white/25 text-[10px] tabular-nums shrink-0">{duration}</span>
        )}

        {/* Expand toggle */}
        {expanded
          ? <ChevronDown size={11} className="text-white/25 shrink-0" />
          : <ChevronRight size={11} className="text-white/25 shrink-0" />
        }
      </button>

      {/* Expanded body */}
      {expanded && (
        <div className="border-t border-white/6">
          {/* Input section */}
          <div className="px-3 pt-2 pb-1">
            <CommandDisplay name={toolCall.name} input={toolCall.input} />
          </div>

          {/* Output section */}
          {(toolCall.output !== undefined || toolCall.error) && (
            <div className="border-t border-white/6 px-3 py-2">
              <div className="flex items-center justify-between mb-1.5">
                <div className={cn(
                  'text-[10px] uppercase tracking-wider font-semibold',
                  toolCall.status === 'error' ? 'text-red-400/60' : 'text-white/25'
                )}>
                  {toolCall.status === 'error' ? 'stderr' : 'stdout'}
                </div>
                <button
                  onClick={handleCopyOutput}
                  className="text-white/20 hover:text-white/50 transition-colors p-0.5 rounded"
                  title="Copy output"
                >
                  {copiedOutput ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
                </button>
              </div>
              <pre className={cn(
                'text-[11px] leading-relaxed overflow-x-auto whitespace-pre-wrap break-all max-h-64',
                toolCall.status === 'error' ? 'text-red-300/80' : 'text-white/55'
              )}>
                {toolCall.output || toolCall.error || '(empty)'}
              </pre>
            </div>
          )}

          {/* Running pulse */}
          {toolCall.status === 'running' && !toolCall.output && (
            <div className="px-3 pb-2">
              <RunningDots />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── sub-components ───────────────────────────────────────────────────────────

function StatusDot({ status }: { status: ToolCall['status'] }) {
  if (status === 'running') {
    return (
      <span className="relative flex shrink-0">
        <span className="animate-ping absolute inline-flex h-2 w-2 rounded-full bg-cyan-300 opacity-60" />
        <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-300" />
      </span>
    )
  }
  if (status === 'done') return <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
  return <XCircle size={13} className="text-red-400 shrink-0" />
}

function RunningDots() {
  return (
    <span className="flex gap-1 items-center">
      {[0, 1, 2].map(i => (
        <span
          key={i}
          className="w-1 h-1 rounded-full bg-cyan-300/70 animate-bounce"
          style={{ animationDelay: `${i * 150}ms` }}
        />
      ))}
    </span>
  )
}

function CommandDisplay({ name, input }: { name: ToolName; input: Record<string, unknown> }) {
  switch (name) {
    case 'bash':
      return (
        <pre className="text-emerald-300/80 text-[11px] leading-relaxed whitespace-pre-wrap break-all">
          {'$ '}{String(input.command ?? '')}
        </pre>
      )
    case 'fs_read':
      return (
        <div className="text-sky-300/80 text-[11px]">
          <span className="text-white/30">read  </span>{String(input.path ?? '')}
        </div>
      )
    case 'fs_write':
      return (
        <div className="text-amber-300/80 text-[11px]">
          <span className="text-white/30">{input.append ? 'append' : 'write'} </span>{String(input.path ?? '')}
          {input.content !== undefined && (
            <pre className="mt-1 text-white/40 text-[10px] max-h-20 overflow-hidden whitespace-pre-wrap break-all">
              {String(input.content).slice(0, 300)}{String(input.content).length > 300 ? '…' : ''}
            </pre>
          )}
        </div>
      )
    case 'web_fetch':
      return (
        <div className="text-cyan-300/80 text-[11px] break-all">
          <span className="text-white/30">GET  </span>{String(input.url ?? '')}
          {input.selector && <div className="text-white/30 mt-0.5">selector: {String(input.selector)}</div>}
        </div>
      )
    case 'web_search':
      return (
        <div className="text-cyan-200/85 text-[11px]">
          <span className="text-white/30">query  </span>
          <span className="text-cyan-100/85">"{String(input.query ?? '')}"</span>
        </div>
      )
    case 'code_exec': {
      const lang = String(input.language ?? 'js')
      const code = String(input.code ?? '')
      return (
        <div>
          <div className="text-white/25 text-[10px] mb-1 uppercase tracking-wider">{lang}</div>
          <pre className="text-orange-300/80 text-[11px] leading-relaxed max-h-32 overflow-hidden whitespace-pre-wrap break-all">
            {code.slice(0, 400)}{code.length > 400 ? '\n…' : ''}
          </pre>
        </div>
      )
    }
    default:
      return (
        <pre className="text-white/50 text-[11px] whitespace-pre-wrap break-all">
          {JSON.stringify(input, null, 2)}
        </pre>
      )
  }
}

function formatInput(name: ToolName, input: Record<string, unknown>): { primary: string } {
  switch (name) {
    case 'bash':       return { primary: `$ ${String(input.command ?? '').split('\n')[0]}` }
    case 'fs_read':    return { primary: String(input.path ?? '') }
    case 'fs_write':   return { primary: String(input.path ?? '') }
    case 'web_fetch':  return { primary: String(input.url ?? '') }
    case 'web_search': return { primary: `"${input.query ?? ''}"` }
    case 'code_exec':  return { primary: String(input.code ?? '').split('\n')[0] }
    default:           return { primary: JSON.stringify(input).slice(0, 70) }
  }
}
