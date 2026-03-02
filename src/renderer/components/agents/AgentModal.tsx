import React, { useState, useEffect, useMemo } from 'react'
import { FolderOpen, ChevronDown, ChevronRight, ArrowRight, Brain, Search, RefreshCw, Download, Plus, X } from 'lucide-react'
import { Agent, ToolName, Provider, OllamaInstalledModel } from '../../../shared/types'
import { useAgentStore, DEFAULT_AGENT } from '../../store/useAgentStore'
import { AGENT_TEMPLATES, AgentTemplate } from './AgentTemplates'
import { Modal } from '../ui/Modal'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { ToolToggle } from './ToolToggle'

const TOOL_OPTIONS: ToolName[] = ['bash', 'fs_read', 'fs_write', 'web_fetch', 'web_search', 'code_exec']

const normalizeModelId = (model: string): string => model.trim().toLowerCase()
const getBaseModelId = (model: string): string => normalizeModelId(model.split(':')[0] || model)
const getCanonicalPullTarget = (model: string): string => {
  const trimmed = model.trim()
  if (!trimmed) return ''
  return trimmed.includes(':') ? trimmed : `${trimmed}:latest`
}

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx += 1
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`
}

interface AgentModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingAgent: Agent | null
}

type ModelFilter = 'all' | 'installed' | 'discover'

export function AgentModal({ open, onOpenChange, editingAgent }: AgentModalProps) {
  const { createAgent, updateAgent } = useAgentStore()
  // 'template' step is shown only when creating a new agent
  const [step, setStep] = useState<'template' | 'form'>('template')
  const [name, setName] = useState('')
  const [systemPrompt, setSystemPrompt] = useState('')
  const [provider, setProvider] = useState<Provider>('ollama')
  const [modelId, setModelId] = useState('')
  const [temperature, setTemperature] = useState(0.7)
  const [maxTokens, setMaxTokens] = useState(4096)
  const [enabledTools, setEnabledTools] = useState<ToolName[]>([...DEFAULT_AGENT.enabledTools])
  const [modelPath, setModelPath] = useState('')
  const [topP, setTopP] = useState<string>('')
  const [topK, setTopK] = useState<string>('')
  const [repeatPenalty, setRepeatPenalty] = useState<string>('')
  const [seed, setSeed] = useState<string>('')
  const [contextSize, setContextSize] = useState<string>('')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [templateId, setTemplateId] = useState<string | undefined>(undefined)
  const [memoryEnabled, setMemoryEnabled] = useState(false)
  const [ragEnabled, setRagEnabled] = useState(true)
  const [ragDataSources, setRagDataSources] = useState<string[]>([])
  const [ollamaModels, setOllamaModels] = useState<OllamaInstalledModel[]>([])
  const [ollamaLibraryModels, setOllamaLibraryModels] = useState<string[]>([])
  const [modelSearch, setModelSearch] = useState('')
  const [modelFilter, setModelFilter] = useState<ModelFilter>('all')
  const [pullTarget, setPullTarget] = useState('')
  const [refreshingModels, setRefreshingModels] = useState(false)
  const [ollamaError, setOllamaError] = useState<string | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [downloadingModel, setDownloadingModel] = useState<string | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<{ status: string; completed: number; total: number } | null>(null)
  const [loading, setLoading] = useState(false)

  const downloadedModelSet = useMemo(
    () => new Set(ollamaModels.map(m => normalizeModelId(m.name))),
    [ollamaModels]
  )

  const installedSizeByName = useMemo(() => {
    const sizes = new Map<string, number>()
    for (const model of ollamaModels) {
      sizes.set(normalizeModelId(model.name), model.sizeBytes)
    }
    return sizes
  }, [ollamaModels])

  const installedParamSizeByName = useMemo(() => {
    const params = new Map<string, string>()
    for (const model of ollamaModels) {
      if (!model.parameterSize) continue
      params.set(normalizeModelId(model.name), model.parameterSize)
    }
    return params
  }, [ollamaModels])

  const isModelDownloaded = (candidate: string): boolean => {
    const normalized = normalizeModelId(candidate)
    if (downloadedModelSet.has(normalized)) return true
    const base = getBaseModelId(candidate)
    for (const installed of downloadedModelSet) {
      if (installed === base || installed.startsWith(`${base}:`)) return true
    }
    return false
  }

  const getInstalledSize = (candidate: string): number | undefined => {
    const normalized = normalizeModelId(candidate)
    if (installedSizeByName.has(normalized)) return installedSizeByName.get(normalized)
    const base = getBaseModelId(candidate)
    for (const [name, size] of installedSizeByName.entries()) {
      if (name === base || name.startsWith(`${base}:`)) return size
    }
    return undefined
  }

  const getInstalledParamSize = (candidate: string): string | undefined => {
    const normalized = normalizeModelId(candidate)
    if (installedParamSizeByName.has(normalized)) return installedParamSizeByName.get(normalized)
    const base = getBaseModelId(candidate)
    for (const [name, paramSize] of installedParamSizeByName.entries()) {
      if (name === base || name.startsWith(`${base}:`)) return paramSize
    }
    return undefined
  }

  const mergedOllamaModels = useMemo(() => {
    const unique = new Map<string, {
      id: string
      downloaded: boolean
      source: 'installed' | 'library'
      sizeBytes?: number
      parameterSize?: string
    }>()
    for (const model of ollamaModels) {
      const key = normalizeModelId(model.name)
      unique.set(key, {
        id: model.name,
        downloaded: true,
        source: 'installed',
        sizeBytes: model.sizeBytes,
        parameterSize: model.parameterSize
      })
    }
    for (const model of ollamaLibraryModels) {
      const key = normalizeModelId(model)
      if (unique.has(key)) continue
      unique.set(key, {
        id: model,
        downloaded: isModelDownloaded(model),
        source: 'library',
        sizeBytes: getInstalledSize(model),
        parameterSize: getInstalledParamSize(model)
      })
    }
    return [...unique.values()].sort((a, b) => {
      if (a.downloaded !== b.downloaded) return a.downloaded ? -1 : 1
      return a.id.localeCompare(b.id)
    })
  }, [ollamaModels, ollamaLibraryModels, downloadedModelSet, installedSizeByName, installedParamSizeByName])

  const selectedModelIsDownloaded = provider === 'ollama' && modelId ? isModelDownloaded(modelId) : false
  const selectedModelSize = modelId ? getInstalledSize(modelId) : undefined
  const selectedModelParamSize = modelId ? getInstalledParamSize(modelId) : undefined
  const filteredOllamaModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase()
    return mergedOllamaModels.filter((m) => {
      const filterMatch =
        modelFilter === 'all' ||
        (modelFilter === 'installed' ? m.source === 'installed' : m.source === 'library')
      const searchMatch = !q || m.id.toLowerCase().includes(q)
      return filterMatch && searchMatch
    })
  }, [mergedOllamaModels, modelSearch, modelFilter])
  const installedCount = ollamaModels.length
  const discoverCount = mergedOllamaModels.filter(m => m.source === 'library').length
  const downloadPercent = downloadProgress?.total
    ? Math.max(0, Math.min(100, Math.round((downloadProgress.completed / downloadProgress.total) * 100)))
    : 0

  const loadOllamaData = async () => {
    setRefreshingModels(true)
    try {
      const [installedRes, libraryRes] = await Promise.allSettled([
        window.api.listModels(),
        window.api.listOllamaLibraryModels()
      ])

      if (installedRes.status === 'fulfilled') {
        setOllamaModels(installedRes.value)
        setOllamaError(null)
      } else {
        setOllamaModels([])
        setOllamaError('Cannot connect to Ollama. Is it running?')
      }

      if (libraryRes.status === 'fulfilled') {
        setOllamaLibraryModels(libraryRes.value.map(m => m.name))
      } else {
        setOllamaLibraryModels([])
      }
    } finally {
      setRefreshingModels(false)
    }
  }

  useEffect(() => {
    if (open) {
      setStep(editingAgent ? 'form' : 'template')
      if (editingAgent) {
        setName(editingAgent.name)
        setSystemPrompt(editingAgent.systemPrompt)
        setProvider(editingAgent.modelConfig.provider)
        setModelId(editingAgent.modelConfig.modelId)
        setPullTarget(getCanonicalPullTarget(editingAgent.modelConfig.modelId))
        setModelPath(editingAgent.modelConfig.modelPath || '')
        setTemperature(editingAgent.modelConfig.temperature)
        setMaxTokens(editingAgent.modelConfig.maxTokens)
        setTopP(editingAgent.modelConfig.topP !== undefined ? String(editingAgent.modelConfig.topP) : '')
        setTopK(editingAgent.modelConfig.topK !== undefined ? String(editingAgent.modelConfig.topK) : '')
        setRepeatPenalty(editingAgent.modelConfig.repeatPenalty !== undefined ? String(editingAgent.modelConfig.repeatPenalty) : '')
        setSeed(editingAgent.modelConfig.seed !== undefined ? String(editingAgent.modelConfig.seed) : '')
        setContextSize(editingAgent.modelConfig.contextSize !== undefined ? String(editingAgent.modelConfig.contextSize) : '')
        setEnabledTools([...editingAgent.enabledTools])
        setTemplateId(editingAgent.templateId)
        setMemoryEnabled(editingAgent.memoryEnabled ?? false)
        setRagEnabled(editingAgent.ragEnabled ?? true)
        setRagDataSources(editingAgent.ragDataSources ?? [])
      } else {
        setName(DEFAULT_AGENT.name)
        setSystemPrompt(DEFAULT_AGENT.systemPrompt)
        setProvider(DEFAULT_AGENT.modelConfig.provider)
        setModelId(DEFAULT_AGENT.modelConfig.modelId)
        setPullTarget(getCanonicalPullTarget(DEFAULT_AGENT.modelConfig.modelId))
        setTemperature(DEFAULT_AGENT.modelConfig.temperature)
        setMaxTokens(DEFAULT_AGENT.modelConfig.maxTokens)
        setTopP('')
        setTopK('')
        setRepeatPenalty('')
        setSeed('')
        setContextSize('')
        setAdvancedOpen(false)
        setTemplateId(undefined)
        setMemoryEnabled(false)
        setRagEnabled(true)
        setRagDataSources([])
        setEnabledTools([...DEFAULT_AGENT.enabledTools])
      }

      setModelSearch('')
      setModelFilter('all')
      setDownloadError(null)
      setDownloadingModel(null)
      setDownloadProgress(null)
      loadOllamaData().catch(() => undefined)
    }
  }, [open, editingAgent])

  const toggleTool = (tool: ToolName) => {
    setEnabledTools(prev =>
      prev.includes(tool) ? prev.filter(t => t !== tool) : [...prev, tool]
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const resolvedModelId = modelId || (
        provider === 'ollama' ? 'llama3.2' :
        provider === 'llama' ? modelPath.split('/').pop()?.replace('.gguf', '') || 'local' :
        'claude-3-5-sonnet-20241022'
      )
      const agentData = {
        name: name.trim() || 'Agent',
        systemPrompt,
        modelConfig: {
          provider,
          modelId: resolvedModelId,
          modelPath: provider === 'llama' ? modelPath : undefined,
          temperature,
          maxTokens,
          topP: topP !== '' ? Number(topP) : undefined,
          topK: (provider !== 'anthropic' && topK !== '') ? Number(topK) : undefined,
          repeatPenalty: (provider !== 'anthropic' && repeatPenalty !== '') ? Number(repeatPenalty) : undefined,
          seed: (provider !== 'anthropic' && seed !== '') ? Number(seed) : undefined,
          contextSize: (provider === 'llama' && contextSize !== '') ? Number(contextSize) : undefined,
        },
        enabledTools,
        templateId,
        memoryEnabled,
        ragEnabled,
        ragDataSources: ragDataSources
          .map(s => s.trim())
          .filter(Boolean)
      }
      if (editingAgent) {
        await updateAgent({ ...editingAgent, ...agentData })
      } else {
        await createAgent(agentData)
      }
      onOpenChange(false)
    } finally {
      setLoading(false)
    }
  }

  const selectOllamaModel = (nextModelId: string) => {
    setModelId(nextModelId)
    setPullTarget(getCanonicalPullTarget(nextModelId))
    setDownloadError(null)
  }

  const handleDownloadModel = async (requestedModel?: string) => {
    if (provider !== 'ollama') return
    const selected = (requestedModel || modelId || '').trim()
    if (!selected) return
    const target = requestedModel
      ? getCanonicalPullTarget(requestedModel)
      : (pullTarget.trim() || getCanonicalPullTarget(selected))

    setDownloadError(null)
    setDownloadingModel(selected)
    setDownloadProgress({ status: 'Starting download…', completed: 0, total: 0 })
    try {
      await window.api.pullOllamaModel(target, (event) => {
        setDownloadProgress({
          status: event.status || 'Downloading…',
          completed: event.completed,
          total: event.total
        })
      })
      await loadOllamaData()
      setModelId(target)
      setPullTarget(getCanonicalPullTarget(target))
    } catch (err: any) {
      setDownloadError(err?.message || 'Failed to download model')
    } finally {
      setDownloadingModel(null)
    }
  }

  const applyTemplate = (tpl: AgentTemplate) => {
    setName(tpl.name)
    setSystemPrompt(tpl.systemPrompt)
    setTemperature(tpl.temperature)
    setMaxTokens(tpl.maxTokens)
    setEnabledTools([...tpl.enabledTools])
    setTemplateId(tpl.id === 'blank' ? undefined : tpl.id)
    setStep('form')
  }

  const addDatasetPaths = async () => {
    const result = await window.api.openDatasetPaths()
    if (result.canceled || !result.filePaths?.length) return
    setRagDataSources(prev => {
      const next = [...prev]
      const seen = new Set(prev.map(p => p.toLowerCase()))
      for (const path of result.filePaths) {
        const normalized = path.trim()
        if (!normalized) continue
        const key = normalized.toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)
        next.push(normalized)
      }
      return next
    })
  }

  const removeDatasetPath = (path: string) => {
    setRagDataSources(prev => prev.filter(p => p !== path))
  }

  // ── Template picker step ───────────────────────────────────────────────────
  if (step === 'template') {
    return (
      <Modal open={open} onOpenChange={onOpenChange} title="New Agent" maxWidth="max-w-3xl">
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-600/30 bg-slate-900/45 px-4 py-3">
            <p className="text-[11px] uppercase tracking-[0.16em] text-slate-300/55">Template Library</p>
            <p className="mt-1 text-sm text-slate-200/85">Choose a starting point. You can customize every setting in the next step.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {AGENT_TEMPLATES.map(tpl => (
              <button
                key={tpl.id}
                onClick={() => applyTemplate(tpl)}
                className="group text-left rounded-xl border border-slate-600/30 bg-slate-900/50 hover:border-cyan-300/40 hover:bg-cyan-500/8 transition-all duration-200 p-4"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 shrink-0 rounded-xl bg-slate-800/80 border border-slate-600/35 flex items-center justify-center text-xl shadow-[0_8px_18px_rgba(2,6,23,0.32)]">
                    {tpl.emoji}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-100 group-hover:text-white transition-colors">{tpl.label}</p>
                      <span className="text-[10px] px-2 py-0.5 rounded-full border border-slate-500/35 bg-slate-800/70 text-slate-300/80">
                        {tpl.enabledTools.length > 0 ? `${tpl.enabledTools.length} tools` : 'No tools'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-300/72 leading-relaxed">{tpl.description}</p>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-[11px] text-slate-400/75">{tpl.maxTokens} max tokens</span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-cyan-200/90 group-hover:text-cyan-100 transition-colors">
                    Use template
                    <ArrowRight size={13} />
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </Modal>
    )
  }

  // ── Form step ─────────────────────────────────────────────────────────────
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editingAgent ? 'Edit Agent' : 'Create Agent'}
      maxWidth="max-w-4xl"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="rounded-xl border border-slate-600/30 bg-slate-900/45 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] uppercase tracking-[0.16em] text-slate-300/55">Identity</p>
            <span className="text-[10px] px-2 py-0.5 rounded-full border border-slate-500/35 bg-slate-800/70 text-slate-300/80">
              {templateId ? `Template: ${templateId.replace('_', ' ')}` : 'Custom'}
            </span>
          </div>
          <Input
            label="Name"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="My Agent"
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-300/75 uppercase tracking-wider">System Prompt</label>
            <textarea
              value={systemPrompt}
              onChange={e => setSystemPrompt(e.target.value)}
              rows={5}
              className="w-full rounded-lg bg-slate-900/70 border border-slate-600/35 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400/75 focus:outline-none focus:ring-2 focus:ring-cyan-400/45 focus:border-cyan-300/45 transition-all resize-none"
              placeholder="You are a helpful assistant..."
            />
            <p className="text-[11px] text-slate-400/70">Define behavior, guardrails, and tone. Keep instructions clear and explicit.</p>
          </div>
        </div>

        {/* Model config */}
        <div className="flex flex-col gap-3 p-4 rounded-xl border border-slate-600/30 bg-slate-900/45">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-medium text-slate-300/75 uppercase tracking-[0.16em]">Model + Runtime</p>
            {provider === 'ollama' && (
              <span className="text-[10px] px-2 py-0.5 rounded-full border border-slate-500/35 bg-slate-800/70 text-slate-300/80">
                {installedCount} installed · {discoverCount} discover
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {([
              { id: 'ollama', label: 'Ollama' },
              { id: 'anthropic', label: 'Anthropic' },
              { id: 'llama', label: 'Local GGUF' }
            ] as { id: Provider; label: string }[]).map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setProvider(id)
                  if (id === 'ollama') {
                    const fallback = mergedOllamaModels[0]?.id || 'llama3.2'
                    selectOllamaModel(provider === 'ollama' && modelId ? modelId : fallback)
                  }
                  else if (id === 'anthropic') setModelId('claude-3-5-sonnet-20241022')
                  else setModelId('')
                }}
                className={`py-2 rounded-lg text-sm transition-all ${
                  provider === id
                    ? 'bg-cyan-500/15 border border-cyan-300/40 text-cyan-100'
                    : 'bg-slate-900/65 border border-slate-600/35 text-slate-300/70 hover:text-slate-100 hover:border-slate-500/55'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {provider === 'ollama' && (
            <>
              {ollamaError && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-red-500/12 border border-red-500/25">
                  <span className="text-red-300 text-xs leading-relaxed">{ollamaError}</span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400/70" />
                  <input
                    type="text"
                    value={modelSearch}
                    onChange={e => setModelSearch(e.target.value)}
                    placeholder="Search Ollama models"
                    className="w-full rounded-lg bg-slate-900/70 border border-slate-600/35 pl-8 pr-3 py-2 text-xs text-slate-100 placeholder:text-slate-400/75 focus:outline-none focus:ring-2 focus:ring-cyan-400/45 focus:border-cyan-300/45"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => { void loadOllamaData() }}
                  disabled={refreshingModels}
                  className="px-2.5 py-2 rounded-lg bg-slate-900/65 border border-slate-600/35 text-xs text-slate-300/75 hover:text-slate-100 hover:border-cyan-300/45 hover:bg-slate-800/80 transition-all disabled:opacity-60"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <RefreshCw size={12} className={refreshingModels ? 'animate-spin' : ''} />
                    Refresh
                  </span>
                </button>
              </div>

              <div className="flex gap-1.5 text-[11px]">
                {([
                  { id: 'all', label: `All (${mergedOllamaModels.length})` },
                  { id: 'installed', label: `Installed (${installedCount})` },
                  { id: 'discover', label: `Discover (${discoverCount})` }
                ] as { id: ModelFilter; label: string }[]).map(filter => (
                  <button
                    key={filter.id}
                    type="button"
                    onClick={() => setModelFilter(filter.id)}
                    className={`px-2 py-1 rounded-md border transition-colors ${
                      modelFilter === filter.id
                        ? 'border-cyan-300/40 bg-cyan-500/15 text-cyan-100'
                        : 'border-slate-600/35 bg-slate-900/65 text-slate-300/75 hover:text-slate-100 hover:border-slate-500/55'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>

              {mergedOllamaModels.length > 0 ? (
                <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-600/35 bg-slate-950/45">
                  {filteredOllamaModels.length === 0 ? (
                    <div className="px-3 py-2.5 text-xs text-slate-300/65">No models match your filter.</div>
                  ) : (
                    filteredOllamaModels.map((m) => {
                      const selected = normalizeModelId(modelId) === normalizeModelId(m.id)
                      return (
                        <div key={m.id} className="flex items-center gap-2 px-2 py-1.5 border-b border-slate-700/35 last:border-b-0">
                          <button
                            type="button"
                            onClick={() => selectOllamaModel(m.id)}
                            className={`flex-1 text-left rounded-md px-2 py-1.5 transition-colors ${
                              selected ? 'bg-cyan-500/15 border border-cyan-300/40' : 'hover:bg-slate-800/60 border border-transparent'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-mono text-slate-100/90 truncate">{m.id}</span>
                              <div className="flex items-center gap-1">
                                {typeof m.sizeBytes === 'number' && m.sizeBytes > 0 && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-200/80">
                                    {formatBytes(m.sizeBytes)}
                                  </span>
                                )}
                                {m.parameterSize && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-200">
                                    {m.parameterSize}
                                  </span>
                                )}
                                <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                                  m.downloaded ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
                                }`}>
                                  {m.downloaded ? 'Installed' : 'Not installed'}
                                </span>
                                {m.source === 'library' && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-300/80">Library</span>
                                )}
                              </div>
                            </div>
                          </button>
                          {!m.downloaded && (
                            <button
                              type="button"
                              onClick={() => {
                                selectOllamaModel(m.id)
                                void handleDownloadModel(m.id)
                              }}
                              disabled={downloadingModel !== null}
                              className="px-2 py-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 text-[11px] hover:bg-emerald-500/20 disabled:opacity-60"
                            >
                              {downloadingModel === m.id ? 'Downloading…' : 'Download'}
                            </button>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
              ) : (
                <Input
                  label="Model ID"
                  value={modelId}
                  onChange={e => {
                    setModelId(e.target.value)
                    setPullTarget(getCanonicalPullTarget(e.target.value))
                  }}
                  placeholder="llama3.2:latest"
                />
              )}

              {modelId && (
                <div className="p-3 rounded-xl border border-slate-600/35 bg-slate-900/70 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-300/70">Selected model</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                      selectedModelIsDownloaded ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'
                    }`}>
                      {selectedModelIsDownloaded ? 'Ready' : 'Needs download'}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-slate-100/90 truncate">{modelId}</div>
                  {selectedModelParamSize && (
                    <div className="text-[11px] text-slate-300/70">Params: {selectedModelParamSize}</div>
                  )}
                  {typeof selectedModelSize === 'number' && selectedModelSize > 0 && (
                    <div className="text-[11px] text-slate-300/70">Size: {formatBytes(selectedModelSize)}</div>
                  )}

                  {!selectedModelIsDownloaded && (
                    <>
                      <div className="flex flex-col gap-1">
                        <label className="text-[11px] text-slate-300/70">Pull target (editable)</label>
                        <input
                          type="text"
                          value={pullTarget}
                          onChange={e => setPullTarget(e.target.value)}
                          placeholder="qwen3:latest"
                          className="w-full rounded-lg bg-slate-900/70 border border-slate-600/35 px-2.5 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-400/75 focus:outline-none focus:ring-2 focus:ring-cyan-400/45 focus:border-cyan-300/45"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => { void handleDownloadModel() }}
                        disabled={downloadingModel !== null || !pullTarget.trim() || !!ollamaError}
                        className="w-full px-3 py-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 text-xs hover:bg-emerald-500/15 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Download size={12} />
                          {downloadingModel === modelId ? 'Downloading…' : 'Download and use'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}

              {downloadProgress && downloadingModel && (
                <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-slate-900/65 border border-slate-600/35">
                  <div className="flex items-center justify-between text-[11px] text-slate-300/70">
                    <span className="truncate">{downloadProgress.status}</span>
                    <span>{downloadProgress.total > 0 ? `${downloadPercent}%` : '...'}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-700/55 overflow-hidden">
                    {downloadProgress.total > 0 ? (
                      <div className="h-full bg-emerald-400/80 transition-all duration-150" style={{ width: `${downloadPercent}%` }} />
                    ) : (
                      <div className="h-full w-1/3 bg-emerald-400/50 animate-pulse" />
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400/75">
                    {downloadProgress.total > 0
                      ? `${formatBytes(downloadProgress.completed)} / ${formatBytes(downloadProgress.total)}`
                      : downloadProgress.status}
                  </div>
                </div>
              )}

              {downloadError && (
                <div className="text-xs text-red-400/90">{downloadError}</div>
              )}
            </>
          )}

          {provider === 'anthropic' && (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs text-slate-300/75">Model</label>
              <select
                value={modelId}
                onChange={e => setModelId(e.target.value)}
                className="w-full rounded-lg bg-slate-900/70 border border-slate-600/35 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-cyan-400/45 focus:border-cyan-300/45"
              >
                <option value="claude-opus-4-6">Claude Opus 4.6</option>
                <option value="claude-sonnet-4-6">Claude Sonnet 4.6</option>
                <option value="claude-haiku-4-5-20251001">Claude Haiku 4.5</option>
                <option value="claude-3-5-sonnet-20241022">Claude 3.5 Sonnet</option>
                <option value="claude-3-5-haiku-20241022">Claude 3.5 Haiku</option>
              </select>
            </div>
          )}

          {provider === 'llama' && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs text-slate-300/75">GGUF Model File</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={modelPath}
                    onChange={e => setModelPath(e.target.value)}
                    placeholder="/path/to/model.gguf"
                    className="flex-1 rounded-lg bg-slate-900/70 border border-slate-600/35 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400/70 focus:outline-none focus:ring-2 focus:ring-cyan-400/45 focus:border-cyan-300/45 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const result = await window.api.openGGUFFile()
                      if (!result.canceled && result.filePaths[0]) {
                        setModelPath(result.filePaths[0])
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900/65 border border-slate-600/35 text-xs text-slate-300/80 hover:text-slate-100 hover:border-cyan-300/45 transition-all"
                  >
                    <FolderOpen size={12} />
                    Browse
                  </button>
                </div>
              </div>
              <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-500/8 border border-amber-500/22">
                <span className="text-amber-400/80 text-[10px] leading-relaxed">
                  Loads directly via llama.cpp with Metal GPU. Tool calling works on models trained for it — Qwen2.5, Llama 3.1+, Mistral Nemo, Gemma 3, etc. Enable tools below.
                </span>
              </div>
            </div>
          )}

          <div className="flex gap-3">
            <div className="flex-1 flex flex-col gap-1">
              <label className="text-xs text-slate-300/75">Temperature: {temperature}</label>
              <input
                type="range" min="0" max="2" step="0.1"
                value={temperature}
                onChange={e => setTemperature(Number(e.target.value))}
                className="accent-cyan-400"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-slate-300/75">Max tokens</label>
              <input
                type="number" min="256" max="32768" step="256"
                value={maxTokens}
                onChange={e => setMaxTokens(Number(e.target.value))}
                className="w-28 rounded-md bg-slate-900/70 border border-slate-600/35 px-2 py-1 text-sm text-slate-100 focus:outline-none focus:ring-1 focus:ring-cyan-400/45 focus:border-cyan-300/45"
              />
            </div>
          </div>

          {/* Advanced sampling params */}
          <div>
            <button
              type="button"
              onClick={() => setAdvancedOpen(v => !v)}
              className="flex items-center gap-1.5 text-xs text-slate-300/70 hover:text-slate-100 transition-colors"
            >
              {advancedOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              Advanced
            </button>

            {advancedOpen && (
              <div className="mt-2.5 flex flex-col gap-2.5 p-3 rounded-xl border border-slate-600/35 bg-slate-950/45">
                {/* Top P — all providers */}
                <div className="flex flex-col gap-1">
                  <label className="text-xs text-slate-300/75">
                    Top P{topP !== '' ? `: ${topP}` : ' (default)'}
                    <span className="ml-1 text-slate-400/65">nucleus sampling</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="range" min="0" max="1" step="0.01"
                      value={topP !== '' ? Number(topP) : 1}
                      onChange={e => setTopP(e.target.value)}
                      className="flex-1 accent-cyan-400"
                    />
                    <button
                      type="button"
                      onClick={() => setTopP('')}
                      className="text-[10px] text-slate-400/70 hover:text-slate-100 transition-colors shrink-0"
                    >reset</button>
                  </div>
                </div>

                {/* Top K — Ollama + Llama only */}
                {provider !== 'anthropic' && (
                  <div className="flex gap-3">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs text-slate-300/75">Top K <span className="text-slate-400/65">(0 = off)</span></label>
                      <input
                        type="number" min="0" max="200" step="1"
                        placeholder="default"
                        value={topK}
                        onChange={e => setTopK(e.target.value)}
                        className="w-24 rounded-md bg-slate-900/70 border border-slate-600/35 px-2 py-1 text-sm text-slate-100 placeholder:text-slate-400/70 focus:outline-none focus:ring-1 focus:ring-cyan-400/45 focus:border-cyan-300/45"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs text-slate-300/75">Repeat Penalty</label>
                      <input
                        type="number" min="0.5" max="2" step="0.05"
                        placeholder="default"
                        value={repeatPenalty}
                        onChange={e => setRepeatPenalty(e.target.value)}
                        className="w-24 rounded-md bg-slate-900/70 border border-slate-600/35 px-2 py-1 text-sm text-slate-100 placeholder:text-slate-400/70 focus:outline-none focus:ring-1 focus:ring-cyan-400/45 focus:border-cyan-300/45"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs text-slate-300/75">Seed <span className="text-slate-400/65">(reproducible)</span></label>
                      <input
                        type="number" min="0" step="1"
                        placeholder="random"
                        value={seed}
                        onChange={e => setSeed(e.target.value)}
                        className="w-24 rounded-md bg-slate-900/70 border border-slate-600/35 px-2 py-1 text-sm text-slate-100 placeholder:text-slate-400/70 focus:outline-none focus:ring-1 focus:ring-cyan-400/45 focus:border-cyan-300/45"
                      />
                    </div>
                  </div>
                )}

                {/* Context size — Llama only */}
                {provider === 'llama' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs text-slate-300/75">
                      Context Size <span className="text-slate-400/65">(tokens, overrides model default)</span>
                    </label>
                    <input
                      type="number" min="512" max="131072" step="512"
                      placeholder="model default"
                      value={contextSize}
                      onChange={e => setContextSize(e.target.value)}
                      className="w-36 rounded-md bg-slate-900/70 border border-slate-600/35 px-2 py-1 text-sm text-slate-100 placeholder:text-slate-400/70 focus:outline-none focus:ring-1 focus:ring-cyan-400/45 focus:border-cyan-300/45"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Tools */}
        <div className="flex flex-col gap-2 p-4 rounded-xl border border-slate-600/30 bg-slate-900/45">
          <p className="text-[11px] font-medium text-slate-300/75 uppercase tracking-[0.16em]">Tools</p>
          <p className="text-[11px] text-slate-400/70">Choose which capabilities this agent can call during a chat.</p>
          <div className="flex flex-wrap gap-2">
            {TOOL_OPTIONS.map(tool => (
              <ToolToggle
                key={tool}
                tool={tool}
                enabled={enabledTools.includes(tool)}
                onToggle={() => toggleTool(tool)}
              />
            ))}
          </div>
        </div>

        {/* Memory */}
        <button
          type="button"
          onClick={() => setMemoryEnabled(v => !v)}
          className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left transition-all ${
            memoryEnabled
              ? 'bg-cyan-500/14 border-cyan-300/35 text-cyan-100'
              : 'bg-slate-900/45 border-slate-600/30 text-slate-300/75 hover:border-slate-500/55 hover:text-slate-100'
          }`}
        >
          <Brain size={14} className={memoryEnabled ? 'text-cyan-300' : 'text-slate-400/70'} />
          <div className="flex-1">
            <p className="text-xs font-medium leading-none mb-0.5">Memory</p>
            <p className="text-[11px] text-slate-400/75 leading-relaxed">
              Agent remembers facts across conversations and can save new ones automatically.
            </p>
          </div>
          <div className={`w-9 h-5 rounded-full transition-all shrink-0 ${memoryEnabled ? 'bg-cyan-400/75' : 'bg-slate-700/70'}`}>
            <div className={`w-4 h-4 rounded-full bg-white mt-0.5 transition-all duration-200 ${memoryEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
          </div>
        </button>

        {/* RAG Dataset */}
        <div className="flex flex-col gap-2 p-4 rounded-xl bg-slate-900/45 border border-slate-600/30">
          <button
            type="button"
            onClick={() => setRagEnabled(v => !v)}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border text-left transition-all ${
              ragEnabled
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : 'bg-slate-900/45 border-slate-600/30 text-slate-300/75 hover:border-slate-500/55 hover:text-slate-100'
            }`}
          >
            <Brain size={14} className={ragEnabled ? 'text-emerald-300' : 'text-slate-400/70'} />
            <div className="flex-1">
              <p className="text-xs font-medium leading-none mb-0.5">RAG Grounding</p>
              <p className="text-[11px] text-slate-400/75 leading-relaxed">
                Retrieve from your dataset before answering. Add files/folders below.
              </p>
            </div>
            <div className={`w-9 h-5 rounded-full transition-all shrink-0 ${ragEnabled ? 'bg-emerald-500/80' : 'bg-slate-700/70'}`}>
              <div className={`w-4 h-4 rounded-full bg-white mt-0.5 transition-all duration-200 ${ragEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
            </div>
          </button>

          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-300/75">
              Dataset sources ({ragDataSources.length})
            </p>
            <button
              type="button"
              onClick={() => { void addDatasetPaths() }}
              className="px-2 py-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-[11px] hover:bg-emerald-500/20 transition-all"
            >
              <span className="inline-flex items-center gap-1">
                <Plus size={11} />
                Add files/folders
              </span>
            </button>
          </div>

          {ragDataSources.length === 0 ? (
            <p className="text-[11px] text-slate-400/75">No dataset selected yet.</p>
          ) : (
            <div className="max-h-28 overflow-y-auto rounded-md border border-slate-600/35 bg-slate-950/45">
              {ragDataSources.map(path => (
                <div key={path} className="flex items-center gap-2 px-2 py-1.5 border-b border-slate-700/35 last:border-b-0">
                  <span className="text-[11px] text-slate-200/85 truncate flex-1 font-mono">{path}</span>
                  <button
                    type="button"
                    onClick={() => removeDatasetPath(path)}
                    className="p-1 rounded hover:bg-red-500/15 text-slate-400/75 hover:text-red-300 transition-colors"
                    aria-label="Remove dataset path"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          {!editingAgent && (
            <button
              type="button"
              onClick={() => setStep('template')}
              className="text-xs text-slate-300/70 hover:text-slate-100 transition-colors"
            >
              ← Templates
            </button>
          )}
          <div className={`flex gap-2 ${editingAgent ? 'ml-auto' : ''}`}>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={loading}>
              {loading ? 'Saving…' : editingAgent ? 'Save Changes' : 'Create Agent'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
