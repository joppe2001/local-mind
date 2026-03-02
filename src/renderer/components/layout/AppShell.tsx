import React, { useState } from 'react'
import { Home, MessageSquare, Zap, Loader2 } from 'lucide-react'
import { TitleBar } from './TitleBar'
import { Sidebar } from './Sidebar'
import { ChatPage } from '../chat/ChatPage'
import { HomePage } from '../home/HomePage'
import { TasksPage } from '../tasks/TasksPage'
import { useTaskStore } from '../../store/useTaskStore'
import { cn } from '../../lib/utils'

export type Page = 'home' | 'chat' | 'tasks'

export function AppShell() {
  const [page, setPage] = useState<Page>('home')
  const tasks = useTaskStore(s => s.tasks)
  const runningCount = tasks.filter(t => t.status === 'running').length

  const navigate = (p: Page) => setPage(p)

  return (
    <div className="flex flex-col h-screen text-white overflow-hidden">
      <TitleBar />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar onNavigate={navigate} />

        {/* Content area */}
        <div className="flex-1 flex flex-col overflow-hidden min-w-0">
          {/* Tab bar */}
          <div className="flex items-center gap-1 px-3 py-2 border-b border-white/10 shrink-0 bg-slate-950/40 backdrop-blur-md">
            <TabButton icon={<Home size={13} />} label="Home"  active={page === 'home'}  onClick={() => setPage('home')} />
            <TabButton icon={<MessageSquare size={13} />} label="Chat" active={page === 'chat'}  onClick={() => setPage('chat')} />
            <TabButton
              icon={runningCount > 0
                ? <Loader2 size={13} className="animate-spin text-cyan-200" />
                : <Zap size={13} />}
              label="Tasks"
              active={page === 'tasks'}
              onClick={() => setPage('tasks')}
              badge={runningCount > 0 ? runningCount : undefined}
            />
          </div>

          {/* Page content — absolute so each page fills the full remaining area */}
          <div className="relative flex-1 overflow-hidden">
            <div className={cn('absolute inset-0 flex flex-col overflow-hidden', page !== 'home' && 'hidden')}>
              <HomePage onNavigate={(p) => setPage(p as Page)} />
            </div>
            <div className={cn('absolute inset-0 flex flex-col overflow-hidden', page !== 'chat' && 'hidden')}>
              <ChatPage />
            </div>
            <div className={cn('absolute inset-0 flex flex-col overflow-hidden', page !== 'tasks' && 'hidden')}>
              <TasksPage onNavigate={(p) => setPage(p as Page)} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

interface TabButtonProps {
  icon: React.ReactNode
  label: string
  active: boolean
  onClick: () => void
  badge?: number
}

function TabButton({ icon, label, active, onClick, badge }: TabButtonProps) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'relative flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200',
        active
          ? 'bg-gradient-to-r from-cyan-400/22 to-sky-400/18 text-cyan-100 border border-cyan-300/30 shadow-[0_0_0_1px_rgba(34,211,238,0.14)]'
          : 'text-slate-300/70 hover:text-white hover:bg-white/8 border border-transparent'
      )}
    >
      {icon}
      {label}
      {badge !== undefined && (
        <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan-400/85 px-1 text-[9px] font-bold text-slate-950">
          {badge}
        </span>
      )}
    </button>
  )
}
