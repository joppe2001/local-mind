import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Bot, Plus, Trash2, Zap, Brain } from 'lucide-react'
import { MemoryButton } from '../ui/MemoryPanel'
import { ArtifactPanel } from '../ui/ArtifactPanel'
import { useAgentStore } from '../../store/useAgentStore'
import { useChatStore } from '../../store/useChatStore'
import { useStreamingChat } from '../../hooks/useStreamingChat'
import { useArtifactStore } from '../../store/useArtifactStore'
import { MessageList } from './MessageList'
import { ChatInput } from './ChatInput'
import { Button } from '../ui/Button'
import { QuizModal } from '../ui/QuizModal'
import { parseQuiz } from '../ui/QuizBlock'
import { Agent, AssistantMessage, Message, FileAttachment } from '../../../shared/types'

// Stable empty array — prevents infinite re-renders when no conversation is active
const NO_MESSAGES: Message[] = []

// ─── Per-template theming ─────────────────────────────────────────────────────

interface TemplateTheme {
  emoji: string
  label: string
  headerGradient: string   // tailwind gradient classes for the header bar
  accentColor: string      // dot / badge color
  bgClass: string          // subtle body tint
  emptyTitle: string
  emptySubtitle: string
  topics: string[]
}

const TEMPLATE_THEMES: Record<string, TemplateTheme> = {
  tutor: {
    emoji: '🎓',
    label: 'Learning Studio',
    headerGradient: 'from-amber-500/14 via-orange-400/8 to-rose-400/8',
    accentColor: 'bg-amber-400',
    bgClass: 'bg-[#171108]',
    emptyTitle: "Pick a topic and let's make it click.",
    emptySubtitle: "Clear explanations first, then short quizzes to lock in retention.",
    topics: [
      'Explain recursion with examples',
      'Teach me calculus basics',
      'What is machine learning?',
      'History of the Roman Empire',
      'How does the stock market work?',
      'Basics of music theory',
    ]
  },
  language: {
    emoji: '🌍',
    label: 'Language Lab',
    headerGradient: 'from-teal-500/14 via-emerald-500/10 to-cyan-500/8',
    accentColor: 'bg-teal-400',
    bgClass: 'bg-[#08120f]',
    emptyTitle: 'What language are we training today?',
    emptySubtitle: 'Share your level and goal. I will adapt drills and feedback to you.',
    topics: [
      'Teach me Spanish greetings',
      'French present tense exercises',
      'Japanese hiragana basics',
      'German articles and cases',
      'Italian numbers and colours',
      'Mandarin tones explained',
    ]
  },
  researcher: {
    emoji: '🔍',
    label: 'Research Desk',
    headerGradient: 'from-sky-500/14 via-cyan-400/10 to-blue-500/8',
    accentColor: 'bg-sky-400',
    bgClass: 'bg-[#07121a]',
    emptyTitle: 'What should I investigate for you?',
    emptySubtitle: 'I can search, verify, compare sources, and summarize clearly.',
    topics: [
      'Compare the latest EV battery chemistries',
      'Summarize AI chip trends this year',
      'Research best neighborhoods in Lisbon',
      'Find primary sources on climate policy',
      'Build a timeline of this company',
      'Verify this claim with citations'
    ]
  },
  coder: {
    emoji: '💻',
    label: 'Build Mode',
    headerGradient: 'from-indigo-500/14 via-violet-500/10 to-sky-500/8',
    accentColor: 'bg-indigo-400',
    bgClass: 'bg-[#0d0c1b]',
    emptyTitle: 'What are we building?',
    emptySubtitle: 'Share stack + goal. I can scaffold, debug, and ship practical code.',
    topics: [
      'Build a modern landing page in one file',
      'Debug this TypeScript type error',
      'Create a REST API with validation',
      'Refactor this React component',
      'Write tests for this service',
      'Optimize this SQL query'
    ]
  },
  research_coder: {
    emoji: '🔬',
    label: 'Research + Build',
    headerGradient: 'from-fuchsia-500/14 via-cyan-500/10 to-blue-500/8',
    accentColor: 'bg-fuchsia-400',
    bgClass: 'bg-[#130a1f]',
    emptyTitle: 'What should we research before coding?',
    emptySubtitle: 'I will check docs first, then implement and verify step-by-step.',
    topics: [
      'Research and build Stripe checkout',
      'Find best React table libs, then implement',
      'Compare auth providers and integrate one',
      'Look up latest OpenAI API usage then code',
      'Research CSS motion trends and build a hero',
      'Investigate build error and patch it'
    ]
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ChatPage() {
  const { getActiveAgent } = useAgentStore()
  const { activeConversationId, createConversation, clearConversation, setActiveConversation, usageLevel, setUsageLevel } = useChatStore()
  const artifactContent = useArtifactStore(s => s.content)
  const messages = useChatStore(state =>
    state.conversations.find(c => c.id === state.activeConversationId)?.messages ?? NO_MESSAGES
  )
  const { sendMessage, abort } = useStreamingChat()
  const isRunning = useChatStore(state => state.isRunning)
  const agent = getActiveAgent()

  const theme = agent?.templateId ? TEMPLATE_THEMES[agent.templateId] : undefined

  // ── Quiz modal state ───────────────────────────────────────────────────────
  const [activeQuizMessageId, setActiveQuizMessageId] = useState<string | null>(null)
  const [quizModalOpen, setQuizModalOpen] = useState(false)
  // Track which quiz message IDs we've already auto-opened (so closing doesn't re-trigger)
  const seenQuizIdsRef = useRef(new Set<string>())

  // Auto-detect a new unsubmitted quiz whenever messages update
  useEffect(() => {
    if (isRunning) return
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.role !== 'assistant') continue
      const aMsg = m as AssistantMessage
      if (aMsg.isStreaming) continue
      if (!parseQuiz(aMsg.content)) continue
      // Quiz found — check if already answered (any user message after it)
      const answered = messages.slice(i + 1).some(msg => msg.role === 'user')
      if (answered) break // submitted, nothing to do
      // New quiz: auto-open once
      setActiveQuizMessageId(m.id)
      if (!seenQuizIdsRef.current.has(m.id)) {
        seenQuizIdsRef.current.add(m.id)
        setQuizModalOpen(true)
      }
      break
    }
  }, [messages, isRunning])

  const activeQuizData = activeQuizMessageId
    ? parseQuiz((messages.find(m => m.id === activeQuizMessageId) as AssistantMessage | undefined)?.content ?? '')
    : null

  const handleQuizSubmit = useCallback((text: string) => {
    setQuizModalOpen(false)
    setActiveQuizMessageId(null)
    sendMessage(text)
  }, [sendMessage])

  const [clearPending, setClearPending] = useState(false)

  const handleNewChat = async () => {
    if (!agent) return
    const conv = await createConversation(agent.id)
    setActiveConversation(conv.id)
  }

  const handleClear = async () => {
    if (!clearPending) {
      setClearPending(true)
      setTimeout(() => setClearPending(false), 3000)
      return
    }
    setClearPending(false)
    if (activeConversationId) await clearConversation(activeConversationId)
  }

  if (!agent) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 bg-slate-950/20">
        <div className="w-16 h-16 rounded-2xl bg-cyan-400/16 border border-cyan-300/24 flex items-center justify-center shadow-[0_16px_30px_rgba(2,132,199,0.18)]">
          <Bot size={28} className="text-cyan-200" />
        </div>
        <div className="text-center">
          <h2 className="text-base font-semibold text-slate-100/90 mb-1">No agent selected</h2>
          <p className="text-sm text-slate-300/70">Create an agent in the sidebar to get started.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full flex min-w-0">
      {/* ── Chat column ── */}
      <div className={`flex-1 flex flex-col min-w-0 relative ${theme ? theme.bgClass : 'bg-slate-950/15'}`}>
        {/* Header */}
        {theme ? (
          <TutorHeader
            agent={agent}
            theme={theme}
            hasMessages={messages.length > 0}
            clearPending={clearPending}
            onClear={handleClear}
            onNewChat={handleNewChat}
          />
        ) : (
          <DefaultHeader
            agent={agent}
            hasMessages={messages.length > 0}
            clearPending={clearPending}
            onClear={handleClear}
            onNewChat={handleNewChat}
          />
        )}

        {/* Messages or empty state */}
        {messages.length === 0 ? (
          theme ? (
            <TutorEmptyState theme={theme} onSend={sendMessage} />
          ) : (
            <DefaultEmptyState agent={agent} onSend={sendMessage} />
          )
        ) : (
          <MessageList
            messages={messages}
            isRunning={isRunning}
            activeQuizMessageId={activeQuizMessageId}
            onOpenQuiz={() => setQuizModalOpen(true)}
            agentEmoji={theme?.emoji}
          />
        )}

        <ChatInput
          onSend={sendMessage}
          onAbort={abort}
          usageLevel={usageLevel}
          onUsageLevelChange={setUsageLevel}
          disabled={!agent}
        />

        {/* Quiz modal — covers the entire chat column */}
        {quizModalOpen && activeQuizData && (
          <QuizModal
            questions={activeQuizData.questions}
            onSubmit={handleQuizSubmit}
            onClose={() => setQuizModalOpen(false)}
          />
        )}
      </div>

      {/* ── Artifact panel (shown when a code preview is active) ── */}
      {artifactContent && <ArtifactPanel />}
    </div>
  )
}

