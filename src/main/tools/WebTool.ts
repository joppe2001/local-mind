import { load } from 'cheerio'
import { ToolExecutor } from './ToolRegistry'

const MAX_CONTENT = 20_000
const FETCH_TIMEOUT_MS = 15_000
const MAX_REDIRECT_HOPS = 3

/** Combines the AbortSignal from the agent with a per-request timeout. */
function fetchWithTimeout(url: string, opts: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  // If caller already has a signal, abort ours when theirs fires
  opts.signal?.addEventListener('abort', () => controller.abort())
  return fetch(url, { ...opts, signal: controller.signal }).finally(() => clearTimeout(timer))
}

export class WebTool implements ToolExecutor {
  async execute(input: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    if ('query' in input) {
      return this.webSearch(input.query as string, signal)
    } else {
      return this.webFetch(input.url as string, input.selector as string | undefined, signal)
    }
  }

  private async webFetch(url: string, selector?: string, signal?: AbortSignal): Promise<string> {
    let targetUrl = normalizeSearchResultUrl(url, '')
    let response: Response
    try {
      response = await fetchWithTimeout(targetUrl, {
        signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LocalMind/1.0)' }
      }, FETCH_TIMEOUT_MS)
    } catch (err: any) {
      if (err?.name === 'AbortError') throw new Error(`web_fetch timed out after ${FETCH_TIMEOUT_MS / 1000}s: ${targetUrl}`)
      throw err
    }

    // Follow common HTML meta-refresh redirects (used by DDG redirect pages).
    let hops = 0
    while (hops < MAX_REDIRECT_HOPS) {
      const contentType = (response.headers.get('content-type') || '').toLowerCase()
      if (!contentType.includes('text/html')) break
      const htmlPreview = await response.text()
      const redirected = extractMetaRefreshTarget(htmlPreview, targetUrl)
      if (!redirected || redirected === targetUrl) {
        const $ = load(htmlPreview)
        // Remove scripts and styles
        $('script, style, nav, footer, header').remove()

        const target = selector ? $(selector) : $('body')
        let text = target.text()
          .replace(/\s+/g, ' ')
          .trim()

        if (text.length > MAX_CONTENT) {
          text = text.slice(0, MAX_CONTENT) + '\n[content truncated]'
        }
        return text || '(no content extracted)'
      }

      targetUrl = normalizeSearchResultUrl(redirected, '')
      hops += 1
      response = await fetchWithTimeout(targetUrl, {
        signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LocalMind/1.0)' }
      }, FETCH_TIMEOUT_MS)
    }

    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    const html = await response.text()
    const $ = load(html)

    // Remove scripts and styles
    $('script, style, nav, footer, header').remove()

    const target = selector ? $(selector) : $('body')
    let text = target.text()
      .replace(/\s+/g, ' ')
      .trim()

    if (text.length > MAX_CONTENT) {
      text = text.slice(0, MAX_CONTENT) + '\n[content truncated]'
    }
    return text || '(no content extracted)'
  }

  private async webSearch(query: string, signal?: AbortSignal): Promise<string> {
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
    let response: Response
    try {
      response = await fetchWithTimeout(searchUrl, {
        signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; LocalMind/1.0)',
          'Accept': 'text/html'
        }
      }, FETCH_TIMEOUT_MS)
    } catch (err: any) {
      if (err?.name === 'AbortError') throw new Error(`web_search timed out after ${FETCH_TIMEOUT_MS / 1000}s`)
      throw err
    }
    if (!response.ok) throw new Error(`Search failed: HTTP ${response.status}`)
    const html = await response.text()
    const $ = load(html)

    const results: Array<{ title: string; url: string; snippet: string }> = []

    $('.result').slice(0, 5).each((_, el) => {
      const linkEl = $(el).find('a.result__a').first()
      const href = linkEl.attr('href') || ''
      const title = $(el).find('.result__title').text().trim()
      const shownUrl = $(el).find('.result__url').text().trim()
      const url = normalizeSearchResultUrl(href, shownUrl)
      const snippet = $(el).find('.result__snippet').text().trim()
      if (title) results.push({ title, url, snippet })
    })

    if (results.length === 0) {
      // DuckDuckGo HTML structure may have changed — return a hint so the model
      // knows the search ran but parsing failed, rather than just "no results"
      const rawText = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 500)
      return `No structured results parsed. Raw page snippet: ${rawText || '(empty)'}`
    }

    return results
      .map((r, i) => `${i + 1}. **${r.title}**\n   URL: ${r.url}\n   ${r.snippet}`)
      .join('\n\n')
  }
}

