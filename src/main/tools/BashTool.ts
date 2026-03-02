import { spawn } from 'child_process'
import { ToolExecutor } from './ToolRegistry'

const TIMEOUT_MS = 30_000
const MAX_OUTPUT = 50_000

export class BashTool implements ToolExecutor {
  async execute(input: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    const command = input.command as string
    if (!command) throw new Error('command is required')

    return new Promise((resolve, reject) => {
      const proc = spawn('bash', ['-c', command], {
        env: { ...process.env },
        stdio: ['ignore', 'pipe', 'pipe']
      })

      let stdout = ''
      let stderr = ''

      proc.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString()
        if (stdout.length > MAX_OUTPUT) {
          stdout = stdout.slice(0, MAX_OUTPUT) + `\n[OUTPUT TRUNCATED at ${MAX_OUTPUT} chars — use grep/head/tail to view specific parts]`
          proc.kill()
        }
      })

      proc.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString()
      })

      const timer = setTimeout(() => {
        proc.kill('SIGKILL')
        reject(new Error(`Command timed out after ${TIMEOUT_MS / 1000}s`))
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
        const combined = [stdout, stderr ? `[stderr]\n${stderr}` : ''].filter(Boolean).join('\n').trim()
        if (code !== 0 && !stdout) {
          reject(new Error(combined || `Process exited with code ${code}`))
        } else {
          resolve(combined || `(exit code ${code})`)
        }
      })

      proc.on('error', (err) => {
        clearTimeout(timer)
        reject(err)
      })
    })
  }
}
