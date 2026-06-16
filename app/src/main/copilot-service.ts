import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface, type Interface } from 'node:readline'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type {
  CopilotStatus,
  PermissionRequestPayload,
  PermissionScope,
  SessionInfo,
  StreamEnvelope
} from '../shared/ipc'

export interface CopilotServiceOptions {
  /** Repo root that contains `skills/` and `.github/agents/`. */
  repoRoot: string
  /** GitHub token; when undefined the SDK uses the logged-in CLI user. */
  githubToken?: string
  /** Forward a normalized streaming event (tagged with its session) to the renderer. */
  emitStream: (envelope: StreamEnvelope) => void
  /** Report lifecycle/status changes to the renderer. */
  emitStatus: (status: CopilotStatus) => void
  /** Report the current set of chat sessions to the renderer. */
  emitSessions: (sessions: SessionInfo[]) => void
  /** Ask the renderer to approve/deny a tool action; resolves with the choice. */
  requestPermission: (payload: PermissionRequestPayload) => Promise<PermissionScope>
}

/**
 * Resolve a SYSTEM Node.js executable (NOT Electron's bundled Node, which is
 * too old for the Copilot runtime's `node:sqlite` dependency). The Copilot SDK
 * spawns its `.js` runtime with `process.execPath`; under Electron that is
 * `electron.exe` (Node 20). We therefore run the SDK in a sidecar launched with
 * the real system Node found here.
 */
function resolveSystemNode(): string {
  const isWin = process.platform === 'win32'

  if (process.env.COPILOT_NODE && existsSync(process.env.COPILOT_NODE)) {
    return process.env.COPILOT_NODE
  }

  const candidates = isWin
    ? [join(process.env.ProgramFiles ?? 'C:\\Program Files', 'nodejs', 'node.exe')]
    : ['/usr/local/bin/node', '/usr/bin/node', '/opt/homebrew/bin/node']
  for (const c of candidates) {
    if (existsSync(c)) return c
  }

  // Fall back to PATH lookup, skipping Electron's own execPath.
  try {
    const finder = isWin ? 'where' : 'which'
    const res = spawnSync(finder, ['node'], { encoding: 'utf8' })
    if (res.status === 0) {
      const hit = res.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find((s) => s && s !== process.execPath && existsSync(s))
      if (hit) return hit
    }
  } catch {
    /* ignore */
  }

  return isWin ? 'node.exe' : 'node'
}

function resolveHostScript(): string {
  if (process.env.COPILOT_HOST_SCRIPT) return process.env.COPILOT_HOST_SCRIPT
  // Shipped next to the built main entry (out/main) for both dev and packaged
  // builds; see the copy-copilot-host plugin in electron.vite.config.ts.
  const bundled = join(__dirname, 'copilot-host.mjs')
  if (existsSync(bundled)) return bundled
  // Dev fallback: the host source under app/src/main.
  return join(__dirname, '..', '..', 'src', 'main', 'copilot-host.mjs')
}

/**
 * Manages the Copilot SDK sidecar process and bridges its JSON-lines protocol
 * to the renderer-facing callbacks. The public API matches the previous
 * in-process implementation so the rest of the main process is unchanged.
 */
export class CopilotService {
  private proc?: ChildProcessWithoutNullStreams
  private rl?: Interface
  private latest: CopilotStatus = { state: 'idle' }
  private initResolver?: (status: CopilotStatus) => void
  private sessions: SessionInfo[] = []
  private newSessionResolvers: Array<(id: string) => void> = []

  constructor(private readonly opts: CopilotServiceOptions) {}

  get isReady(): boolean {
    return this.latest.state === 'ready'
  }

  get sessionList(): SessionInfo[] {
    return this.sessions
  }

  private writeToHost(msg: unknown): void {
    if (this.proc?.stdin.writable) {
      this.proc.stdin.write(JSON.stringify(msg) + '\n')
    }
  }

