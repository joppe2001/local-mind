import React, { useEffect, useRef, useState, useCallback } from 'react'
import { ChevronDown } from 'lucide-react'
import { Message } from '../../../shared/types'
import { MessageBubble } from './MessageBubble'

interface MessageListProps {
  messages: Message[]
  isRunning?: boolean
  activeQuizMessageId?: string | null
  onOpenQuiz?: () => void
  agentEmoji?: string
}

const SCROLL_THRESHOLD = 80 // px from bottom to be considered "at bottom"

export function MessageList({ messages, isRunning, activeQuizMessageId, onOpenQuiz, agentEmoji }: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const [showScrollBtn, setShowScrollBtn] = useState(false)
  // Whether the user is pinned to the bottom (auto-scroll enabled)
  const pinnedRef = useRef(true)

  const isAtBottom = useCallback(() => {
    const el = scrollRef.current
    if (!el) return true
    return el.scrollHeight - el.scrollTop - el.clientHeight < SCROLL_THRESHOLD
  }, [])

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    bottomRef.current?.scrollIntoView({ behavior, block: 'end' })
    pinnedRef.current = true
    setShowScrollBtn(false)
  }, [])

  // On scroll: update pinned state
  const handleScroll = useCallback(() => {
    const atBottom = isAtBottom()
    pinnedRef.current = atBottom
    setShowScrollBtn(!atBottom)
  }, [isAtBottom])

  // Auto-scroll during streaming only when pinned
  useEffect(() => {
    if (pinnedRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'end' })
    }
  })

  // When a new conversation is loaded (message count resets), snap to bottom
  const prevLengthRef = useRef(messages.length)
  useEffect(() => {
    if (messages.length < prevLengthRef.current || messages.length === 0) {
      // Conversation cleared or switched — snap to bottom
      scrollToBottom('instant' as ScrollBehavior)
    }
    prevLengthRef.current = messages.length
  }, [messages.length, scrollToBottom])

  return (
    <div className="flex-1 min-h-0 relative">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="absolute inset-0 overflow-y-auto px-6 py-5 space-y-4"
      >
        {messages.map((message, index) => {
          const isQuizSubmitted = message.role === 'assistant' &&
            messages.slice(index + 1).some(m => m.role === 'user')
          const isActiveQuiz = message.id === activeQuizMessageId
          return (
            <MessageBubble
              key={message.id}
              message={message}
              isActiveQuiz={isActiveQuiz}
              isQuizSubmitted={isQuizSubmitted}
              onOpenQuiz={isActiveQuiz ? onOpenQuiz : undefined}
              agentEmoji={agentEmoji}
            />
          )
        })}
        <div ref={bottomRef} className="h-px" />
      </div>

      {/* Scroll-to-bottom button */}
      {showScrollBtn && (
        <button
          onClick={() => scrollToBottom('smooth')}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 rounded-full app-panel-soft text-xs text-slate-200/85 hover:text-white transition-all shadow-lg z-10"
        >
          {isRunning && (
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 animate-pulse" />
          )}
          <span>{isRunning ? 'Jump to response' : 'Scroll to bottom'}</span>
          <ChevronDown size={12} />
        </button>
      )}
    </div>
  )
}
