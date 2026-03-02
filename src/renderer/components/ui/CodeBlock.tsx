import React, { useEffect, useState } from 'react'
import { createHighlighter, type Highlighter } from 'shiki'
import { Copy, Check, Play } from 'lucide-react'
import { useArtifactStore } from '../../store/useArtifactStore'

// Broad language set — covers virtually everything a model will output
const LANGS = [
  'javascript', 'typescript', 'jsx', 'tsx',
  'python', 'ruby', 'php', 'lua', 'perl', 'r', 'julia',
  'bash', 'sh', 'zsh', 'fish', 'powershell',
  'c', 'cpp', 'csharp', 'java', 'kotlin', 'swift', 'objc',
  'rust', 'go', 'scala', 'haskell', 'elixir', 'clojure', 'erlang',
  'html', 'css', 'scss', 'sass', 'vue', 'svelte',
  'json', 'yaml', 'toml', 'xml', 'ini', 'env',
  'sql', 'graphql', 'prisma',
  'markdown', 'latex', 'tex',
  'diff', 'http', 'regex',
  'dockerfile', 'nginx', 'apache',
  'proto', 'terraform', 'bicep',
  'text'
] as const

let highlighterPromise: Promise<Highlighter> | null = null

function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: ['tokyo-night'],
      langs: [...LANGS]
    })
  }
  return highlighterPromise
}

