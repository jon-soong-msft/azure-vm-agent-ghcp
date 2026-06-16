import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { AzureAuthState } from '../shared/ipc'

const execFileAsync = promisify(execFile)

// On Windows the Azure CLI entry point is `az.cmd`, which requires shell
// resolution. Our argument lists are simple (no untrusted interpolation), so
// shell:true here does not introduce an injection vector.
const useShell = process.platform === 'win32'

async function runAz(args: string[], timeoutMs = 15_000): Promise<string> {
  const { stdout } = await execFileAsync('az', args, {
    shell: useShell,
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024
  })
  return stdout
}

/** Returns the current Azure login state by inspecting `az account show`. */
export async function getAzureStatus(): Promise<AzureAuthState> {
  try {
    const stdout = await runAz(['account', 'show', '--output', 'json', '--only-show-errors'])
    const account = JSON.parse(stdout) as {
      user?: { name?: string }
      name?: string
      id?: string
    }
    return {
      authenticated: true,
      account: account.user?.name,
      subscription: account.name,
      subscriptionId: account.id
    }
  } catch {
    return { authenticated: false }
  }
}

/**
 * Launches `az login`, which opens the system browser for interactive sign-in.
 * Resolves once login completes (or rejects/returns unauthenticated on failure
 * or timeout). The user authenticates with THEIR own Azure account.
 */
export async function azureLogin(): Promise<AzureAuthState> {
  try {
    await runAz(['login', '--only-show-errors'], 5 * 60_000)
  } catch {
    // Even on a non-zero exit (e.g. user closed the browser) re-check status —
    // they may already have had a valid session.
  }
  return getAzureStatus()
}

/** True if the Azure CLI is callable at all. */
export async function isAzureCliAvailable(): Promise<boolean> {
  try {
    await runAz(['version', '--output', 'json'], 10_000)
    return true
  } catch {
    return false
  }
}
