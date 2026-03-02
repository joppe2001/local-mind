import { ipcMain, BrowserWindow } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import { IPC, Task, Conversation, Agent } from '../../shared/types'
import { AppStore } from '../store/AppStore'
import { AgentRunner } from '../agents/AgentRunner'

const taskRunner = new AgentRunner()

function pushTask(window: BrowserWindow, task: Task): void {
  if (!window.isDestroyed()) window.webContents.send(IPC.TASK_UPDATED, task)
}

/**
 * Augment the agent's system prompt with a task-execution directive so the
 * LLM understands it must *do the work* — write files, run commands, produce
 * real output — rather than explain steps or give a how-to guide.
 */
function buildTaskAgent(agent: Agent): Agent {
  const hasWebTools = agent.enabledTools.some(t => t === 'web_search' || t === 'web_fetch')
  const hasCodeTools = agent.enabledTools.some(t => t === 'bash' || t === 'fs_write' || t === 'code_exec')

  const researchGuidance = hasWebTools && hasCodeTools
    ? `\nIf the task involves writing code or using libraries/APIs: ALWAYS use web_search and web_fetch to look up current documentation and working examples BEFORE writing any code. Your training data may be outdated — read the actual docs first, then implement based on what you find.`
    : hasWebTools
    ? `\nUse web_search and web_fetch proactively to gather information needed to complete the task.`
    : ''

  const directive = `\n\n[AUTONOMOUS TASK EXECUTION]\nYou are running as an autonomous task executor. Your job is to ACTUALLY COMPLETE the task using your tools — write real code, create real files, run real commands, produce working output. Do NOT explain how you would do it or give step-by-step instructions. Take action immediately and work through the task until it is done. If you need to write code, write it and save it to disk. If you need to run a command, run it. If you encounter an error, fix it and keep going. Keep going until the task is complete or you hit a genuine blocker you cannot resolve alone.${researchGuidance}`
  return { ...agent, systemPrompt: agent.systemPrompt + directive }
}

async function runAndWait(
  window: BrowserWindow,
  taskId: string,
  conversationId: string,
  agentId: string,
  userMessage: string
): Promise<void> {
  const agents = await AppStore.getAgents()
  const agent = agents.find(a => a.id === agentId)
  if (!agent) throw new Error('Agent not found')

  await taskRunner.run(window, conversationId, buildTaskAgent(agent), userMessage)

  // Agent stopped — pause for user review / reply
  const tasks = await AppStore.getTasks()
  const idx = tasks.findIndex(t => t.id === taskId)
  if (idx >= 0 && tasks[idx].status === 'running') {
    tasks[idx] = { ...tasks[idx], status: 'waiting_for_input' }
    await AppStore.setTasks(tasks)
    pushTask(window, tasks[idx])
  }
}

async function failTask(window: BrowserWindow, taskId: string, errMsg: string): Promise<void> {
  const tasks = await AppStore.getTasks()
  const idx = tasks.findIndex(t => t.id === taskId)
  if (idx >= 0 && (tasks[idx].status === 'running' || tasks[idx].status === 'waiting_for_input')) {
    tasks[idx] = { ...tasks[idx], status: 'failed', completedAt: Date.now(), error: errMsg }
    await AppStore.setTasks(tasks)
    pushTask(window, tasks[idx])
  }
}

