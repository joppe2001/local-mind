import React, { useEffect, useState, useRef } from 'react'
import { Brain, X, Trash2, Plus, ChevronDown } from 'lucide-react'
import { useMemoryStore } from '../../store/useMemoryStore'

interface MemoryPanelProps {
  agentId: string
  agentName: string
}

export function MemoryButton({ agentId, agentName }: MemoryPanelProps) {
  const [open, setOpen] = useState(false)
  const { memoriesByAgent, loadMemories } = useMemoryStore()
  const count = (memoriesByAgent[agentId] ?? []).length

  useEffect(() => {
    loadMemories(agentId)
  }, [agentId]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-1.5 px-2 py-1 rounded-md text-white/35 hover:text-white/70 hover:bg-white/6 transition-all text-xs"
        title="Agent memories"
      >
        <Brain size={12} />
        {count > 0 && (
          <span className="text-purple-400/80">{count}</span>
        )}
      </button>

      {open && (
        <MemoryDropdown agentId={agentId} agentName={agentName} onClose={() => setOpen(false)} />
      )}
    </div>
  )
}

function MemoryDropdown({ agentId, agentName, onClose }: MemoryPanelProps & { onClose: () => void }) {
  const { memoriesByAgent, addMemory, deleteMemory, clearMemories } = useMemoryStore()
  const memories = memoriesByAgent[agentId] ?? []
  const [draft, setDraft] = useState('')
  const [adding, setAdding] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  useEffect(() => {
    if (adding) setTimeout(() => inputRef.current?.focus(), 50)
  }, [adding])

  const handleAdd = async () => {
    const content = draft.trim()
    if (!content) return
    await addMemory(agentId, content)
    setDraft('')
    setAdding(false)
  }

  return (
    <div
      ref={panelRef}
      className="absolute right-0 top-8 z-50 w-80 rounded-xl bg-[#1e1e1e] border border-white/10 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/6">
        <div className="flex items-center gap-2">
          <Brain size={13} className="text-purple-400" />
          <span className="text-xs font-semibold text-white/80">{agentName} memories</span>
        </div>
        <div className="flex items-center gap-1">
          {memories.length > 0 && (
            <button
              onClick={() => clearMemories(agentId)}
              className="text-[10px] text-white/25 hover:text-red-400/70 transition-colors px-1"
              title="Clear all memories"
            >
              Clear all
            </button>
          )}
          <button onClick={onClose} className="p-1 text-white/25 hover:text-white/60 transition-colors">
            <X size={12} />
          </button>
        </div>
      </div>

      {/* Memory list */}
      <div className="max-h-60 overflow-y-auto">
        {memories.length === 0 && !adding ? (
          <div className="px-4 py-6 text-center">
            <Brain size={20} className="text-white/15 mx-auto mb-2" />
            <p className="text-xs text-white/30">No memories yet.</p>
            <p className="text-[11px] text-white/20 mt-0.5">
              The agent will remember things automatically, or you can add them manually.
            </p>
          </div>
        ) : (
          <div className="py-1">
            {memories.map(m => (
              <div
                key={m.id}
                className="flex items-start gap-2.5 px-3 py-2 hover:bg-white/3 group transition-colors"
              >
                <span className="text-purple-400/50 text-xs mt-0.5 shrink-0">•</span>
                <p className="text-xs text-white/70 flex-1 leading-relaxed">{m.content}</p>
                <button
                  onClick={() => deleteMemory(agentId, m.id)}
                  className="text-white/0 group-hover:text-white/30 hover:!text-red-400 transition-colors shrink-0 mt-0.5"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add memory */}
      <div className="border-t border-white/6 px-3 py-2">
        {adding ? (
          <div className="flex gap-2">
            <input
              ref={inputRef}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleAdd(); if (e.key === 'Escape') setAdding(false) }}
              placeholder="e.g. Prefers TypeScript over JavaScript"
              className="flex-1 bg-white/5 border border-white/10 rounded-md px-2.5 py-1.5 text-xs text-white placeholder:text-white/25 focus:outline-none focus:ring-1 focus:ring-purple-500/50"
            />
            <button
              onClick={handleAdd}
              disabled={!draft.trim()}
              className="px-2.5 py-1.5 rounded-md bg-purple-600 hover:bg-purple-500 disabled:bg-white/5 disabled:text-white/20 text-xs text-white transition-all"
            >
              Save
            </button>
          </div>
        ) : (
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 text-xs text-white/35 hover:text-white/60 transition-colors w-full py-0.5"
          >
            <Plus size={11} />
            Add memory manually
          </button>
        )}
      </div>
    </div>
  )
}
