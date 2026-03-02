import { VectorMemory } from './memory'

export class SemanticResponseCache {
  private memory: VectorMemory
  private threshold: number

  constructor(memory: VectorMemory, threshold = 0.92) {
    this.memory = memory
    this.threshold = threshold
  }

  async get(query: string, signal?: AbortSignal): Promise<string | null> {
    return this.memory.queryCache(query, this.threshold, signal)
  }

  async set(query: string, response: string, signal?: AbortSignal): Promise<void> {
    await this.memory.addToCache(query, response, signal)
  }
}
