import React, { ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'

interface ModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  children: ReactNode
  maxWidth?: string
}

export function Modal({ open, onOpenChange, title, description, children, maxWidth = 'max-w-lg' }: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 animate-in fade-in" />
        <Dialog.Content
          className={`fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-full ${maxWidth} rounded-xl flex flex-col animate-in fade-in zoom-in-95 app-panel`}
          style={{ maxHeight: 'calc(100vh - 48px)' }}
        >
          {/* Sticky header */}
          <div className="flex items-center justify-between px-6 pt-6 pb-5 shrink-0 border-b border-white/10">
            <Dialog.Title className="text-base font-semibold text-slate-100">{title}</Dialog.Title>
            <Dialog.Close className="p-1 rounded-md hover:bg-white/10 text-slate-400 hover:text-white transition-colors">
              <X size={16} />
            </Dialog.Close>
          </div>
          {/* Scrollable body */}
          <div className="overflow-y-auto px-6 pb-6 flex-1 min-h-0">
            {description && (
              <Dialog.Description className="text-sm text-slate-300/80 mb-4 mt-4">{description}</Dialog.Description>
            )}
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
