// ─── Types ────────────────────────────────────────────────────────────────────

export interface QuizQuestion {
  id: string
  type: 'open' | 'multiple_choice'
  text: string
  options?: string[]
  hint?: string
}

// ─── Parser ───────────────────────────────────────────────────────────────────

export interface ParsedQuiz {
  cleanContent: string
  questions: QuizQuestion[]
}

export function parseQuiz(content: string): ParsedQuiz | null {
  const match = /<quiz>([\s\S]*?)<\/quiz>/i.exec(content)
  if (!match) return null

  const cleanContent = content.replace(/<quiz>[\s\S]*?<\/quiz>/i, '').trim()
  const quizBody = match[1]
  const questions: QuizQuestion[] = []

  const qRegex = /<question\s+([^>]*)>([\s\S]*?)<\/question>/gi
  let m: RegExpExecArray | null

  while ((m = qRegex.exec(quizBody)) !== null) {
    const attrStr = m[1]
    const text = m[2].trim()

    const attrs: Record<string, string> = {}
    const attrRe = /(\w+)="([^"]*)"/g
    let a: RegExpExecArray | null
    while ((a = attrRe.exec(attrStr)) !== null) attrs[a[1]] = a[2]

    questions.push({
      id: attrs.id ?? String(questions.length + 1),
      type: attrs.type === 'multiple_choice' ? 'multiple_choice' : 'open',
      text,
      options: attrs.options ? attrs.options.split('|').map(o => o.trim()).filter(Boolean) : undefined,
      hint: attrs.hint
    })
  }

  return questions.length > 0 ? { cleanContent, questions } : null
}

// ─── Format submitted answers as a message string sent back to the model ──────

export function formatQuizAnswers(questions: QuizQuestion[], answers: Record<string, string>): string {
  const lines = ['**My quiz answers:**', '']
  questions.forEach((q, i) => {
    lines.push(`**${i + 1}. ${q.text}**`)
    lines.push(answers[q.id]?.trim() ?? '(no answer)')
    lines.push('')
  })
  return lines.join('\n').trim()
}
