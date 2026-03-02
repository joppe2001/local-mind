import React, { useRef, useState, useEffect, useCallback } from 'react'
import { X, RefreshCw, Code2, Loader } from 'lucide-react'
import { useArtifactStore } from '../../store/useArtifactStore'

export function ArtifactPanel() {
  const { content, title, clearArtifact } = useArtifactStore()
  const [iframeKey, setIframeKey] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const prevContentRef = useRef<string | null>(null)

  // Bump key whenever content changes (new Preview clicked)
  useEffect(() => {
    if (content !== null && content !== prevContentRef.current) {
      prevContentRef.current = content
      setIframeKey(k => k + 1)
      setLoaded(false)
    }
  }, [content])

  const refresh = useCallback(() => {
    setIframeKey(k => k + 1)
    setLoaded(false)
  }, [])

  if (!content) return null

  return (
    <div className="flex flex-col w-[480px] min-w-[320px] max-w-[50%] border-l border-white/8 bg-[#0f0f0f] shrink-0">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/8 bg-[#141414] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Code2 size={13} className="text-purple-400/70 shrink-0" />
          <span className="text-xs text-white/60 truncate">{title || 'Preview'}</span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={refresh}
            className="p-1.5 rounded hover:bg-white/8 text-white/30 hover:text-white/70 transition-colors"
            title="Refresh"
          >
            <RefreshCw size={12} />
          </button>
          <button
            onClick={clearArtifact}
            className="p-1.5 rounded hover:bg-white/8 text-white/30 hover:text-white/70 transition-colors"
            title="Close preview"
          >
            <X size={12} />
          </button>
        </div>
      </div>

      {/* iframe area */}
      <div className="flex-1 relative overflow-hidden">
        {/* Dark loading overlay — hides white flash while iframe renders */}
        <div
          className="absolute inset-0 flex items-center justify-center bg-[#111] z-10 transition-opacity duration-200 pointer-events-none"
          style={{ opacity: loaded ? 0 : 1 }}
        >
          <div className="flex flex-col items-center gap-2.5">
            <Loader size={15} className="animate-spin text-purple-400/50" />
            <span className="text-[11px] text-white/25 tracking-wide">Rendering…</span>
          </div>
        </div>

        {/* iframe fades in once loaded */}
        <iframe
          key={iframeKey}
          srcDoc={content}
          sandbox="allow-scripts"
          className="absolute inset-0 w-full h-full border-none bg-white transition-opacity duration-200"
          style={{ opacity: loaded ? 1 : 0 }}
          title="Preview"
          onLoad={() => setLoaded(true)}
        />
      </div>
    </div>
  )
}
