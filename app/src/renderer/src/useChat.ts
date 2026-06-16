import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AuthStatus,
  CopilotStatus,
  GithubLoginResult,
  PermissionRequestPayload,
  PermissionScope,
  SessionInfo,
  StreamEvent
} from '@shared/ipc'

export interface ChatTextItem {
  kind: 'user' | 'assistant'
  id: string
  text: string
  streaming?: boolean
}

export interface ChatReasoningItem {
  kind: 'reasoning'
  id: string
  text: string
  streaming?: boolean
}

export interface ChatToolItem {
  kind: 'tool'
  id: string
  tool: string
  detail?: string
  args?: string
  output?: string
  error?: string
  progress?: string
  status: 'running' | 'done' | 'failed'
}

export type ChatItem = ChatTextItem | ChatReasoningItem | ChatToolItem

export interface SessionState {
  id: string
  title: string
  items: ChatItem[]
  busy: boolean
}

/** Lightweight view of a session for the sidebar. */
export interface SessionListItem {
  id: string
  title: string
  busy: boolean
}

const uid = (): string => Math.random().toString(36).slice(2, 10)

/** Build a short title from the first user prompt. */
function deriveTitle(prompt: string): string {
  const oneLine = prompt.replace(/\s+/g, ' ').trim()
  return oneLine.length > 42 ? `${oneLine.slice(0, 42)}…` : oneLine || 'New chat'
}

/** Clear the streaming flag on any in-flight assistant/reasoning items. */
function clearStreamingFlags(items: ChatItem[]): ChatItem[] {
  return items.map((it) =>
    (it.kind === 'assistant' || it.kind === 'reasoning') && it.streaming
      ? { ...it, streaming: false }
      : it
  )
}