// ─── Default header ───────────────────────────────────────────────────────────

function DefaultHeader({ agent, hasMessages, clearPending, onClear, onNewChat }: {
  agent: Agent
  hasMessages: boolean
  clearPending: boolean
  onClear: () => void
  onNewChat: () => void
}) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-slate-950/40 backdrop-blur-md">
      <div className="flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-cyan-400/16 border border-cyan-300/24 flex items-center justify-center">
          <Bot size={13} className="text-cyan-200" />
        </div>
        <div>
          <h1 className="text-sm font-semibold text-slate-100">{agent.name}</h1>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className={`w-1.5 h-1.5 rounded-full ${
              agent.modelConfig.provider === 'anthropic' ? 'bg-orange-400' :
              agent.modelConfig.provider === 'llama' ? 'bg-amber-400' : 'bg-emerald-400'
            }`} />
            <span className="text-xs text-slate-300/70">
              {agent.modelConfig.provider === 'llama'
                ? (agent.modelConfig.modelPath?.split('/').pop() ?? agent.modelConfig.modelId)
                : agent.modelConfig.modelId}
            </span>
            {agent.enabledTools.length > 0 && (
              <>
                <span className="text-slate-500">·</span>
                <Zap size={9} className="text-cyan-300/70" />
                <span className="text-xs text-slate-300/65">{agent.enabledTools.length} tools</span>
              </>
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1">
        {agent.memoryEnabled && <MemoryButton agentId={agent.id} agentName={agent.name} />}
        {hasMessages && (
          <Button
            size="sm"
            variant="ghost"
            onClick={onClear}
            title={clearPending ? 'Click again to confirm' : 'Clear chat'}
            className={clearPending ? 'text-red-400 hover:text-red-300' : ''}
          >
            <Trash2 size={12} />
            {clearPending && <span className="text-xs">Confirm?</span>}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onNewChat} title="New chat">
          <Plus size={13} />
          <span className="text-xs">New chat</span>
        </Button>
      </div>
    </div>
  )
}

// ─── Tutor header ─────────────────────────────────────────────────────────────

function TutorHeader({ agent, theme, hasMessages, clearPending, onClear, onNewChat }: {
  agent: Agent
  theme: TemplateTheme
  hasMessages: boolean
  clearPending: boolean
  onClear: () => void
  onNewChat: () => void
}) {
  return (
    <div className={`flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-gradient-to-r ${theme.headerGradient} backdrop-blur-md`}>
      <div className="flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-white/12 border border-white/20 flex items-center justify-center text-lg select-none shadow-[0_10px_24px_rgba(2,6,23,0.25)]">
          {theme.emoji}
        </div>
        <div>
          <h1 className="text-sm font-semibold text-white/95">{agent.name}</h1>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className={`w-1.5 h-1.5 rounded-full ${theme.accentColor}`} />
            <span className="text-xs text-white/40">{theme.label}</span>
            <span className="text-white/15">·</span>
            <span className="text-xs text-white/30">
              {agent.modelConfig.provider === 'llama'
                ? (agent.modelConfig.modelPath?.split('/').pop() ?? agent.modelConfig.modelId)
                : agent.modelConfig.modelId}
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1">
        {agent.memoryEnabled && <MemoryButton agentId={agent.id} agentName={agent.name} />}
        {hasMessages && (
          <Button
            size="sm"
            variant="ghost"
            onClick={onClear}
            title={clearPending ? 'Click again to confirm' : 'Clear session'}
            className={clearPending ? 'text-red-400 hover:text-red-300' : ''}
          >
            <Trash2 size={12} />
            {clearPending && <span className="text-xs">Confirm?</span>}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onNewChat} title="New session">
          <Plus size={13} />
          <span className="text-xs">New session</span>
        </Button>
      </div>
    </div>
  )
}

// ─── Default empty state ──────────────────────────────────────────────────────

function DefaultEmptyState({ agent, onSend }: {
  agent: Agent
  onSend: (msg: string, attachments?: FileAttachment[]) => void
}) {
  const prompts = [
    'Summarize this topic in 5 bullets',
    'Help me draft a professional email',
    'Break down this task into milestones',
    'Give me 3 creative options with pros/cons'
  ]

  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 px-8 animate-fade-up">
      <div className="w-12 h-12 rounded-xl bg-cyan-400/14 border border-cyan-300/24 flex items-center justify-center shadow-[0_14px_26px_rgba(8,47,73,0.22)]">
        <Bot size={20} className="text-cyan-200" />
      </div>
      <div className="text-center max-w-sm">
        <h3 className="text-base font-semibold text-slate-100 mb-1">Start a conversation</h3>
        <p className="text-xs text-slate-300/70 leading-relaxed">
          {agent.systemPrompt.slice(0, 120)}{agent.systemPrompt.length > 120 ? '…' : ''}
        </p>
      </div>
      <div className="flex flex-wrap gap-2 justify-center mt-2">
        {agent.enabledTools.map(tool => (
          <span key={tool} className="px-2 py-1 rounded-md bg-slate-800/60 border border-slate-600/35 text-xs text-slate-200/70">
            {tool}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 justify-center max-w-xl">
        {prompts.map(prompt => (
          <button
            key={prompt}
            onClick={() => onSend(prompt)}
            className="app-chip hover:border-cyan-300/45 hover:text-white transition-colors"
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  )
}

// ─── Tutor empty state ────────────────────────────────────────────────────────

function TutorEmptyState({ theme, onSend }: { theme: TemplateTheme; onSend: (msg: string, attachments?: FileAttachment[]) => void }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-5 px-8">
      <div className="text-5xl select-none">{theme.emoji}</div>
      <div className="text-center max-w-sm">
        <h3 className="text-base font-semibold text-white/80 mb-1.5">{theme.emptyTitle}</h3>
        <p className="text-sm text-white/35 leading-relaxed">{theme.emptySubtitle}</p>
      </div>
      <div className="flex flex-wrap gap-2 justify-center max-w-md">
        {theme.topics.map(topic => (
          <button
            key={topic}
            onClick={() => onSend(topic)}
            className="px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs text-white/50 hover:text-white/80 hover:bg-white/8 hover:border-white/20 transition-all"
          >
            {topic}
          </button>
        ))}
      </div>
    </div>
  )
}
