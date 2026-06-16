// @ts-nocheck
/**
 * Copilot SDK host — runs as a SEPARATE process under the SYSTEM Node.js
 * (which must be >= 22.5 / ideally >= 24 for the runtime's `node:sqlite`
 * dependency). Electron's bundled Node is too old, so the Electron main process
 * spawns this script with the system `node` and talks to it over newline-
 * delimited JSON on stdin/stdout.
 *
 * stdin commands (one JSON object per line):
 *   { "cmd": "init" }
 *   { "cmd": "send", "sessionId": "...", "prompt": "..." }
 *   { "cmd": "abort", "sessionId": "..." }
 *   { "cmd": "new-session" }
 *   { "cmd": "delete-session", "sessionId": "..." }
 *   { "cmd": "permission", "id": "...", "scope": "once" | "session" | "reject" }
 *   { "cmd": "dispose" }
 *
 * stdout events (one JSON object per line):
 *   { "evt": "status", "status": {...} }
 *   { "evt": "stream", "sessionId": "...", "event": {...} }
 *   { "evt": "sessions", "sessions": [...] }
 *   { "evt": "session-created", "id": "..." }
 *   { "evt": "permission", "payload": {...} }
 *   { "evt": "log", "message": "..." }
 *
 * Human-readable logs go to stderr; stdout carries ONLY protocol JSON.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { CopilotClient } from '@github/copilot-sdk'

// Keep stdout clean for the JSON protocol — route stray logging to stderr.
console.log = (...args) => console.error(...args)

const repoRoot = process.env.COPILOT_REPO_ROOT || process.cwd()
const githubToken = process.env.COPILOT_SDK_GH_TOKEN || undefined
const AGENT_NAME = 'azure-vm-ops'

// Model the app always uses. Override with COPILOT_APP_MODEL if needed.
const PREFERRED_MODEL = process.env.COPILOT_APP_MODEL || 'claude-opus-4.5'

const DESTRUCTIVE_RE =
  /\b(kill|pkill|killall|stop-process|shutdown|reboot|halt|mkfs|rm\s+-rf|remove-item|del\s|az\s+vm\s+(restart|stop|deallocate|delete|resize)|az\s+group\s+delete|net\s+stop|systemctl\s+(stop|restart))\b/i

let toolCounter = 0
let client
let starting = false
let healthy = false
let currentModel = PREFERRED_MODEL

/** sessionId -> { session, title, createdAt } */
const sessions = new Map()

const pendingPermissions = new Map()

function out(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n')
}
function emitStatus(status) {
  out({ evt: 'status', status })
}
function emitStream(sessionId, event) {
  out({ evt: 'stream', sessionId, event })
}
function emitSessions() {
  const list = [...sessions.entries()].map(([id, rec]) => ({
    id,
    title: rec.title,
    createdAt: rec.createdAt
  }))
  out({ evt: 'sessions', sessions: list })
}

function loadAgentPrompt() {
  const fallback = {
    prompt:
      'You are an Azure VM operations assistant. Use the azure-vm-ops skill, ' +
      'diagnose with read-only az commands first, and require explicit ' +
      'confirmation before any state-changing action.',
    description: 'Azure VM operations assistant (diagnose + remediate via Azure CLI).'
  }
  try {
    const raw = readFileSync(join(repoRoot, '.github', 'agents', `${AGENT_NAME}.agent.md`), 'utf8')
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
    if (!fm) return { ...fallback, prompt: raw.trim() || fallback.prompt }
    const body = fm[2].trim()
    const descMatch = fm[1].match(/description:\s*>-?\s*([\s\S]*?)(?:\n\w|$)/)
    const description = descMatch ? descMatch[1].replace(/\s+/g, ' ').trim() : fallback.description
    return { prompt: body || fallback.prompt, description }
  } catch {
    return fallback
  }
}

