import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join, dirname } from 'node:path'
import { existsSync } from 'node:fs'
import { electronApp, is } from '@electron-toolkit/utils'
import {
  IpcChannels,
  type AuthStatus,
  type CopilotStatus,
  type PermissionRequestPayload,
  type PermissionResponse,
  type PermissionScope,
  type SessionInfo,
  type StreamEnvelope
} from '../shared/ipc'
import { CopilotService } from './copilot-service'
import { azureLogin, getAzureStatus } from './azure'
import { getGithubStatus, getGithubToken, markGithubCliLogin, startGithubLogin } from './github-auth'

let mainWindow: BrowserWindow | null = null
let copilot: CopilotService | null = null

// Pending permission prompts awaiting a renderer decision.
const pendingPermissions = new Map<string, (scope: PermissionScope) => void>()

/**
 * Resolve the repo root that holds `skills/` and `.github/agents/`.
 * - dev: the parent of the `app/` folder.
 * - packaged: `process.resourcesPath` (skills/agents shipped via extraResources),
 *   overridable with AZURE_VM_OPS_REPO.
 */
function resolveRepoRoot(): string {
  if (process.env.AZURE_VM_OPS_REPO) return process.env.AZURE_VM_OPS_REPO
  if (app.isPackaged) return process.resourcesPath
  const appDir = app.getAppPath() // .../app
  return dirname(appDir)
}

const repoRoot = resolveRepoRoot()

function send(channel: string, payload: unknown): void {
  mainWindow?.webContents.send(channel, payload)
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: 720,
    minHeight: 520,
    show: false,
    frame: false,
    backgroundColor: '#1f1f1f',
    autoHideMenuBar: true,
    title: 'Azure VM Ops',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // Keep the renderer's custom title bar in sync with the real window state.
  const emitMaximized = (): void =>
    send(IpcChannels.evtWindowMaximized, mainWindow?.isMaximized() ?? false)
  mainWindow.on('maximize', emitMaximized)
  mainWindow.on('unmaximize', emitMaximized)

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function getCopilot(): CopilotService {
  if (!copilot) {
    copilot = new CopilotService({
      repoRoot,
      githubToken: getGithubToken(),
      emitStream: (envelope: StreamEnvelope) => send(IpcChannels.evtStream, envelope),
      emitSessions: (sessions: SessionInfo[]) => send(IpcChannels.evtSessions, sessions),
      emitStatus: (status: CopilotStatus) => {
        // A successful start proves GitHub auth works (token or CLI login).
        if (status.state === 'ready') {
          if (!getGithubToken()) markGithubCliLogin()
          void buildAuthStatus().then((auth) => send(IpcChannels.evtAuthChanged, auth))
        }
        send(IpcChannels.evtStatus, status)
      },
      requestPermission: (payload: PermissionRequestPayload) =>
        new Promise<PermissionScope>((resolve) => {
          if (!mainWindow) {
            resolve('reject')
            return
          }
          pendingPermissions.set(payload.id, resolve)
          send(IpcChannels.evtPermission, payload)
        })
    })
  }
  return copilot
}

async function buildAuthStatus(): Promise<AuthStatus> {
  const [github, azure] = await Promise.all([getGithubStatus(), getAzureStatus()])
  return { github, azure }
}

function registerIpc(): void {
  ipcMain.handle(IpcChannels.authGetStatus, () => buildAuthStatus())

  ipcMain.handle(IpcChannels.githubLogin, async () => {
    const result = await startGithubLogin(async (state) => {
      send(IpcChannels.evtAuthChanged, { github: state, azure: await getAzureStatus() })
      // Re-init Copilot now that we may have a token.
      copilot = null
      void getCopilot().init()
    })
    if (result.verificationUri) void shell.openExternal(result.verificationUri)
    return result
  })

  ipcMain.handle(IpcChannels.azureLogin, async () => {
    const azure = await azureLogin()
    send(IpcChannels.evtAuthChanged, { github: await getGithubStatus(), azure })
    return azure
  })

  ipcMain.handle(IpcChannels.copilotInit, () => getCopilot().init())

  ipcMain.handle(IpcChannels.copilotSend, async (_e, sessionId: string, prompt: string) => {
    await getCopilot().send(sessionId, prompt)
    return true
  })

  ipcMain.handle(IpcChannels.copilotAbort, (_e, sessionId: string) =>
    getCopilot().abort(sessionId)
  )

  ipcMain.handle(IpcChannels.copilotNewSession, () => getCopilot().newSession())

  ipcMain.handle(IpcChannels.copilotDeleteSession, (_e, sessionId: string) =>
    getCopilot().deleteSession(sessionId)
  )

  ipcMain.handle(IpcChannels.copilotListSessions, () => getCopilot().listSessions())

  ipcMain.handle(IpcChannels.openExternal, (_e, url: string) => shell.openExternal(url))

  ipcMain.handle(IpcChannels.windowIsMaximized, () => mainWindow?.isMaximized() ?? false)

  ipcMain.on(IpcChannels.windowMinimize, () => mainWindow?.minimize())

  ipcMain.on(IpcChannels.windowToggleMaximize, () => {
    if (!mainWindow) return
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
  })

  ipcMain.on(IpcChannels.windowClose, () => mainWindow?.close())

  ipcMain.on(IpcChannels.permissionRespond, (_e, response: PermissionResponse) => {
    const resolver = pendingPermissions.get(response.id)
    if (resolver) {
      pendingPermissions.delete(response.id)
      resolver(response.scope)
    }
  })
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.azurevmops.app')

  // Warn early if the skill/agent sources are missing.
  if (!existsSync(join(repoRoot, 'skills', 'azure-vm-ops', 'SKILL.md'))) {
    // eslint-disable-next-line no-console
    console.warn(
      `[azure-vm-ops] skill not found under ${repoRoot}. Run the Phase 1 install/extract steps, ` +
        'or set AZURE_VM_OPS_REPO to the repo root.'
    )
  }

  registerIpc()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  void copilot?.dispose()
})
