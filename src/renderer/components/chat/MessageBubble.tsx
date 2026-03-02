import React, { useState } from 'react'
import { Message, AssistantMessage, UserMessage } from '../../../shared/types'
import { ToolCallBlock } from './ToolCallBlock'
import { MarkdownContent } from '../ui/MarkdownContent'
import { parseQuiz } from '../ui/QuizBlock'
import { User, Bot, ChevronDown, ChevronRight, BrainCircuit, ArrowRight, Copy, Check } from 'lucide-react'

interface MessageBubbleProps {
  message: Message
  isActiveQuiz?: boolean       // this message has the current unsubmitted quiz
  isQuizSubmitted?: boolean    // a user reply exists after this message
  onOpenQuiz?: () => void      // open the quiz modal
  agentEmoji?: string
}

export const MessageBubble = React.memo(function MessageBubble({ message, isActiveQuiz, isQuizSubmitted, onOpenQuiz, agentEmoji }: MessageBubbleProps) {
  if (message.role === 'tool_result') return null

  if (message.role === 'user') {
    const userMsg = message as UserMessage
    const hasAttachments = (userMsg.attachments?.length ?? 0) > 0
    return (
      <div className="flex items-start gap-3 justify-end">
        <div className="max-w-[75%] flex flex-col gap-1.5 items-end">
          {/* Attachments */}
          {hasAttachments && (
            <div className="flex flex-wrap gap-1.5 justify-end">
              {userMsg.attachments!.map((att, i) =>
                att.type === 'image' ? (
                  <img
                    key={i}
                    src={`data:${att.mimeType};base64,${att.data}`}
                    alt={att.name}
                    className="max-h-48 max-w-xs rounded-xl border border-white/10 object-cover"
                  />
                ) : (
                  <div key={i} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/8 border border-white/10">
                    <span className="text-xs text-white/50 max-w-[140px] truncate">{att.name}</span>
                  </div>
                )
              )}
            </div>
          )}
          {/* Text */}
          {userMsg.content && (
            <div className="bg-cyan-400/16 border border-cyan-300/28 rounded-2xl rounded-tr-sm px-4 py-2.5 shadow-[0_8px_18px_rgba(8,47,73,0.26)]">
              <p className="text-sm text-white/90 whitespace-pre-wrap break-words">{userMsg.content}</p>
            </div>
          )}
        </div>
        <div className="w-7 h-7 rounded-full bg-slate-800/85 border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
          <User size={13} className="text-slate-200/70" />
        </div>
      </div>
    )
  }

  if (message.role === 'assistant') {
    const aMsg = message as AssistantMessage

    // Parse quiz block out of content (only when streaming is done)
    const quizData = !aMsg.isStreaming && aMsg.content ? parseQuiz(aMsg.content) : null
    const displayContent = quizData ? quizData.cleanContent : aMsg.content

    return (
      <div className="flex items-start gap-3">
        <div className="w-7 h-7 rounded-full bg-cyan-400/16 border border-cyan-300/24 flex items-center justify-center shrink-0 mt-0.5 overflow-hidden">
          {agentEmoji
            ? <span className="text-base leading-none select-none">{agentEmoji}</span>
            : <Bot size={13} className="text-cyan-200" />
          }
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          {/* Thinking block */}
          {(aMsg.thinking || aMsg.isThinking) && (
            <ThinkingBlock thinking={aMsg.thinking} isThinking={!!aMsg.isThinking} />
          )}

          {displayContent && (
            <MarkdownContent content={displayContent} streaming={aMsg.isStreaming} />
          )}

          {aMsg.toolCalls.length > 0 && (
            <div className="space-y-1.5">
              {aMsg.toolCalls.map(tc => (
                <ToolCallBlock key={tc.id} toolCall={tc} />
              ))}
            </div>
          )}

          {aMsg.isStreaming && !aMsg.content && aMsg.toolCalls.length === 0 && (
            <span className="inline-block w-2 h-[14px] bg-cyan-300/90 animate-pulse rounded-sm" />
          )}

          {/* Quiz trigger / completion badge — shown after streaming */}
          {quizData && (
            isQuizSubmitted ? (
              <div className="mt-3 px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center gap-2.5">
                <span className="text-base select-none">🎉</span>
                <p className="text-sm text-emerald-400 font-medium">Quiz completed!</p>
              </div>
            ) : isActiveQuiz && onOpenQuiz ? (
              <button
                onClick={onOpenQuiz}
                className="mt-3 w-full flex items-center gap-3 px-4 py-2.5 rounded-lg bg-cyan-400/12 border border-cyan-300/25 hover:border-cyan-200/45 hover:bg-cyan-300/14 transition-all group text-left"
              >
                <span className="text-base select-none">📝</span>
                <span className="text-sm text-cyan-100/85 group-hover:text-cyan-50 flex-1">
                  Take quiz · {quizData.questions.length} question{quizData.questions.length !== 1 ? 's' : ''}
                </span>
                <ArrowRight size={13} className="text-cyan-200/45 group-hover:text-cyan-100 transition-colors shrink-0" />
              </button>
            ) : null
          )}
        </div>
      </div>
    )
  }

  return null
})

function ThinkingBlock({ thinking, isThinking }: { thinking?: string; isThinking: boolean }) {
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!thinking) return
    navigator.clipboard.writeText(thinking)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="rounded-lg border border-cyan-300/20 bg-cyan-400/8 overflow-hidden text-xs font-mono">
      <button
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/4 transition-colors text-left"
      >
        <BrainCircuit size={12} className={isThinking ? 'text-cyan-300 animate-pulse' : 'text-cyan-200/70'} />
        <span className="text-cyan-100/80 font-sans text-[11px]">
          {isThinking ? 'Thinking…' : 'Thought process'}
        </span>
        {thinking && (
          <span className="flex-1 text-cyan-100/40 truncate text-[10px]">
            {!expanded && thinking.slice(0, 80)}
          </span>
        )}
        {thinking && !isThinking && (
          <button
            onClick={handleCopy}
            className="shrink-0 p-0.5 rounded text-white/20 hover:text-white/50 transition-colors"
            title="Copy thinking"
          >
            {copied ? <Check size={10} className="text-emerald-400" /> : <Copy size={10} />}
          </button>
        )}
        {thinking && (
          expanded
            ? <ChevronDown size={11} className="text-white/25 shrink-0" />
            : <ChevronRight size={11} className="text-white/25 shrink-0" />
        )}
      </button>
      {expanded && thinking && (
        <div className="border-t border-cyan-300/20 px-3 py-2">
          <pre className="text-cyan-100/45 text-[10px] leading-relaxed whitespace-pre-wrap break-all max-h-64 overflow-y-auto">
            {thinking}
          </pre>
        </div>
      )}
    </div>
  )
}