  private ensureProcess(): void {
    if (this.proc && !this.proc.killed) return

    const nodePath = resolveSystemNode()
    const hostScript = resolveHostScript()

    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE // ensure real Node semantics in the sidecar
    env.COPILOT_REPO_ROOT = this.opts.repoRoot
    if (this.opts.githubToken) env.COPILOT_SDK_GH_TOKEN = this.opts.githubToken

    const child = spawn(nodePath, [hostScript], {
      cwd: this.opts.repoRoot,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    }) as ChildProcessWithoutNullStreams
    this.proc = child

    this.rl = createInterface({ input: child.stdout })
    this.rl.on('line', (line) => this.onHostLine(line))

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString().trim()
      if (text) console.error('[copilot-host]', text)
    })

    child.on('error', (err) => {
      this.updateStatus({
        state: 'error',
        message: `Failed to start Copilot host with Node (${nodePath}): ${err.message}`
      })
    })

    child.on('exit', (code) => {
      this.proc = undefined
      this.rl?.close()
      this.rl = undefined
      if (this.latest.state !== 'error' && code !== 0) {
        this.updateStatus({ state: 'error', message: `Copilot host exited (code ${code}).` })
      }
    })
  }

  private onHostLine(line: string): void {
    const trimmed = line.trim()
    if (!trimmed) return
    let msg: {
      evt?: string
      status?: CopilotStatus
      sessionId?: string
      event?: StreamEnvelope['event']
      sessions?: SessionInfo[]
      id?: string
      payload?: PermissionRequestPayload
      message?: string
    }
    try {
      msg = JSON.parse(trimmed)
    } catch {
      return
    }

    switch (msg.evt) {
      case 'status':
        if (msg.status) this.updateStatus(msg.status)
        break
      case 'stream':
        if (msg.event && msg.sessionId) {
          this.opts.emitStream({ sessionId: msg.sessionId, event: msg.event })
        }
        break
      case 'sessions':
        if (msg.sessions) {
          this.sessions = msg.sessions
          this.opts.emitSessions(msg.sessions)
        }
        break
      case 'session-created':
        if (msg.id) {
          const resolve = this.newSessionResolvers.shift()
          if (resolve) resolve(msg.id)
        }
        break
      case 'permission':
        if (msg.payload) {
          const payload = msg.payload
          void this.opts.requestPermission(payload).then((scope) =>
            this.writeToHost({ cmd: 'permission', id: payload.id, scope })
          )
        }
        break
      case 'log':
        if (msg.message) console.error('[copilot-host]', msg.message)
        break
      default:
        break
    }
  }

  private updateStatus(status: CopilotStatus): void {
    this.latest = status
    this.opts.emitStatus(status)
    if ((status.state === 'ready' || status.state === 'error') && this.initResolver) {
      this.initResolver(status)
      this.initResolver = undefined
    }
  }

  init(): Promise<CopilotStatus> {
    this.ensureProcess()
    if (!this.proc) {
      return Promise.resolve(this.latest)
    }
    return new Promise<CopilotStatus>((resolve) => {
      this.initResolver = resolve
      this.latest = { state: 'starting' }
      this.opts.emitStatus(this.latest)
      this.writeToHost({ cmd: 'init' })
    })
  }

  async send(sessionId: string, prompt: string): Promise<void> {
    if (this.latest.state !== 'ready') throw new Error('Copilot session is not ready.')
    this.writeToHost({ cmd: 'send', sessionId, prompt })
  }

  async abort(sessionId: string): Promise<void> {
    this.writeToHost({ cmd: 'abort', sessionId })
  }

  /** Create a new chat session; resolves with the new session id. */
  newSession(): Promise<string> {
    this.ensureProcess()
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.newSessionResolvers.indexOf(wrapped)
        if (idx >= 0) this.newSessionResolvers.splice(idx, 1)
        reject(new Error('Timed out creating a new session.'))
      }, 30000)
      const wrapped = (id: string): void => {
        clearTimeout(timer)
        resolve(id)
      }
      this.newSessionResolvers.push(wrapped)
      this.writeToHost({ cmd: 'new-session' })
    })
  }

  async deleteSession(sessionId: string): Promise<void> {
    this.writeToHost({ cmd: 'delete-session', sessionId })
  }

  listSessions(): SessionInfo[] {
    return this.sessions
  }

  async dispose(): Promise<void> {
    if (!this.proc) return
    this.writeToHost({ cmd: 'dispose' })
    const proc = this.proc
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        proc.kill()
        resolve()
      }, 2000)
      proc.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
    this.proc = undefined
  }
}
