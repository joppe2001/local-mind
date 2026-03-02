import { create } from 'zustand'
import { AppSettings } from '../../shared/types'

interface SettingsStore {
  settings: AppSettings
  isLoaded: boolean
  loadSettings: () => Promise<void>
  saveSettings: (settings: AppSettings) => Promise<void>
}

const DEFAULT_SETTINGS: AppSettings = {
  anthropicApiKey: '',
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaKeepAlive: '5m',
  theme: 'dark'
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  settings: DEFAULT_SETTINGS,
  isLoaded: false,

  loadSettings: async () => {
    const settings = await window.api.getSettings()
    set({ settings, isLoaded: true })
  },

  saveSettings: async (settings) => {
    await window.api.saveSettings(settings)
    set({ settings })
  }
}))