export function registerTaskIpc(getWindow: () => BrowserWindow | null): void {
  // ── List ──────────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_GET_ALL, async () => AppStore.getTasks())

  // ── Create ────────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_CREATE, async (_, params: { agentId: string; title: string; goal: string }) => {
    const window = getWindow()
    if (!window) throw new Error('No window available')

    const agents = await AppStore.getAgents()
    if (!agents.find(a => a.id === params.agentId)) throw new Error('Agent not found')

    const conversation: Conversation = {
      id: uuidv4(),
      agentId: params.agentId,
      title: params.title,
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    }
    const conversations = await AppStore.getConversations()
    conversations.push(conversation)
    await AppStore.setConversations(conversations)

    const task: Task = {
      id: uuidv4(),
      agentId: params.agentId,
      title: params.title,
      goal: params.goal,
      status: 'running',
      conversationId: conversation.id,
      createdAt: Date.now(),
      startedAt: Date.now(),
      runCount: 1
    }
    const tasks = await AppStore.getTasks()
    tasks.push(task)
    await AppStore.setTasks(tasks)
    pushTask(window, task)

    runAndWait(window, task.id, conversation.id, params.agentId, params.goal)
      .catch(err => failTask(window, task.id, err.message))

    return task
  })

  // ── Reply (send message while waiting) ────────────────────────────────────
  ipcMain.handle(IPC.TASK_REPLY, async (_, params: { taskId: string; message: string }) => {
    const window = getWindow()
    if (!window) throw new Error('No window available')

    const tasks = await AppStore.getTasks()
    const idx = tasks.findIndex(t => t.id === params.taskId)
    if (idx < 0) throw new Error('Task not found')

    tasks[idx] = { ...tasks[idx], status: 'running' }
    await AppStore.setTasks(tasks)
    pushTask(window, tasks[idx])

    const { conversationId, agentId, id: taskId } = tasks[idx]
    runAndWait(window, taskId, conversationId, agentId, params.message)
      .catch(err => failTask(window, taskId, err.message))
  })

  // ── Pause ─────────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_PAUSE, async (_, taskId: string) => {
    const tasks = await AppStore.getTasks()
    const idx = tasks.findIndex(t => t.id === taskId)
    if (idx < 0) return
    taskRunner.abort(tasks[idx].conversationId)
    tasks[idx] = { ...tasks[idx], status: 'paused' }
    await AppStore.setTasks(tasks)
    const window = getWindow()
    if (window) pushTask(window, tasks[idx])
  })

  // ── Resume ────────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_RESUME, async (_, taskId: string) => {
    const window = getWindow()
    if (!window) throw new Error('No window available')

    const tasks = await AppStore.getTasks()
    const idx = tasks.findIndex(t => t.id === taskId)
    if (idx < 0) throw new Error('Task not found')

    tasks[idx] = { ...tasks[idx], status: 'running' }
    await AppStore.setTasks(tasks)
    pushTask(window, tasks[idx])

    const { conversationId, agentId, goal, id } = tasks[idx]
    runAndWait(window, id, conversationId, agentId, `Continue with the task: ${goal}`)
      .catch(err => failTask(window, id, err.message))
  })

  // ── Edit ──────────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_EDIT, async (_, params: { taskId: string; title: string; goal: string }) => {
    const tasks = await AppStore.getTasks()
    const idx = tasks.findIndex(t => t.id === params.taskId)
    if (idx < 0) throw new Error('Task not found')
    tasks[idx] = { ...tasks[idx], title: params.title, goal: params.goal }
    await AppStore.setTasks(tasks)
    // Also update conversation title
    const conversations = await AppStore.getConversations()
    const cIdx = conversations.findIndex(c => c.id === tasks[idx].conversationId)
    if (cIdx >= 0) {
      conversations[cIdx] = { ...conversations[cIdx], title: params.title }
      await AppStore.setConversations(conversations)
    }
    const window = getWindow()
    if (window) pushTask(window, tasks[idx])
    return tasks[idx]
  })

  // ── Rerun ─────────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_RERUN, async (_, taskId: string) => {
    const window = getWindow()
    if (!window) throw new Error('No window available')

    const tasks = await AppStore.getTasks()
    const idx = tasks.findIndex(t => t.id === taskId)
    if (idx < 0) throw new Error('Task not found')

    // Clear the conversation
    const conversations = await AppStore.getConversations()
    const cIdx = conversations.findIndex(c => c.id === tasks[idx].conversationId)
    if (cIdx >= 0) {
      conversations[cIdx] = { ...conversations[cIdx], messages: [], title: tasks[idx].title, updatedAt: Date.now() }
      await AppStore.setConversations(conversations)
    }

    tasks[idx] = {
      ...tasks[idx],
      status: 'running',
      error: undefined,
      startedAt: Date.now(),
      completedAt: undefined,
      runCount: (tasks[idx].runCount ?? 1) + 1
    }
    await AppStore.setTasks(tasks)
    pushTask(window, tasks[idx])

    const { conversationId, agentId, goal, id } = tasks[idx]
    runAndWait(window, id, conversationId, agentId, goal)
      .catch(err => failTask(window, id, err.message))

    return tasks[idx]
  })

  // ── Complete ──────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_COMPLETE, async (_, taskId: string) => {
    const tasks = await AppStore.getTasks()
    const idx = tasks.findIndex(t => t.id === taskId)
    if (idx < 0) return
    tasks[idx] = { ...tasks[idx], status: 'completed', completedAt: Date.now() }
    await AppStore.setTasks(tasks)
    const window = getWindow()
    if (window) pushTask(window, tasks[idx])
  })

  // ── Cancel ────────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_CANCEL, async (_, taskId: string) => {
    const tasks = await AppStore.getTasks()
    const idx = tasks.findIndex(t => t.id === taskId)
    if (idx < 0) return
    taskRunner.abort(tasks[idx].conversationId)
    tasks[idx] = { ...tasks[idx], status: 'cancelled', completedAt: Date.now() }
    await AppStore.setTasks(tasks)
    const window = getWindow()
    if (window) pushTask(window, tasks[idx])
  })

  // ── Delete ────────────────────────────────────────────────────────────────
  ipcMain.handle(IPC.TASK_DELETE, async (_, taskId: string) => {
    const tasks = await AppStore.getTasks()
    await AppStore.setTasks(tasks.filter(t => t.id !== taskId))
  })
}
