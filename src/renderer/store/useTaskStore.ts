import { create } from 'zustand'
import { Task } from '../../shared/types'
import { useChatStore } from './useChatStore'

interface TaskStore {
  tasks: Task[]
  isLoaded: boolean
  loadTasks: () => Promise<void>
  createTask: (agentId: string, title: string, goal: string) => Promise<Task>
  replyToTask: (taskId: string, message: string) => Promise<void>
  pauseTask: (id: string) => Promise<void>
  resumeTask: (id: string) => Promise<void>
  editTask: (taskId: string, title: string, goal: string) => Promise<void>
  rerunTask: (id: string) => Promise<void>
  completeTask: (id: string) => Promise<void>
  cancelTask: (id: string) => Promise<void>
  deleteTask: (id: string) => Promise<void>
  updateTask: (task: Task) => void
}

export const useTaskStore = create<TaskStore>((set) => ({
  tasks: [],
  isLoaded: false,

  loadTasks: async () => {
    const tasks = await window.api.getTasks()
    set({ tasks: tasks.slice().reverse(), isLoaded: true })
  },

  createTask: async (agentId, title, goal) => {
    const task = await window.api.createTask({ agentId, title, goal })
    set(state => ({ tasks: [task, ...state.tasks] }))
    // Sync the new task conversation into the chat store so stream events are tracked
    await useChatStore.getState().loadConversations()
    // The agent saves the user (goal) message asynchronously — if the race means the
    // conversation loaded empty, add the goal optimistically so the user sees something.
    const conv = useChatStore.getState().conversations.find(c => c.id === task.conversationId)
    if (conv && conv.messages.length === 0) {
      useChatStore.getState().addMessage(task.conversationId, {
        id: `goal-${Date.now()}`,
        role: 'user',
        content: goal,
        timestamp: Date.now()
      })
    }
    return task
  },

  replyToTask: async (taskId, message) => {
    // Optimistically add user message to the task conversation in chat store
    const { addMessage } = useChatStore.getState()
    const task = useTaskStore.getState().tasks.find(t => t.id === taskId)
    if (task) {
      addMessage(task.conversationId, {
        id: `user-${Date.now()}`,
        role: 'user',
        content: message,
        timestamp: Date.now()
      })
    }
    await window.api.replyToTask(taskId, message)
  },

  pauseTask: async (id) => {
    await window.api.pauseTask(id)
  },

  resumeTask: async (id) => {
    await window.api.resumeTask(id)
  },

  editTask: async (taskId, title, goal) => {
    await window.api.editTask(taskId, title, goal)
  },

  rerunTask: async (id) => {
    // Clear the conversation in the chat store so old messages don't flash
    const task = useTaskStore.getState().tasks.find(t => t.id === id)
    if (task) {
      useChatStore.getState().loadConversations()
    }
    await window.api.rerunTask(id)
    await useChatStore.getState().loadConversations()
  },

  completeTask: async (id) => {
    await window.api.completeTask(id)
  },

  cancelTask: async (id) => {
    await window.api.cancelTask(id)
  },

  deleteTask: async (id) => {
    await window.api.deleteTask(id)
    set(state => ({ tasks: state.tasks.filter(t => t.id !== id) }))
  },

  updateTask: (task) => {
    set(state => ({
      tasks: state.tasks.map(t => t.id === task.id ? task : t)
    }))
  }
}))
