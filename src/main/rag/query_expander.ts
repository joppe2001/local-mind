import { QUERY_EXPANSION_PROMPT } from './prompts'

export class QueryExpander {
  private baseUrl: string
  private model: string
  private debug: boolean

  constructor(params: { baseUrl: string; model: string; debug?: boolean }) {
    this.baseUrl = params.baseUrl
    this.model = params.model
    this.debug = !!params.debug
  }

  async expandQuery(query: string, n = 4, signal?: AbortSignal): Promise<string[]> {
    const prompt = QUERY_EXPANSION_PROMPT
      .replace('{query}', query)
      .replace('{n}', String(n))

    try {
      const res = await fetch(`${this.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          prompt,
          stream: false,
          options: { temperature: 0.4 }
        }),
        signal
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.json() as { response?: string }
      const parsed = parseJsonArrayOfStrings(data.response || '')
      if (parsed.length > 0) {
        const all = dedupe([query, ...parsed])
        return all.slice(0, n + 1)
      }
    } catch (err: any) {
      this.log('expand:failed', err?.message || String(err))
    }

    return heuristicVariants(query, n)
  }

  private log(...args: unknown[]): void {
    if (!this.debug) return
    console.log('[RAG:QueryExpander]', ...args)
  }
}

function parseJsonArrayOfStrings(text: string): string[] {
  if (!text) return []
  const start = text.indexOf('[')
  const end = text.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  const slice = text.slice(start, end + 1)
  try {
    const parsed = JSON.parse(slice)
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(v => String(v || '').trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

function heuristicVariants(query: string, n: number): string[] {
  const base = query.trim()
  if (!base) return []
  const normalized = base
    .replace(/\b(can you|could you|please|find me|tell me)\b/gi, ' ')
    .replace(/\b(do|use)\s+(a\s+)?web[_\s-]?search\b/gi, ' ')
    .replace(/\bsearch (the )?(web|internet|online)\b/gi, ' ')
    .replace(/[?!.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  const variants = dedupe([
    base,
    normalized,
    normalized.replace(/\bbest ways?\b/gi, 'effective methods'),
    normalized.replace(/\bhow to\b/gi, 'practical steps for'),
    `${normalized} guide`
  ]).filter(Boolean)

  return variants.slice(0, n + 1)
}

function dedupe(items: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const key = item.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(item.trim())
  }
  return out
}
