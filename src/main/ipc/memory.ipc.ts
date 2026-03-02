import { ipcMain } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import { IPC, Memory } from '../../shared/types'
import { AppStore } from '../store/AppStore'

export function registerMemoryIpc(): void {
  ipcMain.handle(IPC.MEMORY_GET, async (_e, agentId: string) => {
    const all = await AppStore.getMemories()
    return all.filter(m => m.agentId === agentId)
  })

  ipcMain.handle(IPC.MEMORY_ADD, async (_e, { agentId, content }: { agentId: string; content: string }) => {
    const memories = await AppStore.getMemories()
    const memory: Memory = { id: uuidv4(), agentId, content, createdAt: Date.now() }
    await AppStore.setMemories([...memories, memory])
    return memory
  })

  ipcMain.handle(IPC.MEMORY_DELETE, async (_e, id: string) => {
    const memories = await AppStore.getMemories()
    await AppStore.setMemories(memories.filter(m => m.id !== id))
  })

  ipcMain.handle(IPC.MEMORY_CLEAR, async (_e, agentId: string) => {
    const memories = await AppStore.getMemories()
    await AppStore.setMemories(memories.filter(m => m.agentId !== agentId))
  })
}
