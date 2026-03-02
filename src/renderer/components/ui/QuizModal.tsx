import React, { useState, useEffect, useRef } from 'react'
import { X, ArrowRight, Send, CheckCircle2 } from 'lucide-react'
import { QuizQuestion, formatQuizAnswers } from './QuizBlock'

interface QuizModalProps {
  questions: QuizQuestion[]
  onSubmit: (text: string) => void
  onClose: () => void
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

export function QuizModal({ questions, onSubmit, onClose }: QuizModalProps) {
  const [currentIdx, setCurrentIdx] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [pendingSelection, setPendingSelection] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const question = questions[currentIdx]
  const isLast = currentIdx === questions.length - 1
  const openAnswer = answers[question.id] ?? ''
  const hasAnswer = question.type === 'multiple_choice'
    ? pendingSelection !== null
    : openAnswer.trim().length > 0

  // Auto-focus textarea whenever the question changes
  useEffect(() => {
    if (question.type !== 'open') return
    const t = setTimeout(() => textareaRef.current?.focus(), 60)
    return () => clearTimeout(t)
  }, [currentIdx, question.type])

  // Restore any previously entered answer when navigating back
  useEffect(() => {
    setPendingSelection(answers[question.id] ?? null)
  }, [currentIdx]) // eslint-disable-line react-hooks/exhaustive-deps

  const advance = (answer: string) => {
    const newAnswers = { ...answers, [question.id]: answer }
    setAnswers(newAnswers)

    if (isLast) {
      onSubmit(formatQuizAnswers(questions, newAnswers))
    } else {
      setCurrentIdx(i => i + 1)
      setPendingSelection(null)
    }
  }

  const handleNext = () => {
    const answer = question.type === 'multiple_choice'
      ? (pendingSelection ?? '')
      : openAnswer
    if (!answer.trim()) return
    advance(answer)
  }

  // Multiple choice: select then auto-advance after a brief moment so the user
  // sees their choice highlight before the question changes
  const handleOptionClick = (opt: string) => {
    setPendingSelection(opt)
    setAnswers(prev => ({ ...prev, [question.id]: opt }))
    if (isLast) return // last question needs explicit Submit click
    setTimeout(() => advance(opt), 320)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && hasAnswer) {
      e.preventDefault()
      handleNext()
    }
  }

  const progressPct = (currentIdx / questions.length) * 100

  return (
    // Overlay — covers the whole chat panel so the conversation is hidden
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md">
      <div className="relative w-full max-w-[480px] mx-4 rounded-2xl bg-[#1c1c1c] border border-white/10 shadow-2xl overflow-hidden flex flex-col">

        {/* Progress bar */}
        <div className="h-0.5 bg-white/5 shrink-0">
          <div
            className="h-full bg-purple-500 transition-all duration-500 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/6 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-lg select-none">🎯</span>
            <span className="text-sm font-semibold text-white/80">Quiz time</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-white/30 tabular-nums">
              {currentIdx + 1} <span className="text-white/15">/</span> {questions.length}
            </span>
            <button
              onClick={onClose}
              className="p-1 rounded-md text-white/25 hover:text-white/60 hover:bg-white/6 transition-all"
              title="Close quiz"
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {/* Question */}
        <div className="px-6 pt-6 pb-4 shrink-0">
          <p className="text-[15px] text-white/90 leading-relaxed font-medium">
            {question.text}
          </p>
          {question.hint && (
            <p className="text-xs text-amber-400/70 italic mt-2 flex items-center gap-1.5">
              <span>💡</span>{question.hint}
            </p>
          )}
        </div>

        {/* Answer area */}
        <div className="px-6 pb-5 flex-1">
          {question.type === 'multiple_choice' && question.options ? (
            <div className="flex flex-col gap-2">
              {question.options.map((opt, i) => {
                const selected = pendingSelection === opt
                return (
                  <button
                    key={opt}
                    onClick={() => handleOptionClick(opt)}
                    className={`flex items-center gap-3 w-full text-left px-4 py-3 rounded-xl border transition-all duration-150 ${
                      selected
                        ? 'bg-purple-600/25 border-purple-500/50 text-white scale-[1.01]'
                        : 'bg-white/3 border-white/8 text-white/65 hover:bg-white/6 hover:border-white/16 hover:text-white/85'
                    }`}
                  >
                    <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold shrink-0 transition-colors ${
                      selected ? 'bg-purple-500 text-white' : 'bg-white/8 text-white/35'
                    }`}>
                      {LETTERS[i] ?? i + 1}
                    </span>
                    <span className="text-sm flex-1">{opt}</span>
                    {selected && <CheckCircle2 size={14} className="text-purple-400 shrink-0" />}
                  </button>
                )
              })}
            </div>
          ) : (
            <textarea
              ref={textareaRef}
              value={openAnswer}
              onChange={e => setAnswers(prev => ({ ...prev, [question.id]: e.target.value }))}
              onKeyDown={handleKeyDown}
              placeholder={question.hint ? `${question.hint}…` : 'Type your answer…'}
              rows={4}
              className="w-full rounded-xl bg-white/5 border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/25 focus:outline-none focus:ring-1 focus:ring-purple-500/50 resize-none transition-all"
            />
          )}
        </div>

        {/* Footer — open questions always show Next/Submit, multiple choice only on last */}
        {(question.type === 'open' || (question.type === 'multiple_choice' && isLast)) && (
          <div className={`px-6 pb-5 flex items-center shrink-0 ${
            question.type === 'open' ? 'justify-between' : 'justify-end'
          }`}>
            {question.type === 'open' && (
              <span className="text-[11px] text-white/18">
                {isLast ? '' : 'Enter ↵ to continue'}
              </span>
            )}
            <button
              onClick={handleNext}
              disabled={!hasAnswer}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                hasAnswer
                  ? 'bg-purple-600 hover:bg-purple-500 text-white cursor-pointer'
                  : 'bg-white/5 text-white/20 cursor-not-allowed'
              }`}
            >
              {isLast
                ? <><Send size={12} /> Submit</>
                : <><span>Next</span><ArrowRight size={12} /></>
              }
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
