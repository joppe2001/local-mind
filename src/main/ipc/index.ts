import { BrowserWindow } from 'electron'
import { registerAgentIpc } from './agent.ipc'
import { registerSettingsIpc } from './settings.ipc'
import { registerWindowIpc } from './window.ipc'
import { registerTaskIpc } from './task.ipc'
import { registerMemoryIpc } from './memory.ipc'
import { registerFileIpc } from './file.ipc'

export function registerAllIpc(getWindow: () => BrowserWindow | null): void {
  registerAgentIpc(getWindow)
  registerSettingsIpc()
  registerWindowIpc(getWindow)
  registerTaskIpc(getWindow)
  registerMemoryIpc()
  registerFileIpc()
}
