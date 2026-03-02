const UNCERTAINTY_PATTERNS = [
  /\bi('m| am) not (sure|certain|aware)\b/i,
  /\bi don't know\b/i,
  /\bi think\b/i,
  /\bpossibly\b/i,
  /\bapproximately\b/i,
  /\baround \d/i,
  /\bcould be\b/i,
  /\bmight be\b/i,
  /\bI believe\b/i,
  /\bas of my (knowledge|training|last update)\b/i,
  /\bI ('m|am) unsure\b/i,
  /\bI cannot (confirm|verify|say for certain)\b/i
]

export function detectUncertainty(text: string): string | null {
  for (const pattern of UNCERTAINTY_PATTERNS) {
    const match = pattern.exec(text)
    if (match) return match[0]
  }
  return null
}

export function extractUncertainClaim(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/)
  for (const sentence of sentences) {
    if (UNCERTAINTY_PATTERNS.some(p => p.test(sentence))) {
      return sentence
        .replace(/\bI (think|believe|am not sure|don't know)\b[:,]?\s*/gi, '')
        .trim()
    }
  }
  return text.trim()
}
