import { create } from 'zustand'
import { Conversation, Message, AssistantMessage, ToolCall, StreamEvent, UsageLevel } from '../../shared/types'

interface ChatStore {
  conversations: Conversation[]
  activeConversationId: string | null
  isRunning: boolean
  isLoaded: boolean
  usageLevel: UsageLevel

  loadConversations: () => Promise<void>
  createConversation: (agentId: string) => Promise<Conversation>
  clearConversation: (id: string) => Promise<void>
  deleteConversation: (id: string) => Promise<void>
  setActiveConversation: (id: string | null) => void
  setUsageLevel: (level: UsageLevel) => void
  getActiveConversation: () => Conversation | null
  getConversationsForAgent: (agentId: string) => Conversation[]
  addMessage: (conversationId: string, message: Message) => void
  reloadConversation: (id: string) => Promise<void>

  // Stream event handlers
  handleStreamEvent: (event: StreamEvent) => void
  setRunning: (running: boolean) => void
}

export const useChatStore = create<ChatStore>((set, get) => ({
  conversations: [],
  activeConversationId: null,
  isRunning: false,
  isLoaded: false,
  usageLevel: 'medium',

  loadConversations: async () => {
    const conversations = await window.api.getConversations()
    set({ conversations, isLoaded: true })
  },

  createConversation: async (agentId) => {
    const conversation = await window.api.createConversation(agentId)
    set(state => ({ conversations: [...state.conversations, conversation] }))
    return conversation
  },

  clearConversation: async (id) => {
    await window.api.clearConversation(id)
    set(state => ({
      conversations: state.conversations.map(c =>
        c.id === id ? { ...c, messages: [], title: 'New conversation', updatedAt: Date.now() } : c
      )
    }))
  },

  deleteConversation: async (id) => {
    await window.api.deleteConversation(id)
    set(state => ({
      conversations: state.conversations.filter(c => c.id !== id),
      activeConversationId: state.activeConversationId === id
        ? (state.conversations.find(c => c.id !== id)?.id || null)
        : state.activeConversationId
    }))
  },

  setActiveConversation: (id) => set({ activeConversationId: id }),
  setUsageLevel: (level) => set({ usageLevel: level }),

  getActiveConversation: () => {
    const { conversations, activeConversationId } = get()
    return conversations.find(c => c.id === activeConversationId) || null
  },

  getConversationsForAgent: (agentId) => {
    return get().conversations.filter(c => c.agentId === agentId)
  },

  addMessage: (conversationId, message) => {
    set(state => ({
      conversations: state.conversations.map(c =>
        c.id === conversationId
          ? { ...c, messages: [...c.messages, message], updatedAt: Date.now() }
          : c
      )
    }))
  },

  reloadConversation: async (id) => {
    const conversations = await window.api.getConversations()
    const updated = conversations.find((c: Conversation) => c.id === id)
    if (updated) {
      set(state => ({
        conversations: state.conversations.map(c => c.id === id ? updated : c)
      }))
    }
  },

  handleStreamEvent: (event: StreamEvent) => {
    set(state => {
      const convIdx = state.conversations.findIndex(c => c.id === event.conversationId)
      if (convIdx < 0) return state

      const conversations = [...state.conversations]
      const conv = { ...conversations[convIdx] }
      const messages = [...conv.messages]

      if (event.type === 'thinking_delta') {
        const msgIdx = messages.findIndex(m => m.id === event.messageId)
        if (msgIdx >= 0) {
          const msg = { ...messages[msgIdx] } as AssistantMessage
          msg.thinking = (msg.thinking || '') + event.delta
          msg.isThinking = true
          messages[msgIdx] = msg
        } else {
          const newMsg: AssistantMessage = {
            id: event.messageId,
            role: 'assistant',
            content: '',
            thinking: event.delta,
            isThinking: true,
            toolCalls: [],
            isStreaming: true,
            timestamp: Date.now()
          }
          messages.push(newMsg)
        }
      } else if (event.type === 'text_delta') {
        const msgIdx = messages.findIndex(m => m.id === event.messageId)
        if (msgIdx >= 0) {
          const msg = { ...messages[msgIdx] } as AssistantMessage
          msg.content = (msg.content || '') + event.delta
          msg.isThinking = false  // thinking done, content starting
          messages[msgIdx] = msg
        } else {
          // New streaming message (no thinking phase)
          const newMsg: AssistantMessage = {
            id: event.messageId,
            role: 'assistant',
            content: event.delta,
            toolCalls: [],
            isStreaming: true,
            timestamp: Date.now()
          }
          messages.push(newMsg)
        }
      } else if (event.type === 'tool_call_start') {
        // Find the target assistant message by ID; create it if it hasn't appeared yet
        // (models that go straight to tool use emit no text_delta first)
        const msgIdx = messages.findIndex(m => m.id === event.messageId)
        if (msgIdx >= 0) {
          const msg = { ...messages[msgIdx] } as AssistantMessage
          msg.toolCalls = [...msg.toolCalls, event.toolCall]
          messages[msgIdx] = msg
        } else {
          messages.push({
            id: event.messageId,
            role: 'assistant',
            content: '',
            toolCalls: [event.toolCall],
            isStreaming: true,
            timestamp: Date.now()
          } as AssistantMessage)
        }
      } else if (event.type === 'tool_call_end') {
        // Update tool call status
        for (let i = 0; i < messages.length; i++) {
          if (messages[i].role === 'assistant') {
            const msg = messages[i] as AssistantMessage
            const tcIdx = msg.toolCalls.findIndex(tc => tc.id === event.toolCallId)
            if (tcIdx >= 0) {
              const updatedToolCalls = [...msg.toolCalls]
              updatedToolCalls[tcIdx] = {
                ...updatedToolCalls[tcIdx],
                output: event.output,
                status: event.isError ? 'error' : 'done',
                endedAt: Date.now()
              }
              messages[i] = { ...msg, toolCalls: updatedToolCalls }
              break
            }
          }
        }
      } else if (event.type === 'turn_end') {
        const msgIdx = messages.findIndex(m => m.id === event.messageId)
        if (msgIdx >= 0) {
          messages[msgIdx] = { ...messages[msgIdx], isStreaming: false } as AssistantMessage
        }
        // Mark all assistant messages as not streaming
        for (let i = 0; i < messages.length; i++) {
          if (messages[i].role === 'assistant') {
            messages[i] = { ...messages[i], isStreaming: false } as AssistantMessage
          }
        }
      } else if (event.type === 'error') {
        // Mark any streaming messages as done and surface the error in the last one
        let surfaced = false
        for (let i = messages.length - 1; i >= 0; i--) {
          if (messages[i].role === 'assistant' && (messages[i] as AssistantMessage).isStreaming) {
            const msg = { ...messages[i] as AssistantMessage }
            msg.isStreaming = false
            if (!msg.content) msg.content = `⚠️ ${event.error}`
            messages[i] = msg
            surfaced = true
            break
          }
        }
        if (!surfaced) {
          // Add a visible error message
          messages.push({
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: `⚠️ ${event.error}`,
            toolCalls: [],
            isStreaming: false,
            timestamp: Date.now()
          } as AssistantMessage)
        }
      }

      conv.messages = messages
      conv.updatedAt = Date.now()
      conversations[convIdx] = conv

      return { conversations }
    })
  },

  setRunning: (running) => set({ isRunning: running })
}))
