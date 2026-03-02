import { ipcMain } from 'electron'
import { readFile } from 'fs/promises'
import { IPC } from '../../shared/types'

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'])
const TEXT_EXTS = new Set([
  'txt', 'md', 'markdown', 'json', 'js', 'ts', 'tsx', 'jsx', 'py', 'rs',
  'go', 'java', 'c', 'cpp', 'h', 'cs', 'rb', 'php', 'html', 'css', 'scss',
  'yaml', 'yml', 'toml', 'env', 'sh', 'bash', 'zsh', 'fish', 'sql', 'csv',
  'xml', 'svg', 'graphql', 'prisma', 'lock', 'conf', 'config'
])

export interface FileReadResult {
  name: string
  type: 'image' | 'text'
  mimeType: string
  data: string   // base64 for images, utf-8 text for text files
}

export function registerFileIpc(): void {
  ipcMain.handle(IPC.FILE_READ, async (_e, filePath: string): Promise<FileReadResult> => {
    const name = filePath.split('/').pop() ?? filePath
    const ext = name.split('.').pop()?.toLowerCase() ?? ''

    if (IMAGE_EXTS.has(ext)) {
      const buf = await readFile(filePath)
      const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
        : ext === 'png' ? 'image/png'
        : ext === 'gif' ? 'image/gif'
        : ext === 'webp' ? 'image/webp'
        : 'image/png'
      return { name, type: 'image', mimeType, data: buf.toString('base64') }
    }

    // Everything else: read as text (truncate very large files)
    const raw = await readFile(filePath, 'utf-8')
    const data = raw.length > 100_000 ? raw.slice(0, 100_000) + '\n[truncated — file too large]' : raw
    return { name, type: 'text', mimeType: 'text/plain', data }
  })

}
