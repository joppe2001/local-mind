import React from 'react'
import { ToolName } from '../../../shared/types'
import { cn } from '../../lib/utils'
import { Terminal, FileText, Globe, Search, Code, FolderOpen } from 'lucide-react'

const TOOL_META: Record<ToolName, { label: string; icon: React.ReactNode; color: string }> = {
  bash: { label: 'Bash', icon: <Terminal size={11} />, color: 'text-emerald-400' },
  fs_read: { label: 'FS Read', icon: <FileText size={11} />, color: 'text-blue-400' },
  fs_write: { label: 'FS Write', icon: <FolderOpen size={11} />, color: 'text-yellow-400' },
  web_fetch: { label: 'Web Fetch', icon: <Globe size={11} />, color: 'text-cyan-400' },
  web_search: { label: 'Web Search', icon: <Search size={11} />, color: 'text-pink-400' },
  code_exec: { label: 'Code Exec', icon: <Code size={11} />, color: 'text-orange-400' }
}

interface ToolToggleProps {
  tool: ToolName
  enabled: boolean
  onToggle: () => void
}

export function ToolToggle({ tool, enabled, onToggle }: ToolToggleProps) {
  const meta = TOOL_META[tool]

  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-all duration-200',
        enabled
          ? 'bg-cyan-500/14 border-cyan-300/35 text-slate-100 shadow-[0_8px_18px_rgba(8,47,73,0.24)]'
          : 'bg-slate-900/45 border-slate-600/30 text-slate-300/65 hover:text-slate-100 hover:border-slate-500/45'
      )}
    >
      <span className={enabled ? meta.color : 'text-slate-400/65'}>{meta.icon}</span>
      {meta.label}
    </button>
  )
}
