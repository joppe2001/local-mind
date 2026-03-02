import React, { useState, useEffect, useCallback } from 'react'
import { useSettingsStore } from '../../store/useSettingsStore'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Eye, EyeOff, MemoryStick, Loader, RefreshCw } from 'lucide-react'

interface SettingsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface LoadedModel {
  name: string
  sizeBytes: number
  expiresAt: string
}

const KEEP_ALIVE_OPTIONS = [
  { value: '0',   label: 'Unload immediately after response' },
  { value: '1m',  label: '1 minute' },
  { value: '5m',  label: '5 minutes (default)' },
  { value: '15m', label: '15 minutes' },
  { value: '30m', label: '30 minutes' },
  { value: '-1',  label: 'Never unload' },
]

function formatBytes(bytes: number): string {
  if (bytes === 0) return '—'
  const gb = bytes / (1024 ** 3)
  if (gb >= 1) return `${gb.toFixed(1)} GB`
  const mb = bytes / (1024 ** 2)
  return `${mb.toFixed(0)} MB`
}

function formatExpiry(iso: string): string {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    const diffMs = d.getTime() - Date.now()
    if (diffMs <= 0) return 'expiring…'
    const mins = Math.round(diffMs / 60000)
    if (mins < 1) return '< 1 min'
    return `${mins} min`
  } catch {
    return ''
  }
}

