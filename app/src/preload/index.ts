import { contextBridge, ipcRenderer } from 'electron'
import {
  IpcChannels,
  type AuthStatus,
  type AzureAuthState,
  type CopilotStatus,
  type GithubLoginResult,
  type PermissionRequestPayload,
  type PermissionResponse,
  type SessionInfo,
  type StreamEnvelope
} from '../shared/ipc'

function subscribe<T>(channel: string, cb: (data: T) => void): () => void {
  const listener = (_e: Electron.IpcRendererEvent, data: T): void => cb(data)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  getAuthStatus: (): Promise<AuthStatus> => ipcRenderer.invoke(IpcChannels.authGetStatus),
  githubLogin: (): Promise<GithubLoginResult> => ipcRenderer.invoke(IpcChannels.githubLogin),
  azureLogin: (): Promise<AzureAuthState> => ipcRenderer.invoke(IpcChannels.azureLogin),
  initCopilot: (): Promise<CopilotStatus> => ipcRenderer.invoke(IpcChannels.copilotInit),
  send: (sessionId: string, prompt: string): Promise<boolean> =>
    ipcRenderer.invoke(IpcChannels.copilotSend, sessionId, prompt),
  abort: (sessionId: string): Promise<void> =>
    ipcRenderer.invoke(IpcChannels.copilotAbort, sessionId),
  newSession: (): Promise<string> => ipcRenderer.invoke(IpcChannels.copilotNewSession),
  deleteSession: (sessionId: string): Promise<void> =>
    ipcRenderer.invoke(IpcChannels.copilotDeleteSession, sessionId),
  listSessions: (): Promise<SessionInfo[]> => ipcRenderer.invoke(IpcChannels.copilotListSessions),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke(IpcChannels.openExternal, url),
  windowMinimize: (): void => ipcRenderer.send(IpcChannels.windowMinimize),
  windowToggleMaximize: (): void => ipcRenderer.send(IpcChannels.windowToggleMaximize),
  windowClose: (): void => ipcRenderer.send(IpcChannels.windowClose),
  windowIsMaximized: (): Promise<boolean> => ipcRenderer.invoke(IpcChannels.windowIsMaximized),
  onWindowMaximized: (cb: (max: boolean) => void): (() => void) =>
    subscribe(IpcChannels.evtWindowMaximized, cb),
  respondPermission: (response: PermissionResponse): void =>
    ipcRenderer.send(IpcChannels.permissionRespond, response),
  onStream: (cb: (e: StreamEnvelope) => void): (() => void) =>
    subscribe(IpcChannels.evtStream, cb),
  onSessions: (cb: (s: SessionInfo[]) => void): (() => void) =>
    subscribe(IpcChannels.evtSessions, cb),
  onPermission: (cb: (p: PermissionRequestPayload) => void): (() => void) =>
    subscribe(IpcChannels.evtPermission, cb),
  onAuthChanged: (cb: (s: AuthStatus) => void): (() => void) =>
    subscribe(IpcChannels.evtAuthChanged, cb),
  onStatus: (cb: (s: CopilotStatus) => void): (() => void) => subscribe(IpcChannels.evtStatus, cb)
}

export type RendererApi = typeof api

contextBridge.exposeInMainWorld('api', api)
