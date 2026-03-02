import React, { ButtonHTMLAttributes, forwardRef } from 'react'
import { cn } from '../../lib/utils'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'secondary', size = 'md', ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(
          'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all duration-200',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/45 focus-visible:ring-offset-0',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          {
            'text-slate-950 bg-gradient-to-r from-cyan-300 to-sky-300 hover:from-cyan-200 hover:to-sky-200 shadow-[0_8px_24px_rgba(56,189,248,0.28)]': variant === 'primary',
            'bg-slate-800/70 border border-slate-600/35 hover:border-cyan-300/45 hover:bg-slate-700/75 text-slate-100': variant === 'secondary',
            'hover:bg-white/10 text-slate-300 hover:text-white': variant === 'ghost',
            'bg-red-500/16 border border-red-400/25 hover:bg-red-500/24 text-red-300': variant === 'danger'
          },
          {
            'px-2.5 py-1.5 text-xs': size === 'sm',
            'px-4 py-2 text-sm': size === 'md',
            'px-5 py-2.5 text-base': size === 'lg'
          },
          className
        )}
        {...props}
      />
    )
  }
)

Button.displayName = 'Button'