function normalizeSearchResultUrl(href: string, shownUrl: string): string {
  const shown = shownUrl.trim()
  const raw = href.trim().replace(/^["'`]+|["'`]+$/g, '')

  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    const decoded = tryDecodeDuckDuckGoRedirect(raw)
    return sanitizeSearchUrl(decoded || raw)
  }
  if (raw.startsWith('//')) {
    const absolute = `https:${raw}`
    const decoded = tryDecodeDuckDuckGoRedirect(absolute)
    return sanitizeSearchUrl(decoded || absolute)
  }

  if (raw.startsWith('/l/?')) {
    try {
      const parsed = new URL(`https://html.duckduckgo.com${raw}`)
      const uddg = parsed.searchParams.get('uddg')
      if (uddg) return sanitizeSearchUrl(decodeURIComponent(uddg))
    } catch {
      // ignore parse failures and use fallback below
    }
  }

  if (shown.startsWith('http://') || shown.startsWith('https://')) return sanitizeSearchUrl(shown)
  if (shown) return sanitizeSearchUrl(`https://${shown}`)

  return sanitizeSearchUrl(raw || shown || '(unknown URL)')
}

function tryDecodeDuckDuckGoRedirect(url: string): string | null {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    const isDuckDuckGo = host === 'duckduckgo.com' || host === 'html.duckduckgo.com' || host === 'www.duckduckgo.com'
    if (!isDuckDuckGo) return null
    if (!parsed.pathname.startsWith('/l/')) return null
    const uddg = parsed.searchParams.get('uddg')
    if (!uddg) return null
    return decodeURIComponent(uddg)
  } catch {
    return null
  }
}

function sanitizeSearchUrl(input: string): string {
  if (!input) return input
  let url = input.trim()

  // Some model outputs attach DDG's `rut` tracker without a `?`; strip it.
  if (!url.includes('?') && /&rut=/i.test(url)) {
    url = url.replace(/&rut=[^#\s]+/gi, '')
  }

  const decoded = tryDecodeDuckDuckGoRedirect(url)
  if (decoded) url = decoded

  try {
    const parsed = new URL(url)
    for (const key of [...parsed.searchParams.keys()]) {
      const lower = key.toLowerCase()
      if (
        lower === 'rut' ||
        lower === 'gclid' ||
        lower === 'fbclid' ||
        lower === 'msclkid' ||
        lower.startsWith('utm_')
      ) {
        parsed.searchParams.delete(key)
      }
    }
    return parsed.toString()
  } catch {
    return url
  }
}

function extractMetaRefreshTarget(html: string, baseUrl: string): string | null {
  const match = html.match(/<meta[^>]+http-equiv=['"]?refresh['"]?[^>]*content=['"]([^'"]+)['"]/i)
  if (!match?.[1]) return null
  const content = match[1]
  const urlMatch = content.match(/url\s*=\s*(.+)$/i)
  if (!urlMatch?.[1]) return null
  const rawTarget = urlMatch[1].trim().replace(/^['"]|['"]$/g, '')
  if (!rawTarget) return null
  try {
    return new URL(rawTarget, baseUrl).toString()
  } catch {
    return null
  }
}
