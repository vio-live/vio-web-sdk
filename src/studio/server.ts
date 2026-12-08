/**
 * `@vio-live/web-sdk/studio/server` — opens an editor session for the studio.
 *
 * SERVER-ONLY. NEVER IMPORT THIS FROM CODE THAT RUNS IN A BROWSER.
 *
 * It sends the surface's MANAGEMENT KEY, which can create, change, publish
 * and delete every experience of the surface. A key that reaches a browser
 * (a bundle, a page's source, a request the visitor's devtools can read) is
 * a key anyone can copy. So the key stays on the publisher's server, and the
 * browser only ever gets what this function returns: a short-lived EDITOR
 * SESSION, scoped to one surface (and optionally to one campaign), that
 * expires by itself and dies at once when the key is rotated.
 *
 *   // On the publisher's server (Node 18+), behind its own login:
 *   import { createEditorSession } from '@vio-live/web-sdk/studio/server'
 *
 *   app.post('/cms/vio-session', requireEditor, async (_req, res) => {
 *     const session = await createEditorSession({
 *       managementKey: process.env.VIO_MANAGEMENT_KEY!,
 *       environment: 'production',
 *       campaignId: 12, // optional: only this campaign
 *     })
 *     res.set('Cache-Control', 'no-store').json({ token: session.token, expiresAt: session.expiresAt })
 *   })
 *
 * The page then gives that answer to `createSessionTransport()` of
 * `@vio-live/web-sdk/studio`.
 *
 * No DOM and no Lit here, only the global `fetch`. The browser entries of the
 * package do not import this module.
 */

import { ENVIRONMENT_URLS, type Environment } from '../core/environments.js'
import { StudioError } from './errors.js'

export interface CreateEditorSessionOptions {
  /** The surface's management key (Vio dashboard → the surface). Read it from the server's environment; never ship it. */
  managementKey: string
  /** REST base of Vio, e.g. `https://api.vio.live`. Give this or `environment`. */
  apiBase?: string
  /** The Vio environment (`production`, `testing`, `development`). Give this or `apiBase`. */
  environment?: Environment
  /** Scope the session to one campaign of the surface; without it, all of them. */
  campaignId?: number
  /** Seconds the session lasts: 60 to 28 800 (8 h). Default: one hour. */
  ttlSeconds?: number
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch
}

export interface EditorSession {
  /** What the page sends as `X-Editor-Session` (through `createSessionTransport`). */
  token: string
  /** ISO date the session stops working at. */
  expiresAt: string
  surfaceId: number
  /** The campaign it is scoped to; null = every campaign of the surface. */
  campaignId: number | null
}

/**
 * Asks Vio for an editor session: `POST {apiBase}/v2/experiences/sessions`
 * with the management key in `X-Management-Key`.
 *
 * SERVER-ONLY: it refuses to run where there is a `document`, because the
 * management key must never be in a browser.
 *
 * Rejects with a `StudioError` (`status`, `code`, `details`) when Vio refuses:
 * 401 for a wrong or rotated key, 404 for a campaign that is not of the
 * surface, 400 for a `ttlSeconds` out of range. The key is never part of an
 * error message.
 */
export async function createEditorSession(options: CreateEditorSessionOptions): Promise<EditorSession> {
  if (typeof document !== 'undefined') {
    throw new Error(
      '[Vio studio] createEditorSession() is server-only: the management key must never reach a browser. Call it from your server and hand the page the session it returns.',
    )
  }
  const managementKey = typeof options?.managementKey === 'string' ? options.managementKey.trim() : ''
  if (!managementKey) throw new Error('[Vio studio] createEditorSession(): managementKey is required')
  const base = options.apiBase ?? (options.environment ? ENVIRONMENT_URLS[options.environment]?.apiBase : undefined)
  if (!base) throw new Error('[Vio studio] createEditorSession(): give `apiBase` or `environment`')
  const doFetch = options.fetch ?? globalThis.fetch
  if (typeof doFetch !== 'function') throw new Error('[Vio studio] createEditorSession(): no global fetch (Node 18+ has one)')

  const body: Record<string, number> = {}
  if (options.campaignId !== undefined && options.campaignId !== null) body.campaignId = Number(options.campaignId)
  if (options.ttlSeconds !== undefined && options.ttlSeconds !== null) body.ttlSeconds = Number(options.ttlSeconds)

  let res: Response
  try {
    res = await doFetch(`${base.replace(/\/+$/, '')}/v2/experiences/sessions`, {
      method: 'POST',
      headers: { 'X-Management-Key': managementKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    // Not the original error: some runtimes put the request (and its headers) in it.
    throw new StudioError(0, { message: 'Vio did not answer the editor session request', code: 'NETWORK' })
  }
  let answer: unknown = null
  try {
    const text = await res.text()
    answer = text ? JSON.parse(text) : null
  } catch {
    answer = null
  }
  if (!res.ok) throw new StudioError(res.status, (answer as Record<string, unknown> | null) ?? null)
  const a = (answer ?? {}) as { token?: unknown; expiresAt?: unknown; surfaceId?: unknown; campaignId?: unknown }
  if (typeof a.token !== 'string' || !a.token) {
    throw new StudioError(res.status, { message: 'Vio answered no editor session', code: 'BAD_ANSWER' })
  }
  return {
    token: a.token,
    expiresAt: typeof a.expiresAt === 'string' ? a.expiresAt : '',
    surfaceId: Number(a.surfaceId),
    campaignId: typeof a.campaignId === 'number' ? a.campaignId : null,
  }
}

export { StudioError } from './errors.js'
export type { Environment } from '../core/environments.js'