export function useChat() {
  const [sessions, setSessions] = useState<SessionState[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [status, setStatus] = useState<CopilotStatus>({ state: 'idle' })
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [permissionQueue, setPermissionQueue] = useState<PermissionRequestPayload[]>([])
  const [deviceInfo, setDeviceInfo] = useState<GithubLoginResult | null>(null)

  // Source of truth for sessions, mutated synchronously by the event handlers so
  // draft bookkeeping never races React's deferred state updaters. The `sessions`
  // state mirrors this ref (committed as fresh snapshots) purely for rendering.
  const stateRef = useRef<SessionState[]>([])
  const asstDraft = useRef<Map<string, string>>(new Map())
  const reasonDraft = useRef<Map<string, string>>(new Map())
  const ensuringRef = useRef(false)

  // Publish the current source-of-truth as a new snapshot so React re-renders.
  const commit = useCallback((): void => {
    setSessions(stateRef.current.map((s) => ({ ...s })))
  }, [])

  const mutateItems = useCallback(
    (sessionId: string, fn: (items: ChatItem[]) => ChatItem[]): void => {
      const arr = stateRef.current
      const idx = arr.findIndex((s) => s.id === sessionId)
      if (idx < 0) return
      arr[idx] = { ...arr[idx], items: fn(arr[idx].items) }
    },
    []
  )

  const setSessionBusy = useCallback((sessionId: string, busy: boolean): void => {
    const arr = stateRef.current
    const idx = arr.findIndex((s) => s.id === sessionId)
    if (idx < 0 || arr[idx].busy === busy) return
    arr[idx] = { ...arr[idx], busy }
  }, [])

  const handleStream = useCallback(
    (sessionId: string, e: StreamEvent): void => {
      const finalizeReasoning = (): void => {
        const id = reasonDraft.current.get(sessionId)
        if (!id) return
        reasonDraft.current.delete(sessionId)
        mutateItems(sessionId, (items) =>
          items.map((it) =>
            it.id === id && it.kind === 'reasoning' ? { ...it, streaming: false } : it
          )
        )
      }

      switch (e.type) {
        case 'reasoning-delta': {
          if (!e.text) break
          const id = reasonDraft.current.get(sessionId)
          if (id) {
            mutateItems(sessionId, (items) =>
              items.map((it) =>
                it.id === id && it.kind === 'reasoning' ? { ...it, text: it.text + e.text } : it
              )
            )
          } else {
            const newId = uid()
            reasonDraft.current.set(sessionId, newId)
            mutateItems(sessionId, (items) => [
              ...items,
              { kind: 'reasoning', id: newId, text: e.text, streaming: true }
            ])
          }
          break
        }
        case 'reasoning': {
          if (!e.text) break
          const id = reasonDraft.current.get(sessionId)
          reasonDraft.current.delete(sessionId)
          if (id) {
            mutateItems(sessionId, (items) =>
              items.map((it) =>
                it.id === id && it.kind === 'reasoning'
                  ? { ...it, text: e.text, streaming: false }
                  : it
              )
            )
          } else {
            mutateItems(sessionId, (items) => [
              ...items,
              { kind: 'reasoning', id: uid(), text: e.text, streaming: false }
            ])
          }
          break
        }
        case 'delta': {
          finalizeReasoning()
          const id = asstDraft.current.get(sessionId)
          if (id) {
            mutateItems(sessionId, (items) =>
              items.map((it) =>
                it.id === id && it.kind === 'assistant' ? { ...it, text: it.text + e.text } : it
              )
            )
          } else {
            const newId = uid()
            asstDraft.current.set(sessionId, newId)
            mutateItems(sessionId, (items) => [
              ...items,
              { kind: 'assistant', id: newId, text: e.text, streaming: true }
            ])
          }
          break
        }
        case 'message': {
          finalizeReasoning()
          const id = asstDraft.current.get(sessionId)
          asstDraft.current.delete(sessionId)
          if (id) {
            mutateItems(sessionId, (items) =>
              items.map((it) =>
                it.id === id && it.kind === 'assistant'
                  ? { ...it, text: e.text, streaming: false }
                  : it
              )
            )
          } else {
            // No active draft: append unless this exact text is already the last
            // assistant bubble (guards against a duplicated final message event).
            mutateItems(sessionId, (items) => {
              for (let i = items.length - 1; i >= 0; i--) {
                const it = items[i]
                if (it.kind === 'assistant') {
                  if (it.text === e.text) return items
                  break
                }
              }
              return [...items, { kind: 'assistant', id: uid(), text: e.text, streaming: false }]
            })
          }
          break
        }
        case 'tool-start': {
          finalizeReasoning()
          mutateItems(sessionId, (items) => [
            ...items,
            {
              kind: 'tool',
              id: e.id,
              tool: e.tool,
              detail: e.detail,
              args: e.args,
              status: 'running'
            }
          ])
          break
        }
        case 'tool-progress': {
          mutateItems(sessionId, (items) =>
            items.map((it) =>
              it.kind === 'tool' && it.id === e.id
                ? { ...it, progress: (it.progress ? `${it.progress}\n` : '') + e.text }
                : it
            )
          )
          break
        }
        case 'tool-complete': {
          mutateItems(sessionId, (items) =>
            items.map((it) =>
              it.kind === 'tool' && it.id === e.id
                ? {
                    ...it,
                    status: e.ok ? 'done' : 'failed',
                    output: e.output ?? it.output,
                    error: e.error
                  }
                : it
            )
          )
          break
        }
        case 'idle': {
          finalizeReasoning()
          asstDraft.current.delete(sessionId)
          mutateItems(sessionId, clearStreamingFlags)
          setSessionBusy(sessionId, false)
          break
        }
        case 'error': {
          finalizeReasoning()
          asstDraft.current.delete(sessionId)
          mutateItems(sessionId, (items) => [
            ...clearStreamingFlags(items),
            { kind: 'assistant', id: uid(), text: `⚠ ${e.message}`, streaming: false }
          ])
          setSessionBusy(sessionId, false)
          break
        }
        default:
          break
      }
      commit()
    },
    [mutateItems, setSessionBusy, commit]
  )

  const reconcileSessions = useCallback(
    (list: SessionInfo[]): void => {
      const byId = new Map(stateRef.current.map((s) => [s.id, s]))
      stateRef.current = list.map((info) => {
        const existing = byId.get(info.id)
        // Host title wins once it is real; otherwise keep any locally derived title.
        const title =
          info.title && info.title !== 'New chat' ? info.title : existing?.title ?? info.title
        if (existing) return { ...existing, title }
        return { id: info.id, title, items: [], busy: false }
      })
      commit()
    },
    [commit]
  )

  useEffect(() => {
    const unsubStream = window.api.onStream(({ sessionId, event }) =>
      handleStream(sessionId, event)
    )
    const unsubSessions = window.api.onSessions(reconcileSessions)
    const unsubStatus = window.api.onStatus((s) => setStatus(s))
    const unsubAuth = window.api.onAuthChanged((a) => setAuth(a))
    const unsubPerm = window.api.onPermission((p) => setPermissionQueue((q) => [...q, p]))

    // Initial load.
    void window.api.getAuthStatus().then(setAuth)
    void window.api.initCopilot().then(setStatus)

    return () => {
      unsubStream()
      unsubSessions()
      unsubStatus()
      unsubAuth()
      unsubPerm()
    }
  }, [handleStream, reconcileSessions])

  // Guarantee a valid active session and never leave the user with none.
  useEffect(() => {
    if (status.state !== 'ready') return
    if (sessions.length === 0) {
      if (ensuringRef.current) return
      ensuringRef.current = true
      void window.api
        .newSession()
        .then(setActiveId)
        .catch(() => undefined)
        .finally(() => {
          ensuringRef.current = false
        })
      return
    }
    if (!activeId || !sessions.some((s) => s.id === activeId)) {
      setActiveId(sessions[0].id)
    }
  }, [sessions, activeId, status.state])

  const sendPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim()
      const id = activeId
      if (!trimmed || !id) return
      const arr = stateRef.current
      const idx = arr.findIndex((s) => s.id === id)
      if (idx < 0 || arr[idx].busy) return

      asstDraft.current.delete(id)
      reasonDraft.current.delete(id)
      const s = arr[idx]
      arr[idx] = {
        ...s,
        busy: true,
        title: s.title === 'New chat' && s.items.length === 0 ? deriveTitle(trimmed) : s.title,
        items: [...s.items, { kind: 'user', id: uid(), text: trimmed }]
      }
      commit()
      try {
        await window.api.send(id, trimmed)
      } catch (err) {
        const i = stateRef.current.findIndex((x) => x.id === id)
        if (i >= 0) {
          const cur = stateRef.current[i]
          stateRef.current[i] = {
            ...cur,
            busy: false,
            items: [
              ...cur.items,
              {
                kind: 'assistant',
                id: uid(),
                text: `⚠ ${(err as Error).message}`,
                streaming: false
              }
            ]
          }
          commit()
        }
      }
    },
    [activeId, commit]
  )

  const abort = useCallback(async () => {
    const id = activeId
    if (!id) return
    await window.api.abort(id)
    asstDraft.current.delete(id)
    reasonDraft.current.delete(id)
    const arr = stateRef.current
    const idx = arr.findIndex((s) => s.id === id)
    if (idx >= 0) {
      arr[idx] = { ...arr[idx], busy: false, items: clearStreamingFlags(arr[idx].items) }
      commit()
    }
  }, [activeId, commit])

  const newSession = useCallback(async () => {
    try {
      const id = await window.api.newSession()
      setActiveId(id)
    } catch {
      /* ignore */
    }
  }, [])

  const deleteSession = useCallback((id: string) => window.api.deleteSession(id), [])

  const selectSession = useCallback((id: string) => setActiveId(id), [])

  const reconnect = useCallback(async () => {
    setStatus({ state: 'starting' })
    const s = await window.api.initCopilot()
    setStatus(s)
    setAuth(await window.api.getAuthStatus())
  }, [])

  const githubLogin = useCallback(async () => {
    const result = await window.api.githubLogin()
    if (result.method === 'device') {
      // Device flow configured: surface the user code (or a device error).
      setDeviceInfo(result)
    } else {
      // No OAuth client id: rely on the local Copilot CLI login and just
      // (re)connect. No banner needed.
      setDeviceInfo(null)
      await reconnect()
    }
    return result
  }, [reconnect])

  const azureLogin = useCallback(async () => {
    const azure = await window.api.azureLogin()
    setAuth((prev) => (prev ? { ...prev, azure } : prev))
  }, [])

  const respondPermission = useCallback((id: string, scope: PermissionScope) => {
    window.api.respondPermission({ id, scope })
    setPermissionQueue((q) => q.filter((p) => p.id !== id))
  }, [])

  const active = sessions.find((s) => s.id === activeId) ?? null
  const items = active?.items ?? []
  const busy = active?.busy ?? false
  const streaming =
    active?.items.some(
      (it) => (it.kind === 'assistant' || it.kind === 'reasoning') && it.streaming
    ) ?? false
  const thinking = busy && !streaming

  const sessionList: SessionListItem[] = sessions.map((s) => ({
    id: s.id,
    title: s.title,
    busy: s.busy
  }))

  const currentPermission = permissionQueue[0] ?? null

  return useMemo(
    () => ({
      items,
      busy,
      thinking,
      status,
      auth,
      deviceInfo,
      currentPermission,
      sessions: sessionList,
      activeId,
      sendPrompt,
      abort,
      newSession,
      deleteSession,
      selectSession,
      reconnect,
      githubLogin,
      azureLogin,
      respondPermission
    }),
    [
      items,
      busy,
      thinking,
      status,
      auth,
      deviceInfo,
      currentPermission,
      sessionList,
      activeId,
      sendPrompt,
      abort,
      newSession,
      deleteSession,
      selectSession,
      reconnect,
      githubLogin,
      azureLogin,
      respondPermission
    ]
  )
}
