import { spawn } from 'child_process'
import { writeFile, unlink, mkdtemp } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { ToolExecutor } from './ToolRegistry'

const TIMEOUT_MS = 15_000
const MAX_OUTPUT = 50_000

export class CodeExecTool implements ToolExecutor {
  async execute(input: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    const code = input.code as string
    const language = (input.language as string) || 'javascript'
    if (!code) throw new Error('code is required')

    const dir = await mkdtemp(join(tmpdir(), 'localmind-'))
    const ext = language === 'python' ? '.py' : '.js'
    const file = join(dir, `code${ext}`)

    try {
      await writeFile(file, code, 'utf-8')
      const [cmd, args] = language === 'python'
        ? ['python3', [file]]
        : ['bun', ['run', file]]

      return await new Promise((resolve, reject) => {
        const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })

        let stdout = ''
        let stderr = ''

        proc.stdout.on('data', (chunk: Buffer) => {
          stdout += chunk.toString()
          if (stdout.length > MAX_OUTPUT) {
            stdout = stdout.slice(0, MAX_OUTPUT) + `\n[OUTPUT TRUNCATED at ${MAX_OUTPUT} chars]`
            proc.kill('SIGKILL')
          }
        })
        proc.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString()
          if (stderr.length > MAX_OUTPUT) stderr = stderr.slice(0, MAX_OUTPUT)
        })

        const timer = setTimeout(() => {
          proc.kill('SIGKILL')
          reject(new Error(`Execution timed out after ${TIMEOUT_MS / 1000}s`))
        }, TIMEOUT_MS)

        if (signal) {
          signal.addEventListener('abort', () => {
            clearTimeout(timer)
            proc.kill('SIGKILL')
            reject(new Error('Aborted'))
          })
        }

        proc.on('close', (code) => {
          clearTimeout(timer)
          const out = stdout.trim()
          const err = stderr.trim()
          if (code !== 0 && !out) {
            reject(new Error(err || `Process exited with code ${code}`))
          } else {
            const combined = [out, err ? `[stderr]\n${err}` : ''].filter(Boolean).join('\n')
            resolve(combined || `(exit code ${code})`)
          }
        })

        proc.on('error', (err) => {
          clearTimeout(timer)
          if (err.message.includes('ENOENT')) {
            reject(new Error(`${cmd} not found. Please install ${language === 'python' ? 'Python 3' : 'Bun'}.`))
          } else {
            reject(err)
          }
        })
      })
    } finally {
      await unlink(file).catch(() => {})
      // cleanup dir
      const { rmdir } = await import('fs/promises')
      await rmdir(dir).catch(() => {})
    }
  }
}