export function SettingsModal({ open, onOpenChange }: SettingsModalProps) {
  const { settings, saveSettings } = useSettingsStore()
  const [anthropicApiKey, setAnthropicApiKey] = useState('')
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState('')
  const [ollamaKeepAlive, setOllamaKeepAlive] = useState('5m')
  const [showKey, setShowKey] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  const [loadedModels, setLoadedModels] = useState<LoadedModel[]>([])
  const [loadedLlamaModels, setLoadedLlamaModels] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [unloading, setUnloading] = useState<string | null>(null)
  const [unloadFeedback, setUnloadFeedback] = useState<{ model: string; ok: boolean } | null>(null)

  const refreshLoadedModels = useCallback(async () => {
    setLoadingModels(true)
    try {
      const [ollama, llama] = await Promise.allSettled([
        window.api.listLoadedModels(),
        window.api.listLoadedLlamaModels()
      ])
      setLoadedModels(ollama.status === 'fulfilled' ? ollama.value : [])
      setLoadedLlamaModels(llama.status === 'fulfilled' ? llama.value : [])
    } finally {
      setLoadingModels(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      setAnthropicApiKey(settings.anthropicApiKey)
      setOllamaBaseUrl(settings.ollamaBaseUrl)
      setOllamaKeepAlive(settings.ollamaKeepAlive ?? '5m')
      setSaved(false)
      setUnloadFeedback(null)
      refreshLoadedModels()
    }
  }, [open, settings, refreshLoadedModels])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      await saveSettings({ ...settings, anthropicApiKey, ollamaBaseUrl, ollamaKeepAlive })
      setSaved(true)
      setTimeout(() => onOpenChange(false), 800)
    } finally {
      setSaving(false)
    }
  }

  const handleUnload = async (modelName: string) => {
    setUnloading(modelName)
    setUnloadFeedback(null)
    try {
      await window.api.unloadModel(modelName)
      setUnloadFeedback({ model: modelName, ok: true })
      setTimeout(refreshLoadedModels, 800)
    } catch {
      setUnloadFeedback({ model: modelName, ok: false })
    } finally {
      setUnloading(null)
    }
  }

  const handleUnloadLlama = async (modelPath: string) => {
    const label = modelPath.split('/').pop() ?? modelPath
    setUnloading(modelPath)
    setUnloadFeedback(null)
    try {
      await window.api.unloadLlamaModel(modelPath)
      setUnloadFeedback({ model: label, ok: true })
      setTimeout(refreshLoadedModels, 400)
    } catch {
      setUnloadFeedback({ model: label, ok: false })
    } finally {
      setUnloading(null)
    }
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Settings">
      <form onSubmit={handleSave} className="flex flex-col gap-5">
        {/* Anthropic API Key */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-white/50 uppercase tracking-wider">Anthropic API Key</label>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              value={anthropicApiKey}
              onChange={e => setAnthropicApiKey(e.target.value)}
              placeholder="sk-ant-..."
              className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 pr-10 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 transition-all"
            />
            <button
              type="button"
              onClick={() => setShowKey(!showKey)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
            >
              {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <p className="text-xs text-white/30">Required to use Anthropic Claude models.</p>
        </div>

        {/* Ollama Base URL */}
        <Input
          label="Ollama Base URL"
          value={ollamaBaseUrl}
          onChange={e => setOllamaBaseUrl(e.target.value)}
          placeholder="http://localhost:11434"
        />

        {/* Keep-alive */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-white/50 uppercase tracking-wider">Ollama Keep-Alive</label>
          <select
            value={ollamaKeepAlive}
            onChange={e => setOllamaKeepAlive(e.target.value)}
            className="w-full rounded-lg bg-white/5 border border-white/10 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500/50 transition-all appearance-none"
          >
            {KEEP_ALIVE_OPTIONS.map(o => (
              <option key={o.value} value={o.value} className="bg-[#1c1c1c] text-white">
                {o.label}
              </option>
            ))}
          </select>
          <p className="text-xs text-white/30">
            How long Ollama keeps a model in RAM after the last request.
          </p>
        </div>

        {/* Loaded models / free memory */}
        <div className="flex flex-col gap-2 border border-white/8 rounded-lg p-3 bg-white/2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <MemoryStick size={13} className="text-white/40" />
              <span className="text-xs font-medium text-white/50 uppercase tracking-wider">In Memory</span>
              {(loadedModels.length + loadedLlamaModels.length) > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300/70 font-mono">
                  {loadedModels.length + loadedLlamaModels.length}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={refreshLoadedModels}
              disabled={loadingModels}
              className="p-1 rounded hover:bg-white/8 text-white/30 hover:text-white/60 transition-colors disabled:opacity-40"
              title="Refresh"
            >
              <RefreshCw size={12} className={loadingModels ? 'animate-spin' : ''} />
            </button>
          </div>

          {loadingModels && loadedModels.length === 0 && loadedLlamaModels.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-white/30 py-1">
              <Loader size={11} className="animate-spin" /> Checking…
            </div>
          ) : loadedModels.length === 0 && loadedLlamaModels.length === 0 ? (
            <p className="text-xs text-white/25 py-1">No models currently in memory.</p>
          ) : (
            <div className="flex flex-col gap-1.5 mt-0.5">
              {/* Ollama models */}
              {loadedModels.map(model => (
                <div key={model.name} className="flex items-center gap-2 py-0.5">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[9px] px-1 py-0.5 rounded bg-emerald-500/15 text-emerald-400/70 font-mono uppercase tracking-wide shrink-0">Ollama</span>
                      <span className="text-xs font-mono text-white/70 truncate">{model.name}</span>
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 ml-0.5">
                      <span className="text-[10px] font-mono text-emerald-400/60">{formatBytes(model.sizeBytes)}</span>
                      {model.expiresAt && (
                        <span className="text-[10px] text-white/25">expires in {formatExpiry(model.expiresAt)}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleUnload(model.name)}
                    disabled={unloading === model.name}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-white/5 border border-white/10 hover:bg-red-500/15 hover:border-red-500/30 hover:text-red-300 text-white/50 transition-all disabled:opacity-50 shrink-0"
                  >
                    {unloading === model.name
                      ? <><Loader size={11} className="animate-spin" /> Unloading…</>
                      : 'Unload'
                    }
                  </button>
                </div>
              ))}

              {/* GGUF / llama.cpp models */}
              {loadedLlamaModels.map(modelPath => {
                const label = modelPath.split('/').pop() ?? modelPath
                return (
                  <div key={modelPath} className="flex items-center gap-2 py-0.5">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] px-1 py-0.5 rounded bg-amber-500/15 text-amber-400/70 font-mono uppercase tracking-wide shrink-0">GGUF</span>
                        <span className="text-xs font-mono text-white/70 truncate" title={modelPath}>{label}</span>
                      </div>
                      <span className="text-[10px] text-white/25 ml-0.5 truncate block" title={modelPath}>{modelPath}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUnloadLlama(modelPath)}
                      disabled={unloading === modelPath}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-white/5 border border-white/10 hover:bg-red-500/15 hover:border-red-500/30 hover:text-red-300 text-white/50 transition-all disabled:opacity-50 shrink-0"
                    >
                      {unloading === modelPath
                        ? <><Loader size={11} className="animate-spin" /> Unloading…</>
                        : 'Unload'
                      }
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {unloadFeedback && (
            <p className={`text-xs mt-0.5 ${unloadFeedback.ok ? 'text-emerald-400/80' : 'text-red-400/80'}`}>
              {unloadFeedback.ok
                ? `✓ ${unloadFeedback.model} unloaded`
                : `✗ Failed to unload ${unloadFeedback.model}`
              }
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saved ? '✓ Saved' : saving ? 'Saving…' : 'Save Settings'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
