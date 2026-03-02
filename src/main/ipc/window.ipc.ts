import { ipcMain, BrowserWindow, dialog } from 'electron'
import { IPC } from '../../shared/types'

export function registerWindowIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.on(IPC.WINDOW_MINIMIZE, () => {
    getWindow()?.minimize()
  })

  ipcMain.on(IPC.WINDOW_MAXIMIZE, () => {
    const win = getWindow()
    if (win) {
      win.isMaximized() ? win.unmaximize() : win.maximize()
    }
  })

  ipcMain.on(IPC.WINDOW_CLOSE, () => {
    getWindow()?.close()
  })

  ipcMain.handle(IPC.DIALOG_OPEN_FILE, async (_, options: Electron.OpenDialogOptions = {}) => {
    const win = getWindow()
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return result
  })
}
