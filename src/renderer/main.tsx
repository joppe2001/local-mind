import './tailwind.css'
import 'katex/dist/katex.min.css'
import React, { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { AppShell } from './components/layout/AppShell'
import { useAgentStore } from './store/useAgentStore'
import { useChatStore } from './store/useChatStore'
import { useSettingsStore } from './store/useSettingsStore'
import { useTaskStore } from './store/useTaskStore'
import { useMemoryStore } from './store/useMemoryStore'

function App() {
  const loadAgents = useAgentStore(s => s.loadAgents)
  const loadConversations = useChatStore(s => s.loadConversations)
  const loadSettings = useSettingsStore(s => s.loadSettings)
  const { loadTasks, updateTask } = useTaskStore()
  const { pushMemory } = useMemoryStore()

  useEffect(() => {
    loadAgents()
    loadConversations()
    loadSettings()
    loadTasks()
    const unsubTask = window.api.onTaskUpdated(updateTask)
    const unsubMemory = window.api.onMemoryUpdated(pushMemory)
    return () => { unsubTask(); unsubMemory() }
  }, [])

  return <AppShell />
}

const root = document.getElementById('root')!
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
)
