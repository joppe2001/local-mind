import React, { InputHTMLAttributes, forwardRef } from 'react'
import { cn } from '../../lib/utils'

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, error, ...props }, ref) => {
    return (
      <div className="flex flex-col gap-1.5">
        {label && <label className="text-xs font-medium text-slate-300/75 uppercase tracking-wider">{label}</label>}
        <input
          ref={ref}
          className={cn(
            'w-full rounded-lg bg-slate-900/70 border border-slate-600/35 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400/70',
            'focus:outline-none focus:ring-2 focus:ring-cyan-400/45 focus:border-cyan-300/45',
            'transition-all',
            error && 'border-red-500/50 focus:ring-red-500/30',
            className
          )}
          {...props}
        />
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>
    )
  }
)

Input.displayName = 'Input'
