import { useEffect } from 'react'
import { useChatStore } from '../store/useChatStore'
import { useAgentStore } from '../store/useAgentStore'
import { FileAttachment } from '../../../shared/types'

export function useStreamingChat() {
  const { handleStreamEvent, setRunning, createConversation, setActiveConversation, activeConversationId, addMessage, reloadConversation, usageLevel } = useChatStore()
  const { activeAgentId } = useAgentStore()

  useEffect(() => {
    const unsubscribe = window.api.onStreamEvent(handleStreamEvent)
    return unsubscribe
  }, [handleStreamEvent])

  const sendMessage = async (message: string, attachments?: FileAttachment[]) => {
    if (!activeAgentId) return

    let convId = activeConversationId

    // Create conversation if none exists for this agent
    if (!convId) {
      const conv = await createConversation(activeAgentId)
      convId = conv.id
      setActiveConversation(convId)
    }

    // Optimistically add user message to renderer store so it appears immediately
    addMessage(convId, {
      id: `user-${Date.now()}`,
      role: 'user',
      content: message,
      attachments: attachments?.length ? attachments : undefined,
      timestamp: Date.now()
    })

    setRunning(true)
    try {
      await window.api.runAgent({
        conversationId: convId,
        agentId: activeAgentId,
        userMessage: message,
        attachments,
        usageLevel
      })
    } finally {
      setRunning(false)
      // Sync renderer store with main process (catches any missed events)
      await reloadConversation(convId)
    }
  }

  const abort = () => {
    if (activeConversationId) {
      window.api.abortAgent(activeConversationId)
      setRunning(false)
    }
  }

  return { sendMessage, abort }
}
