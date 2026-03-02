import { ToolName } from '../../shared/types'
import { BashTool } from './BashTool'
import { FileSystemTool } from './FileSystemTool'
import { WebTool } from './WebTool'
import { CodeExecTool } from './CodeExecTool'

export interface ToolDefinition {
  name: ToolName
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }
}

export interface ToolExecutor {
  execute(input: Record<string, unknown>, signal?: AbortSignal): Promise<string>
}

export const TOOL_DEFINITIONS: Record<ToolName, ToolDefinition> = {
  bash: {
    name: 'bash',
    description: 'Execute a bash command and return the output. Use for running system commands, scripts, and shell operations.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The bash command to execute' }
      },
      required: ['command']
    }
  },
  fs_read: {
    name: 'fs_read',
    description: 'Read a file from the file system. Returns the file contents as text.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or home-relative (~) path to the file' }
      },
      required: ['path']
    }
  },
  fs_write: {
    name: 'fs_write',
    description: 'Write or append content to a file. Creates parent directories if needed.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or home-relative (~) path to the file' },
        content: { type: 'string', description: 'Content to write' },
        mode: { type: 'string', enum: ['write', 'append'], description: 'Write mode (default: write)' }
      },
      required: ['path', 'content']
    }
  },
  web_fetch: {
    name: 'web_fetch',
    description: 'Fetch a web page and return its text content. Optionally target a CSS selector.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The URL to fetch' },
        selector: { type: 'string', description: 'Optional CSS selector to extract specific content' }
      },
      required: ['url']
    }
  },
  web_search: {
    name: 'web_search',
    description: 'Search the web using DuckDuckGo and return the top results.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The search query' }
      },
      required: ['query']
    }
  },
  code_exec: {
    name: 'code_exec',
    description: 'Execute JavaScript (via Bun) or Python code and return the output.',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'The code to execute' },
        language: { type: 'string', enum: ['javascript', 'python'], description: 'Programming language (default: javascript)' }
      },
      required: ['code']
    }
  }
}

export class ToolRegistry {
  private executors: Map<ToolName, ToolExecutor>

  constructor() {
    this.executors = new Map([
      ['bash', new BashTool()],
      ['fs_read', new FileSystemTool()],
      ['fs_write', new FileSystemTool()],
      ['web_fetch', new WebTool()],
      ['web_search', new WebTool()],
      ['code_exec', new CodeExecTool()]
    ])
  }

  async execute(toolName: ToolName, input: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    const executor = this.executors.get(toolName)
    if (!executor) {
      throw new Error(`Unknown tool: ${toolName}`)
    }
    return executor.execute(input, signal)
  }

  getDefinitions(toolNames: ToolName[]): ToolDefinition[] {
    return toolNames.map(name => TOOL_DEFINITIONS[name])
  }
}
