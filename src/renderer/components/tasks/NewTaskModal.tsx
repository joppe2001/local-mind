import React, { useState } from 'react'
import { Bot } from 'lucide-react'
import { useAgentStore } from '../../store/useAgentStore'
import { useTaskStore } from '../../store/useTaskStore'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'

interface NewTaskModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: () => void
}

export function NewTaskModal({ open, onOpenChange, onCreated }: NewTaskModalProps) {
  const { agents } = useAgentStore()
  const { createTask } = useTaskStore()
  const [agentId, setAgentId] = useState('')
  const [title, setTitle] = useState('')
  const [goal, setGoal] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!agentId || !goal.trim()) return
    setLoading(true)
    try {
      await createTask(agentId, title.trim() || goal.slice(0, 60), goal.trim())
      setTitle('')
      setGoal('')
      setAgentId('')
      onOpenChange(false)
      onCreated?.()
    } finally {
      setLoading(false)
    }
  }

  const selectedAgent = agents.find(a => a.id === agentId)

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="New Background Task" maxWidth="max-w-lg">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* Agent selector */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-white/50 uppercase tracking-wider">Agent</label>
          <div className="grid grid-cols-2 gap-1.5">
            {agents.length === 0 ? (
              <p className="col-span-2 text-xs text-white/30 py-2">No agents yet — create one first</p>
            ) : agents.map(agent => (
              <button
                key={agent.id}
                type="button"
                onClick={() => setAgentId(agent.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm text-left transition-all ${
                  agentId === agent.id
                    ? 'bg-purple-600/20 border-purple-500/40 text-white'
                    : 'bg-white/3 border-white/8 text-white/50 hover:text-white/70 hover:bg-white/5'
                }`}
              >
                <Bot size={13} className={agentId === agent.id ? 'text-purple-400' : 'text-white/30'} />
                <span className="truncate">{agent.name}</span>
              </button>
            ))}
          </div>
          {selectedAgent && (
            <p className="text-xs text-white/30 mt-0.5">
              {selectedAgent.modelConfig.provider === 'anthropic' ? 'Anthropic' :
               selectedAgent.modelConfig.provider === 'llama' ? 'Local GGUF' : 'Ollama'} · {selectedAgent.modelConfig.modelId || 'local'}
            </p>
          )}
        </div>

        <Input
          label="Title (optional)"
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Auto-generated from goal if empty"
        />

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-white/50 uppercase tracking-wider">Goal</label>
          <textarea
            value={goal}
            onChange={e => setGoal(e.target.value)}
            rows={5}
            className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 transition-all resize-none"
            placeholder="Describe what the agent should accomplish. It will run autonomously using its tools until the task is done."
            required
          />
        </div>

        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-blue-500/5 border border-blue-500/15">
          <span className="text-blue-400/70 text-xs leading-relaxed">
            The agent will run in the background using its enabled tools. You can continue chatting while it works. Results appear in the Tasks tab.
          </span>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={loading || !agentId || !goal.trim()}>
            {loading ? 'Starting…' : 'Run in Background'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
