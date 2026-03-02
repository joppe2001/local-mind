import React from 'react'
import { cn } from '../../lib/utils'

interface SpinnerProps {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}

export function Spinner({ className, size = 'md' }: SpinnerProps) {
  return (
    <div
      className={cn(
        'border-2 border-white/20 border-t-cyan-300 rounded-full animate-spin',
        {
          'w-3 h-3': size === 'sm',
          'w-4 h-4': size === 'md',
          'w-6 h-6': size === 'lg'
        },
        className
      )}
    />
  )
}
