import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import { CodeBlock } from './CodeBlock'

// Dangerous HAST element tag names that must never be rendered into the app DOM.
// These are stripped whether they arrive as raw strings or as parsed HAST elements.
const DANGEROUS_TAGS = new Set([
  'script', 'style', 'link', 'meta', 'base',
  'iframe', 'frame', 'frameset', 'object', 'embed',
  'form', 'input', 'button', 'select', 'textarea',
  'noscript', 'template', 'slot', 'shadow',
])

// Comprehensive rehype sanitiser — removes BOTH `raw` string nodes AND any
// parsed element nodes whose tag name is on the dangerous list.
// This covers two separate leak paths:
//   1. `raw` nodes — unparsed HTML strings that react-markdown renders via
//      dangerouslySetInnerHTML (allowDangerousHtml path)
//   2. `element` nodes — HTML that remark-gfm or remark-rehype already parsed
//      into proper HAST elements (e.g. when allowDangerousHtml:true is the
//      effective default in the installed react-markdown version)
function rehypeSanitize() {
  return (tree: any) => {
    function clean(node: any): void {
      if (!Array.isArray(node.children)) return
      node.children = node.children.filter((c: any) => {
        if (c.type === 'raw') return false
        if (c.type === 'element' && DANGEROUS_TAGS.has((c.tagName ?? '').toLowerCase())) return false
        return true
      })
      node.children.forEach(clean)
    }
    clean(tree)
  }
}

// Recursively extract plain text from React children.
// Prevents React elements from leaking through code component children
// and being rendered as actual HTML instead of as code text.
function extractText(children: React.ReactNode): string {
  if (typeof children === 'string') return children
  if (typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(extractText).join('')
  if (React.isValidElement(children)) {
    return extractText((children.props as any).children)
  }
  return ''
}

interface MarkdownContentProps {
  content: string
  streaming?: boolean
  /** Tighten spacing for compact contexts like task conversation */
  compact?: boolean
}

export function MarkdownContent({ content, streaming, compact }: MarkdownContentProps) {
  const textSize  = compact ? 'text-[13px]' : 'text-sm'
  const headColor = 'text-white'
  const paraClass = `${textSize} text-white/85 leading-relaxed mb-2 last:mb-0`

  return (
    <div className="prose prose-invert prose-sm max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeSanitize, rehypeKatex]}
        remarkRehypeOptions={{ allowDangerousHtml: false }}
        components={{
          // Component-level last-resort safety nets — in case any dangerous
          // element somehow survives the rehype sanitisation pass.
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          style: () => null as any,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          script: () => null as any,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          link: () => null as any,

          // Wrap <pre> blocks transparently — the code component handles all rendering
          pre({ children }) {
            return <>{children}</>
          },
          code({ className, children }) {
            const match = /language-(\w+)/.exec(className || '')
            // Always extract plain text — prevents React elements from leaking
            // through as rendered HTML when LLM output contains inline elements
            const codeText = extractText(children).replace(/\n$/, '')
            // Treat as a block if: has a language specifier OR contains newlines
            const isBlock = !!match || codeText.includes('\n')
            if (isBlock) {
              return (
                <CodeBlock
                  code={codeText}
                  language={match?.[1] || 'text'}
                />
              )
            }
            return (
              <code className="bg-white/10 rounded px-1 py-0.5 text-xs font-mono text-purple-300">
                {codeText}
              </code>
            )
          },
          p({ children }) {
            return <p className={paraClass}>{children}</p>
          },
          ul({ children }) {
            return <ul className={`${textSize} text-white/85 list-disc pl-4 space-y-0.5 mb-2`}>{children}</ul>
          },
          ol({ children }) {
            return <ol className={`${textSize} text-white/85 list-decimal pl-4 space-y-0.5 mb-2`}>{children}</ol>
          },
          li({ children }) {
            return <li className="leading-relaxed">{children}</li>
          },
          h1({ children }) {
            return <h1 className={`text-base font-semibold ${headColor} mb-2 mt-3 first:mt-0`}>{children}</h1>
          },
          h2({ children }) {
            return <h2 className={`text-sm font-semibold ${headColor} mb-1.5 mt-3 first:mt-0`}>{children}</h2>
          },
          h3({ children }) {
            return <h3 className={`text-sm font-medium text-white/90 mb-1 mt-2 first:mt-0`}>{children}</h3>
          },
          blockquote({ children }) {
            return (
              <blockquote className="border-l-2 border-purple-500/50 pl-3 text-white/60 italic my-2">
                {children}
              </blockquote>
            )
          },
          strong({ children }) {
            return <strong className="font-semibold text-white">{children}</strong>
          },
          em({ children }) {
            return <em className="italic text-white/75">{children}</em>
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                className="text-purple-400 hover:text-purple-300 underline"
                target="_blank"
                rel="noreferrer"
              >
                {children}
              </a>
            )
          },
          hr() {
            return <hr className="border-white/10 my-3" />
          },
          table({ children }) {
            return (
              <div className="overflow-x-auto my-3 rounded-lg border border-white/10">
                <table className="w-full text-xs text-white/80 border-collapse">{children}</table>
              </div>
            )
          },
          thead({ children }) {
            return <thead className="bg-white/5 text-white/60 uppercase tracking-wide">{children}</thead>
          },
          tbody({ children }) {
            return <tbody className="divide-y divide-white/5">{children}</tbody>
          },
          tr({ children }) {
            return <tr className="hover:bg-white/3 transition-colors">{children}</tr>
          },
          th({ children }) {
            return <th className="px-3 py-2 text-left font-semibold text-[11px] text-white/50 whitespace-nowrap">{children}</th>
          },
          td({ children }) {
            return <td className="px-3 py-2 text-[12px] text-white/75 whitespace-pre-wrap break-words">{children}</td>
          }
        }}
      >
        {content}
      </ReactMarkdown>
      {streaming && (
        <span className="inline-block w-2 h-[14px] bg-purple-400/80 animate-pulse rounded-sm translate-y-0.5 ml-0.5" />
      )}
    </div>
  )
}