// Best-effort language detection for unlabeled code blocks
function detectLanguage(code: string): string {
  const s = code.trim()

  // JSON — must parse cleanly
  if (/^\s*[{[]/.test(s)) {
    try { JSON.parse(s); return 'json' } catch { /* not JSON */ }
  }

  // HTML/XML
  if (/^\s*<[a-zA-Z!]/.test(s) && /<\/[a-zA-Z]>/.test(s)) return 'html'

  // SQL
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WITH|EXPLAIN)\b/i.test(s)) return 'sql'

  // Bash/shell (shebang or common shell commands as first token)
  if (/^#!\/(?:usr\/bin\/env\s+)?(?:bash|sh|zsh|fish|python|node)/.test(s)) {
    if (/python/.test(s.split('\n')[0])) return 'python'
    return 'bash'
  }
  if (/^\s*(?:sudo|apt|brew|npm|pip|git|cd|ls|echo|export|chmod|mkdir|curl|wget)\s/.test(s)) return 'bash'

  // Python
  if (/(?:^|\n)\s*(?:def |class |import |from \w+ import|async def |@\w+)\s/.test(s)) return 'python'
  if (/^\s*(?:print|input|range|len)\(/.test(s)) return 'python'

  // Rust
  if (/(?:^|\n)\s*(?:fn |pub fn |let mut |use std::|impl |pub struct |enum \w+|#\[derive)/.test(s)) return 'rust'

  // Go
  if (/(?:^|\n)\s*(?:func |package |import \(|go \w+\()/.test(s)) return 'go'

  // TypeScript (check before JS — more specific)
  if (/(?::\s*(?:string|number|boolean|void|any|never|unknown)|interface \w+|type \w+\s*=|<[A-Z]\w*>|as const)/.test(s)) return 'typescript'

  // JavaScript / JSX
  if (/(?:const|let|var)\s+\w+|=>\s*[({]|import\s+.*from|export\s+(?:default|const)|require\(/.test(s)) {
    if (/<[A-Z][a-zA-Z]+[\s/>]/.test(s) || /return\s*\([\s\S]*?</.test(s)) return 'tsx'
    return 'javascript'
  }

  // CSS / SCSS
  if (/[a-z-]+\s*:\s*[^;{]+;/.test(s) && /[{]/.test(s)) {
    if (/\$\w+|@mixin|@include|&:/.test(s)) return 'scss'
    return 'css'
  }

  // YAML
  if (/^[\w-]+:\s+\S/.test(s) && !/[;{}()]/.test(s)) return 'yaml'

  // TOML
  if (/^\[[\w.]+\]/.test(s) || /^\w+\s*=\s*(?:"|'|\d|\[|true|false)/.test(s)) return 'toml'

  // Dockerfile
  if (/^\s*(?:FROM|RUN|CMD|ENTRYPOINT|COPY|ADD|ENV|ARG|EXPOSE|WORKDIR|VOLUME)\s/im.test(s)) return 'dockerfile'

  // Diff
  if (/^(?:---|\+\+\+|@@\s+-\d+)/.test(s) || /^[+-](?![+-])/.test(s)) return 'diff'

  // GraphQL
  if (/(?:query|mutation|subscription|fragment)\s+\w+|type \w+\s*\{/.test(s)) return 'graphql'

  // LaTeX
  if (/\\(?:begin|end|usepackage|documentclass|section|frac|sum|int)\b/.test(s)) return 'latex'

  // C/C++ (after Rust/Go checks)
  if (/#include\s*[<"]|int\s+main\s*\(|std::|cout\s*<</.test(s)) {
    if (/(?:class |namespace |std::|cout|endl|vector<)/.test(s)) return 'cpp'
    return 'c'
  }

  return 'text'
}

interface CodeBlockProps {
  code: string
  language?: string
  className?: string
}

const PREVIEWABLE = new Set(['html', 'css', 'javascript', 'js', 'typescript', 'ts', 'jsx', 'tsx', 'svg'])

function buildArtifactHtml(code: string, lang: string): string {
  if (lang === 'css') {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${code}</style></head><body></body></html>`
  }
  if (lang === 'javascript' || lang === 'js' || lang === 'typescript' || lang === 'ts' || lang === 'jsx' || lang === 'tsx') {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script type="module">\n${code}\n</script></body></html>`
  }
  if (lang === 'svg') {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{display:flex;align-items:center;justify-content:center;margin:0;background:#1a1a1a}</style></head><body>${code}</body></html>`
  }
  return code // html — use as-is
}

export function CodeBlock({ code, language = 'text', className = '' }: CodeBlockProps) {
  const [html, setHtml] = useState('')
  const [copied, setCopied] = useState(false)
  const { setArtifact } = useArtifactStore()

  // Resolve language: if unspecified/generic, try auto-detection
  const resolvedLang = (!language || language === 'text' || language === 'plaintext')
    ? detectLanguage(code)
    : language

  useEffect(() => {
    getHighlighter().then(hl => {
      const loadedLangs = hl.getLoadedLanguages()
      const lang = loadedLangs.includes(resolvedLang as any) ? resolvedLang : 'text'
      let highlighted = hl.codeToHtml(code, {
        lang,
        theme: 'tokyo-night',
        transformers: []
      })
      // Strip any injected <style>/<script>/<link> blocks that some Shiki
      // builds emit, and any stray attributes that could run JS (on*).
      // This prevents Shiki output from affecting host page styling.
      highlighted = highlighted
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<link\b[^>]*>/gi, '')
        .replace(/\s+on\w+="[^"]*"/gi, '')
        .replace(/\s+on\w+='[^']*'/gi, '')
      setHtml(highlighted)
    }).catch(() => {
      // Escape the code content before injecting — prevents raw HTML in the
      // code from being rendered as actual DOM elements in the fallback path.
      const escaped = code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
      setHtml(`<pre>${escaped}</pre>`)
    })
  }, [code, resolvedLang])

  const copy = async () => {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const canPreview = PREVIEWABLE.has(resolvedLang)
  const label = resolvedLang === 'text' ? '' : resolvedLang

  return (
    <div className={`relative group rounded-lg overflow-hidden border border-white/10 my-2 ${className}`}>
      <div className="flex items-center justify-between px-3 py-1.5 bg-white/5 border-b border-white/10">
        <span className="text-xs text-white/30 font-mono">{label || 'code'}</span>
        <div className="flex items-center gap-0.5">
          {canPreview && (
            <button
              onClick={() => setArtifact(buildArtifactHtml(code, resolvedLang), `${label || 'code'} preview`)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white/10 text-white/30 hover:text-purple-400 transition-colors text-[10px]"
              title="Preview"
            >
              <Play size={10} />
              Preview
            </button>
          )}
          <button
            onClick={copy}
            className="p-1 rounded hover:bg-white/10 text-white/30 hover:text-white/70 transition-colors"
            title="Copy"
          >
            {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          </button>
        </div>
      </div>
      {html ? (
        <div
          className="overflow-x-auto [&>pre]:p-4 [&>pre]:m-0 [&>pre]:text-[13px] [&>pre]:leading-relaxed [&>pre]:font-mono [&>pre]:bg-transparent!"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <pre className="p-4 text-[13px] font-mono text-white/80 overflow-x-auto leading-relaxed">{code}</pre>
      )}
    </div>
  )
}
