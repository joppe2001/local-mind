import React, { useRef, useState, useEffect, KeyboardEvent, DragEvent, ClipboardEvent } from 'react'
import { Send, StopCircle, Paperclip, X, FileText } from 'lucide-react'
import { useChatStore } from '../../store/useChatStore'
import { cn } from '../../lib/utils'
import { FileAttachment, UsageLevel } from '../../../shared/types'

interface ChatInputProps {
  onSend: (message: string, attachments?: FileAttachment[]) => void
  onAbort: () => void
  usageLevel: UsageLevel
  onUsageLevelChange: (level: UsageLevel) => void
  disabled?: boolean
}

export function ChatInput({ onSend, onAbort, usageLevel, onUsageLevelChange, disabled }: ChatInputProps) {
  const isRunning = useChatStore(s => s.isRunning)
  const [value, setValue] = useState('')
  const [attachments, setAttachments] = useState<FileAttachment[]>([])
  const [isDragging, setIsDragging] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 200) + 'px'
    }
  }, [value])

  const handleSend = () => {
    const msg = value.trim()
    if ((!msg && attachments.length === 0) || isRunning) return
    setValue('')
    setAttachments([])
    onSend(msg, attachments.length > 0 ? attachments : undefined)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.altKey && (e.key === '1' || e.key === '2' || e.key === '3')) {
      e.preventDefault()
      const level: UsageLevel = e.key === '1' ? 'low' : e.key === '2' ? 'medium' : 'high'
      onUsageLevelChange(level)
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const addAttachment = (att: FileAttachment) => {
    setAttachments(prev => [...prev, att])
  }

  const removeAttachment = (idx: number) => {
    setAttachments(prev => prev.filter((_, i) => i !== idx))
  }

  const readFile = async (filePath: string) => {
    try {
      const result = await window.api.readFile(filePath)
      addAttachment(result)
      setFileError(null)
    } catch (err: any) {
      const msg = err?.message || 'Unknown error'
      setFileError(`Failed to read file: ${msg}`)
      setTimeout(() => setFileError(null), 4000)
    }
  }

  // Drag-and-drop handlers
  const handleDragOver = (e: DragEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }
  const handleDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false)
  }
  const handleDrop = async (e: DragEvent) => {
    e.preventDefault()
    setIsDragging(false)
    const files = Array.from(e.dataTransfer.files)
    for (const file of files) {
      // In Electron, dataTransfer.files have a path property
      const path = (file as any).path
      if (path) await readFile(path)
    }
  }

  // Paste handler — images from clipboard
  const handlePaste = async (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData.items)
    const imageItem = items.find(i => i.kind === 'file' && i.type.startsWith('image/'))
    if (!imageItem) return
    e.preventDefault()
    const file = imageItem.getAsFile()
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = reader.result as string
      const base64 = dataUrl.split(',')[1]
      addAttachment({
        name: `pasted-image.${file.type.split('/')[1] || 'png'}`,
        type: 'image',
        mimeType: file.type,
        data: base64
      })
    }
    reader.readAsDataURL(file)
  }

  // File picker button
  const handleFileButton = async () => {
    // Use native file input — Electron allows reading absolute paths
    fileInputRef.current?.click()
  }

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    for (const file of files) {
      const path = (file as any).path
      if (path) await readFile(path)
    }
    e.target.value = ''
  }

  const canSend = (value.trim() || attachments.length > 0) && !disabled

  return (
    <div
      className="p-4 border-t border-white/10 bg-slate-950/35 backdrop-blur-sm"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="text-[11px] text-slate-300/70 uppercase tracking-wider">Usage</span>
        <div className="flex gap-1">
          {(['low', 'medium', 'high'] as UsageLevel[]).map(level => (
            <button
              key={level}
              type="button"
              onClick={() => onUsageLevelChange(level)}
              disabled={isRunning || disabled}
              className={cn(
                'px-2 py-1 rounded-md border text-[11px] transition-all capitalize',
                usageLevel === level
                  ? level === 'high'
                    ? 'border-amber-300/45 bg-amber-300/16 text-amber-100'
                    : level === 'medium'
                      ? 'border-cyan-300/45 bg-cyan-300/16 text-cyan-100'
                      : 'border-emerald-300/45 bg-emerald-300/16 text-emerald-100'
                  : 'border-white/12 bg-white/6 text-slate-300/75 hover:text-white',
                (isRunning || disabled) && 'opacity-60 cursor-not-allowed'
              )}
              title={`Alt+${level === 'low' ? '1' : level === 'medium' ? '2' : '3'}`}
            >
              {level}
            </button>
          ))}
        </div>
      </div>
      <p className="text-[10px] text-slate-400/75 mb-2">
        Low = fastest, High = deeper reasoning. Shortcuts: Alt+1/2/3.
      </p>

      {/* Attachment previews */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {attachments.map((att, idx) => (
            <div
              key={idx}
              className="relative group flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-lg overflow-hidden"
            >
              {att.type === 'image' ? (
                <img
                  src={`data:${att.mimeType};base64,${att.data}`}
                  alt={att.name}
                  className="h-16 w-16 object-cover"
                />
              ) : (
                <div className="flex items-center gap-1.5 px-2.5 py-2">
                  <FileText size={14} className="text-white/40 shrink-0" />
                  <span className="text-xs text-white/60 max-w-[120px] truncate">{att.name}</span>
                </div>
              )}
              <button
                onClick={() => removeAttachment(idx)}
                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/70 text-white/70 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <X size={10} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className={cn(
        'flex items-end gap-2 rounded-xl border transition-all',
        isDragging
          ? 'bg-cyan-400/12 border-cyan-300/45'
          : 'bg-white/5 border-white/10',
        !isRunning && !disabled && !isDragging && 'focus-within:border-cyan-300/45 focus-within:bg-white/8'
      )}>
        {/* File attach button */}
        <div className="p-2 shrink-0">
          <button
            onClick={handleFileButton}
            disabled={isRunning || disabled}
            className={cn(
              'w-7 h-7 rounded-lg flex items-center justify-center transition-colors',
              isRunning || disabled
                ? 'text-white/15 cursor-not-allowed'
                : 'text-slate-300/70 hover:text-white hover:bg-white/10'
            )}
            title="Attach file"
          >
            <Paperclip size={14} />
          </button>
        </div>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={e => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={isDragging ? 'Drop file here…' : 'Message… (Enter to send, Shift+Enter for newline)'}
          disabled={isRunning || disabled}
          rows={1}
          className={cn(
            'flex-1 bg-transparent py-3 text-sm text-white placeholder:text-white/25 resize-none',
            'focus:outline-none min-h-[44px] max-h-[200px] leading-relaxed',
            (isRunning || disabled) && 'opacity-50 cursor-not-allowed'
          )}
        />
        <div className="p-2 shrink-0">
          {isRunning ? (
            <button
              onClick={onAbort}
              className="w-8 h-8 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-400 flex items-center justify-center transition-colors"
              title="Stop"
            >
              <StopCircle size={16} />
            </button>
          ) : (
            <button
              onClick={handleSend}
              disabled={!canSend}
              className={cn(
                'w-8 h-8 rounded-lg flex items-center justify-center transition-all',
                canSend
                  ? 'bg-gradient-to-r from-cyan-300 to-sky-300 hover:from-cyan-200 hover:to-sky-200 text-slate-950'
                  : 'bg-white/5 text-slate-400/45 cursor-not-allowed'
              )}
              title="Send (Enter)"
            >
              <Send size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Hidden native file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,text/*,.pdf,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.rs,.go,.java,.c,.cpp,.h,.sh,.yaml,.yml,.toml,.env"
        className="hidden"
        onChange={handleFileInputChange}
      />

      {fileError ? (
        <p className="text-center text-xs text-red-400/70 mt-2">{fileError}</p>
      ) : (
        <p className="text-center text-xs text-slate-400/60 mt-2">
          AI can make mistakes. Verify important information.
        </p>
      )}
    </div>
  )
}
