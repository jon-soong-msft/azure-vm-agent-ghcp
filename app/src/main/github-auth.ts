import type { GithubAuthState, GithubLoginResult } from '../shared/ipc'

/**
 * GitHub authentication for the Copilot SDK.
 *
 * Two supported paths:
 *  1. Device flow (recommended for a distributable app) — requires a registered
 *     GitHub OAuth App client id supplied via GITHUB_OAUTH_CLIENT_ID. Yields a
 *     user access token that is passed to the SDK as `gitHubToken`.
 *  2. Fallback — reuse the local `copilot` CLI login (the SDK's
 *     `useLoggedInUser`) or a token from the environment
 *     (GH_TOKEN / GITHUB_TOKEN / COPILOT_GITHUB_TOKEN).
 *
 * No client secret is used or stored; device flow is a public-client flow.
 */

const CLIENT_ID = process.env.GITHUB_OAUTH_CLIENT_ID
// "read:user" is enough to resolve the login; Copilot entitlement is checked by
// the Copilot backend when the SDK uses the token.
const DEVICE_SCOPE = 'read:user'

interface DeviceCodeResponse {
  device_code: string
  user_code: string
  verification_uri: string
  expires_in: number
  interval: number
}

let cachedToken: string | undefined =
  process.env.COPILOT_GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN

// Set once a Copilot session has successfully started via the local `copilot`
// CLI login (i.e. `useLoggedInUser`). At that point GitHub auth is proven to
// work even though we never held a token of our own.
let cliLoginConfirmed = false

/** The token to hand to the SDK, if any. Undefined => use the CLI login. */
export function getGithubToken(): string | undefined {
  return cachedToken
}

/** Record that the local Copilot CLI login authenticated successfully. */
export function markGithubCliLogin(): void {
  cliLoginConfirmed = true
}

async function fetchLogin(token: string): Promise<string | undefined> {
  try {
    const res = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'azure-vm-ops-app'
      }
    })
    if (!res.ok) return undefined
    const body = (await res.json()) as { login?: string }
    return body.login
  } catch {
    return undefined
  }
}

export async function getGithubStatus(): Promise<GithubAuthState> {
  if (cachedToken) {
    const login = await fetchLogin(cachedToken)
    if (login) {
      return { authenticated: true, method: process.env.GITHUB_OAUTH_CLIENT_ID ? 'device' : 'token', login }
    }
  }
  // No token of our own, but if the Copilot session already started via the
  // local CLI login then GitHub auth is working.
  if (cliLoginConfirmed) {
    return { authenticated: true, method: 'cli' }
  }
  return { authenticated: false, method: 'none' }
}

/**
 * Starts the device-code flow when a client id is configured. Returns the user
 * code + verification URI immediately and resolves the polling in the
 * background via `onComplete`. When no client id is configured, returns guidance
 * to use the CLI login instead.
 */
export async function startGithubLogin(
  onComplete: (state: GithubAuthState) => void
): Promise<GithubLoginResult> {
  if (!CLIENT_ID) {
    return {
      ok: false,
      method: 'cli',
      message:
        'No GITHUB_OAUTH_CLIENT_ID configured. The app will use your local Copilot CLI login. ' +
        'Sign in once in a terminal with `copilot` (then /login), or set GH_TOKEN, then click Reconnect.'
    }
  }

  let device: DeviceCodeResponse
  try {
    const res = await fetch('https://github.com/login/device/code', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: CLIENT_ID, scope: DEVICE_SCOPE })
    })
    if (!res.ok) throw new Error(`device/code HTTP ${res.status}`)
    device = (await res.json()) as DeviceCodeResponse
  } catch (err) {
    return { ok: false, method: 'device', message: `Failed to start device flow: ${(err as Error).message}` }
  }

  // Poll for the token in the background.
  void pollForToken(CLIENT_ID, device).then(async (token) => {
    if (!token) {
      onComplete({ authenticated: false, method: 'none' })
      return
    }
    cachedToken = token
    const login = await fetchLogin(token)
    onComplete({ authenticated: true, method: 'device', login })
  })

  return {
    ok: true,
    method: 'device',
    verificationUri: device.verification_uri,
    userCode: device.user_code,
    message: 'Enter the code at the verification URL to finish signing in.'
  }
}

async function pollForToken(clientId: string, device: DeviceCodeResponse): Promise<string | undefined> {
  const deadline = Date.now() + device.expires_in * 1000
  let intervalMs = Math.max(device.interval, 5) * 1000

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs))
    try {
      const res = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          device_code: device.device_code,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
        })
      })
      const body = (await res.json()) as {
        access_token?: string
        error?: string
        interval?: number
      }
      if (body.access_token) return body.access_token
      if (body.error === 'authorization_pending') continue
      if (body.error === 'slow_down') {
        intervalMs += 5000
        continue
      }
      // access_denied / expired_token / etc.
      return undefined
    } catch {
      // transient network error — keep polling until the deadline
    }
  }
  return undefined
}