function handlePermission(request) {
  const command = request.fullCommandText ?? request.command
  const kind = request.kind ?? 'tool'
  const destructive =
    kind === 'write' || kind === 'delete' || (!!command && DESTRUCTIVE_RE.test(command))

  const detail =
    kind === 'shell'
      ? 'The agent wants to run a shell command (e.g. Azure CLI).'
      : kind === 'write'
        ? `The agent wants to write to a file${request.fileName ? `: ${request.fileName}` : ''}.`
        : `The agent wants to use: ${request.toolName ?? kind}.`

  const payload = {
    id: `perm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    title: destructive ? 'Confirm potentially destructive action' : 'Approve command',
    detail,
    command: command ?? request.fileName,
    destructive
  }

  return new Promise((resolve) => {
    pendingPermissions.set(payload.id, (scope) => {
      if (scope === 'reject') resolve({ kind: 'reject', feedback: 'The user declined this action.' })
      else if (scope === 'session') resolve({ kind: 'approve-for-session' })
      else resolve({ kind: 'approve-once' })
    })
    out({ evt: 'permission', payload })
  })
}

function forward(sessionId, event) {
  const data = event?.data ?? {}
  const emit = (e) => emitStream(sessionId, e)
  switch (event?.type) {
    case 'assistant.message_delta':
      if (data.deltaContent) emit({ type: 'delta', text: data.deltaContent })
      break
    case 'assistant.reasoning_delta':
      if (data.deltaContent) emit({ type: 'reasoning-delta', text: data.deltaContent })
      break
    case 'assistant.reasoning':
      if (data.content) emit({ type: 'reasoning', text: data.content })
      break
    case 'assistant.message':
      if (data.content) emit({ type: 'message', text: data.content })
      break
    case 'tool.execution_start': {
      let args
      try {
        args =
          data.arguments && Object.keys(data.arguments).length
            ? JSON.stringify(data.arguments, null, 2)
            : undefined
      } catch {
        args = undefined
      }
      emit({
        type: 'tool-start',
        id: String(data.toolCallId ?? `tool-${++toolCounter}`),
        tool: String(data.toolName ?? data.name ?? 'tool'),
        detail: data.fullCommandText ?? data.command ?? data.fileName,
        args
      })
      break
    }
    case 'tool.execution_progress':
      if (data.progressMessage) {
        emit({
          type: 'tool-progress',
          id: String(data.toolCallId ?? `tool-${toolCounter}`),
          text: data.progressMessage
        })
      }
      break
    case 'tool.execution_complete': {
      const result = data.result ?? {}
      const output = result.detailedContent ?? result.content
      emit({
        type: 'tool-complete',
        id: String(data.toolCallId ?? `tool-${toolCounter}`),
        tool: String(data.toolName ?? data.name ?? 'tool'),
        ok: data.success !== false && !data.error,
        output: typeof output === 'string' ? output : undefined,
        error: data.error?.message
      })
      break
    }
    case 'session.title_changed': {
      const rec = sessions.get(sessionId)
      if (rec && data.title) {
        rec.title = data.title
        emitSessions()
      }
      break
    }
    case 'session.idle':
      emit({ type: 'idle' })
      break
    default:
      break
  }
}

async function resolveModel() {
  let model = PREFERRED_MODEL
  try {
    const models = await client.listModels()
    const ids = models.map((m) => m.id ?? m.name).filter(Boolean)
    // Use the preferred model if the account actually has it; otherwise fall
    // back to any Opus, then any Claude, then the first available model.
    if (!ids.includes(PREFERRED_MODEL)) {
      const fallback =
        ids.find((id) => /claude.*opus/i.test(id)) ??
        ids.find((id) => /claude/i.test(id)) ??
        ids[0]
      if (fallback) {
        console.error(`[copilot-host] ${PREFERRED_MODEL} not available; using ${fallback}.`)
        model = fallback
      }
    }
  } catch {
    // listModels is best-effort; keep PREFERRED_MODEL and let createSession try.
  }
  return model
}

/** Create a fresh Copilot session, register it, and announce the new list. */
async function createAppSession() {
  const model = await resolveModel()
  currentModel = model
  const { prompt, description } = loadAgentPrompt()

  const session = await client.createSession({
    ...(model ? { model } : {}),
    streaming: true,
    skillDirectories: [join(repoRoot, 'skills')],
    customAgents: [
      { name: AGENT_NAME, displayName: 'Azure VM Ops', description, prompt, skills: [AGENT_NAME] }
    ],
    agent: AGENT_NAME,
    onPermissionRequest: (request) => handlePermission(request)
  })

  const id = session.sessionId
  sessions.set(id, { session, title: 'New chat', createdAt: Date.now() })
  session.on((event) => forward(id, event))
  emitSessions()
  return id
}

async function disposeAll() {
  for (const rec of sessions.values()) {
    try {
      await rec.session?.disconnect()
    } catch {
      /* ignore */
    }
  }
  sessions.clear()
  try {
    await client?.stop()
  } catch {
    /* ignore */
  }
  client = undefined
  healthy = false
}

async function init() {
  if (starting) {
    emitStatus({ state: 'starting' })
    return
  }
  starting = true
  emitStatus({ state: 'starting' })

  try {
    // Healthy and already initialized: just re-announce current state.
    if (healthy && client && sessions.size > 0) {
      emitSessions()
      emitStatus({ state: 'ready', model: currentModel })
      return
    }

    await disposeAll()

    client = new CopilotClient({
      workingDirectory: repoRoot,
      logLevel: 'error',
      ...(githubToken ? { gitHubToken: githubToken } : { useLoggedInUser: true })
    })
    await client.start()

    await createAppSession()
    healthy = true
    emitStatus({ state: 'ready', model: currentModel })
  } catch (err) {
    healthy = false
    emitStatus({ state: 'error', message: err?.message ?? String(err) })
  } finally {
    starting = false
  }
}

async function handle(msg) {
  switch (msg.cmd) {
    case 'init':
      await init()
      break
    case 'new-session':
      try {
        if (!client || !healthy) await init()
        if (!client || !healthy) break
        const id = await createAppSession()
        out({ evt: 'session-created', id })
      } catch (err) {
        out({ evt: 'log', message: `new-session failed: ${err?.message ?? String(err)}` })
      }
      break
    case 'delete-session':
      try {
        const rec = sessions.get(msg.sessionId)
        if (rec) {
          sessions.delete(msg.sessionId)
          try {
            await rec.session?.disconnect()
          } catch {
            /* ignore */
          }
          try {
            await client?.deleteSession(msg.sessionId)
          } catch {
            /* ignore */
          }
          emitSessions()
        }
      } catch (err) {
        out({ evt: 'log', message: `delete-session failed: ${err?.message ?? String(err)}` })
      }
      break
    case 'send':
      try {
        const rec = sessions.get(msg.sessionId)
        if (!rec) throw new Error('Copilot session is not ready.')
        await rec.session.send({ prompt: msg.prompt })
      } catch (err) {
        emitStream(msg.sessionId, { type: 'error', message: err?.message ?? String(err) })
      }
      break
    case 'abort':
      try {
        const rec = sessions.get(msg.sessionId)
        await rec?.session?.abort()
      } catch {
        /* ignore */
      }
      break
    case 'permission': {
      const resolver = pendingPermissions.get(msg.id)
      if (resolver) {
        pendingPermissions.delete(msg.id)
        resolver(msg.scope)
      }
      break
    }
    case 'dispose':
      await disposeAll()
      process.exit(0)
      break
    default:
      break
  }
}

const rl = createInterface({ input: process.stdin })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let msg
  try {
    msg = JSON.parse(trimmed)
  } catch {
    return
  }
  void handle(msg)
})

process.on('uncaughtException', (err) => {
  emitStatus({ state: 'error', message: `host crashed: ${err?.message ?? String(err)}` })
})
process.on('unhandledRejection', (err) => {
  emitStatus({ state: 'error', message: `host rejection: ${err?.message ?? String(err)}` })
})
