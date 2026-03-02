import { readFile, writeFile, mkdir } from 'fs/promises'
import { join } from 'path'
import { app } from 'electron'
import { StoreSchema, Agent, Conversation, AppSettings, Task, Memory } from '../../shared/types'

const DEFAULT_SETTINGS: AppSettings = {
  anthropicApiKey: '',
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaKeepAlive: '5m',
  theme: 'dark'
}

const DEFAULT_STORE: StoreSchema = {
  agents: [],
  conversations: [],
  settings: DEFAULT_SETTINGS,
  tasks: [],
  memories: []
}

let _store: StoreSchema | null = null
let _storePath: string | null = null

function getStorePath(): string {
  if (!_storePath) {
    _storePath = join(app.getPath('userData'), 'localmind-store.json')
  }
  return _storePath
}

async function readStore(): Promise<StoreSchema> {
  if (_store) return _store
  const path = getStorePath()
  try {
    const raw = await readFile(path, 'utf-8')
    _store = { ...DEFAULT_STORE, ...JSON.parse(raw) }
  } catch {
    _store = { ...DEFAULT_STORE }
  }
  return _store!
}

async function writeStore(data: StoreSchema): Promise<void> {
  _store = data
  const path = getStorePath()
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, JSON.stringify(data, null, 2), 'utf-8')
}

export class AppStore {
  static async getAgents(): Promise<Agent[]> {
    return (await readStore()).agents
  }

  static async setAgents(agents: Agent[]): Promise<void> {
    const store = await readStore()
    await writeStore({ ...store, agents })
  }

  static async getConversations(): Promise<Conversation[]> {
    return (await readStore()).conversations
  }

  static async setConversations(conversations: Conversation[]): Promise<void> {
    const store = await readStore()
    await writeStore({ ...store, conversations })
  }

  static async getSettings(): Promise<AppSettings> {
    return (await readStore()).settings
  }

  static async setSettings(settings: AppSettings): Promise<void> {
    const store = await readStore()
    await writeStore({ ...store, settings })
  }

  static async getTasks(): Promise<Task[]> {
    return (await readStore()).tasks ?? []
  }

  static async setTasks(tasks: Task[]): Promise<void> {
    const store = await readStore()
    await writeStore({ ...store, tasks })
  }

  static async getMemories(): Promise<Memory[]> {
    return (await readStore()).memories ?? []
  }

  static async setMemories(memories: Memory[]): Promise<void> {
    const store = await readStore()
    await writeStore({ ...store, memories })
  }
}
