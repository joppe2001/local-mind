import { ipcMain } from 'electron'
import { IPC, AppSettings } from '../../shared/types'
import { AppStore } from '../store/AppStore'

export function registerSettingsIpc(): void {
  ipcMain.handle(IPC.SETTINGS_GET, async () => {
    return AppStore.getSettings()
  })

  ipcMain.handle(IPC.SETTINGS_SAVE, async (_, settings: AppSettings) => {
    await AppStore.setSettings(settings)
    return settings
  })
}
