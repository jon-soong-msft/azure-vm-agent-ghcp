/**
 * Shared IPC contract between the Electron main process and the renderer.
 * Contains ONLY types and constant strings — no Node or DOM APIs — so it is
 * safe to import from main, preload, and renderer alike.
 */

export const IpcChannels = {
  // renderer -> main (invoke)
  authGetStatus: 'auth:getStatus',
  githubLogin: 'auth:githubLogin',
  azureLogin: 'auth:azureLogin',
  copilotInit: 'copilot:init',
  copilotSend: 'copilot:send',
  copilotAbort: 'copilot:abort',
  copilotNewSession: 'copilot:newSession',
  copilotDeleteSession: 'copilot:deleteSession',
  copilotListSessions: 'copilot:listSessions',
  openExternal: 'shell:openExternal',
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggleMaximize',
  windowClose: 'window:close',
  windowIsMaximized: 'window:isMaximized',
  // renderer -> main (send, fire-and-forget)
  permissionRespond: 'permission:respond',
  // main -> renderer (events)
  evtStream: 'evt:stream',
  evtPermission: 'evt:permission',
  evtAuthChanged: 'evt:authChanged',
  evtStatus: 'evt:status',
  evtSessions: 'evt:sessions',
  evtWindowMaximized: 'evt:windowMaximized'
} as const

export interface GithubAuthState {
  authenticated: boolean
  method: 'cli' | 'device' | 'token' | 'none'
  login?: string
}

export interface AzureAuthState {
  authenticated: boolean
  account?: string
  subscription?: string
  subscriptionId?: string
}

export interface AuthStatus {
  github: GithubAuthState
  azure: AzureAuthState
}

/** Normalized streaming events forwarded from the Copilot session. */
export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'reasoning-delta'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'message'; text: string }
  | { type: 'tool-start'; id: string; tool: string; detail?: string; args?: string }
  | { type: 'tool-progress'; id: string; text: string }
  | {
      type: 'tool-complete'
      id: string
      tool: string
      ok: boolean
      output?: string
      error?: string
    }
  | { type: 'idle' }
  | { type: 'error'; message: string }

/** A stream event paired with the chat session it belongs to. */
export interface StreamEnvelope {
  sessionId: string
  event: StreamEvent
}

/** Lightweight session descriptor shared with the renderer for the session list. */
export interface SessionInfo {
  id: string
  title: string
  createdAt: number
}

export type PermissionScope = 'once' | 'session' | 'reject'

export interface PermissionRequestPayload {
  id: string
  kind: string
  title: string
  detail: string
  command?: string
  destructive: boolean
}

export interface PermissionResponse {
  id: string
  scope: PermissionScope
}

export interface CopilotStatus {
  state: 'idle' | 'starting' | 'ready' | 'error'
  model?: string
  message?: string
}

/** Result of a GitHub login attempt (device flow or guidance fallback). */
export interface GithubLoginResult {
  ok: boolean
  method: 'device' | 'cli' | 'token' | 'none'
  verificationUri?: string
  userCode?: string
  message?: string
}
