import React from 'react'

export function TitleBar() {
  return (
    <div
      className="flex items-center h-10 bg-slate-950/45 border-b border-white/10 select-none backdrop-blur-xl"
      style={{ WebkitAppRegion: 'drag' } as any}
    >
      {/* Spacer for macOS native traffic lights */}
      <div className="w-20 flex-shrink-0" />
      <div className="flex items-center gap-2 animate-fade-up">
        <div className="w-5 h-5 rounded-full bg-gradient-to-br from-cyan-400 to-amber-300 flex items-center justify-center shadow-[0_0_0_1px_rgba(255,255,255,0.25)]">
          <span className="text-[8px] font-bold text-slate-950">LM</span>
        </div>
        <span className="text-xs font-semibold tracking-wide app-gradient-text">LocalMind</span>
        <span className="w-1.5 h-1.5 rounded-full bg-cyan-300/85 animate-pulse-glow" />
      </div>
    </div>
  )
}
