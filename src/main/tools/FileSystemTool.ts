import { readFile, writeFile, mkdir } from 'fs/promises'
import { dirname, resolve } from 'path'
import { homedir } from 'os'
import { ToolExecutor } from './ToolRegistry'

const MAX_READ = 100_000

function expandPath(p: string): string {
  if (p.startsWith('~/')) return resolve(homedir(), p.slice(2))
  if (p === '~') return homedir()
  return resolve(p)
}

export class FileSystemTool implements ToolExecutor {
  async execute(input: Record<string, unknown>, _signal?: AbortSignal): Promise<string> {
    const path = expandPath(input.path as string)

    if ('content' in input) {
      // fs_write
      const content = input.content as string
      const mode = (input.mode as string) || 'write'
      await mkdir(dirname(path), { recursive: true })
      if (mode === 'append') {
        const existing = await readFile(path, 'utf-8').catch(() => '')
        await writeFile(path, existing + content, 'utf-8')
      } else {
        await writeFile(path, content, 'utf-8')
      }
      return `Successfully wrote ${content.length} characters to ${path}`
    } else {
      // fs_read
      const data = await readFile(path, 'utf-8')
      if (data.length > MAX_READ) {
        const lineCount = data.slice(0, MAX_READ).split('\n').length
        return data.slice(0, MAX_READ) + `\n[FILE TRUNCATED — showed first ${lineCount} lines / ${MAX_READ} chars of ${data.length} total chars. Use bash with head/sed/grep to read specific sections.]`
      }
      return data
    }
  }
}
