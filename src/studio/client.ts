/**
 * The studio's client: one method per operation of the experiences routes of
 * the campaigns service, written against a small transport so the SAME editor
 * works behind both doors of the service:
 *
 *   - the CMS door, `{apiBase}/v2/experiences…`, with a short-lived editor
 *     session in `X-Editor-Session` — `createSessionTransport()` below;
 *   - the dashboard door, `{host}/api/experiences…`, with the dashboard's own
 *     bearer token — a transport the dashboard writes over its fetch wrapper.
 *
 * Both doors have the same relative routes, so a transport only decides the
 * root, the auth header and how a failure is turned into an error.
 *
 * A transport for the dashboard door, with the dashboard's own `fetch`:
 *
 *   const transport: StudioTransport = {
 *     async request({ method, path, query, body, ifMatch }) {
 *       const qs = new URLSearchParams(Object.entries(query ?? {}).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]))
 *       const res = await fetch(`${VIO_HOST}/api/experiences${path}${qs.size ? `?${qs}` : ''}`, {
 *         method,
 *         headers: {
 *           Authorization: `Bearer ${await firebaseToken()}`,
 *           ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
 *           ...(ifMatch != null ? { 'If-Match': String(ifMatch) } : {}),
 *         },
 *         body: body !== undefined ? JSON.stringify(body) : undefined,
 *       })
 *       const data = await res.json().catch(() => null)
 *       if (!res.ok) throw new StudioError(res.status, data)
 *       return data
 *     },
 *   }
 *
 * (or shorter: `createFetchTransport({ root: `${VIO_HOST}/api/experiences`,
 * headers: async () => ({ Authorization: `Bearer ${await firebaseToken()}` }) })`).
 * A wrapper that throws its own error class works too: `StudioClient` reads
 * `status` and `code` / `message` / `details` from the error or from its
 * `body` (see `toStudioError`).
 */

import { ENVIRONMENT_URLS, type Environment } from '../core/environments.js'
import { byExperienceNewest, byRevisionNewest, fromCatalogProduct, fromExperience, fromMedia, fromRevision, normalizeDraft } from './draft.js'
import { StudioError, isSessionExpired, toStudioError } from './errors.js'
import { pageSdk } from './sdk.js'
import type {
  StudioCatalogProduct,
  StudioCreateInput,
  StudioCreatedMedia,
  StudioDraftPatch,
  StudioExperience,
  StudioMedia,
  StudioRevision,
} from './types.js'

// ── Transport ───────────────────────────────────────────────────────────────

export interface StudioRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** Relative to the experiences root: `''`, `/12`, `/12/draft`, `/12/media/3`. */
  path: string
  /** Query parameters; `undefined` / `null` values are left out. */
  query?: Record<string, string | number | null | undefined>
  /** JSON body. */
  body?: unknown
  /** The experience version the write is based on — the `If-Match` header. */
  ifMatch?: string | number
}

export interface StudioTransport {
  /** Resolves with the parsed JSON answer; rejects on any non-2xx (ideally with a `StudioError`). */
  request(req: StudioRequest): Promise<unknown>
}

type HeaderSource = Record<string, string> | (() => Record<string, string> | Promise<Record<string, string>>)

export interface FetchTransportOptions {
  /** The experiences root, e.g. `https://api.vio.live/v2/experiences`; a function is asked on every request. */
  root: string | (() => string)
  /** Auth (and any other) headers; a function is asked on every request. */
  headers?: HeaderSource
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch
}

function queryString(query: StudioRequest['query']): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null) params.append(k, String(v))
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** A transport over `fetch`: JSON in, JSON out, a `StudioError` on any failure. */
export function createFetchTransport(options: FetchTransportOptions): StudioTransport {
  return {
    async request(req: StudioRequest): Promise<unknown> {
      const doFetch = options.fetch ?? globalThis.fetch
      if (typeof doFetch !== 'function') throw new StudioError(0, { message: 'fetch is not available', code: 'NETWORK' })
      const root = (typeof options.root === 'function' ? options.root() : options.root).replace(/\/+$/, '')
      const own = typeof options.headers === 'function' ? await options.headers() : (options.headers ?? {})
      const headers: Record<string, string> = { Accept: 'application/json', ...own }
      if (req.body !== undefined) headers['Content-Type'] = 'application/json'
      if (req.ifMatch !== undefined && req.ifMatch !== null) headers['If-Match'] = String(req.ifMatch)
      let res: Response
      try {
        res = await doFetch(`${root}${req.path}${queryString(req.query)}`, {
          method: req.method,
          headers,
          ...(req.body !== undefined ? { body: JSON.stringify(req.body) } : {}),
        })
      } catch (e) {
        throw new StudioError(0, { message: e instanceof Error && e.message ? e.message : 'The request could not be sent', code: 'NETWORK' })
      }
      const body = await readJson(res)
      if (!res.ok) throw new StudioError(res.status, (body as Record<string, unknown> | null) ?? null)
      return body
    },
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    const text = await res.text()
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}

// ── Editor session (the CMS door) ───────────────────────────────────────────

/** What a publisher's server hands its page: the token, as a string or as the answer of `createEditorSession()`. */
export type EditorSessionAnswer = string | { token: string }

export interface SessionTransportOptions {
  /**
   * The editor session: its token, or a function that asks the publisher's
   * own server for one (which asks Vio with its management key — see
   * `createEditorSession` in `@vio-live/web-sdk/studio/server`). With a
   * function, a session that ran out is renewed by itself.
   */
  session: EditorSessionAnswer | (() => EditorSessionAnswer | Promise<EditorSessionAnswer>)
  /** REST base of Vio, e.g. `https://api.vio.live`. Default: the one of `Vio.init()` on this page. */
  apiBase?: string
  /** Instead of `apiBase`: the Vio environment. */
  environment?: Environment
  /** Defaults to the global `fetch`. */
  fetch?: typeof fetch
}

const tokenOf = (answer: EditorSessionAnswer | null | undefined): string => {
  const token = typeof answer === 'string' ? answer : answer && typeof answer === 'object' ? answer.token : ''
  if (typeof token !== 'string' || !token.trim()) throw new StudioError(401, { message: 'No editor session', code: 'EDITOR_SESSION_INVALID' })
  return token.trim()
}

/**
 * The transport of a publisher's CMS: `{apiBase}/v2/experiences…` with the
 * editor session in `X-Editor-Session`.
 *
 * When the service says the session ran out (401 `EDITOR_SESSION_EXPIRED`)
 * and `session` is a function, it is asked again and the request repeated
 * ONCE; requests that fail at the same time share that one renewal. With a
 * plain token there is nothing to renew: the error reaches the editor, which
 * says so.
 */
export function createSessionTransport(options: SessionTransportOptions): StudioTransport {
  const source = options.session
  let current: Promise<string> | null = null

  const ask = (): Promise<string> => {
    const pending = Promise.resolve()
      .then(() => (typeof source === 'function' ? source() : source))
      .then(tokenOf)
    current = pending
    // A failed ask is not kept: the next request tries again.
    pending.catch(() => {
      if (current === pending) current = null
    })
    return pending
  }
  const token = (): Promise<string> => current ?? ask()

  const root = (): string => {
    const base = options.apiBase ?? (options.environment ? ENVIRONMENT_URLS[options.environment]?.apiBase : undefined) ?? pageSdk()?.apiBase
    if (!base) {
      throw new StudioError(0, {
        message: 'createSessionTransport(): no API base — pass `apiBase` or `environment`, or call Vio.init() first',
        code: 'NO_API_BASE',
      })
    }
    return `${base.replace(/\/+$/, '')}/v2/experiences`
  }

  const send = (req: StudioRequest, sessionToken: string): Promise<unknown> =>
    createFetchTransport({ root, headers: { 'X-Editor-Session': sessionToken }, fetch: options.fetch }).request(req)

  return {
    async request(req: StudioRequest): Promise<unknown> {
      const used = token()
      const sessionToken = await used
      try {
        return await send(req, sessionToken)
      } catch (e) {
        if (!isSessionExpired(e) || typeof source !== 'function') throw e
        // Someone else may have renewed it already while this request was out.
        const renewed = current && current !== used ? current : ask()
        return send(req, await renewed)
      }
    },
  }
}

// ── Upload and media polling ────────────────────────────────────────────────

/**
 * Sends the file STRAIGHT to the video provider (the `upload.url` of
 * `createMedia`): multipart with the field `file`, no auth header and no
 * manual Content-Type (the browser writes the boundary). XHR instead of
 * `fetch` to report progress (0..1).
 */
export function uploadToProvider(
  url: string,
  file: Blob,
  onProgress?: (fraction: number) => void,
  options: { signal?: AbortSignal } = {},
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (typeof XMLHttpRequest === 'undefined' || typeof FormData === 'undefined') {
      reject(new StudioError(0, { message: 'Upload failed: this environment cannot send files', code: 'UPLOAD_FAILED' }))
      return
    }
    if (!url) {
      reject(new StudioError(0, { message: 'Upload failed: the provider gave no upload address', code: 'UPLOAD_FAILED' }))
      return
    }
    const form = new FormData()
    form.append('file', file)
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (e: ProgressEvent) => {
        if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total)
      }
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1)
        resolve()
        return
      }
      const said = xhr.responseText ? `: ${String(xhr.responseText).slice(0, 200)}` : ''
      reject(new StudioError(xhr.status, { message: `Upload failed (${xhr.status})${said}`, code: 'UPLOAD_FAILED' }))
    }
    xhr.onerror = () => reject(new StudioError(0, { message: 'Upload failed: the file could not be sent', code: 'UPLOAD_FAILED' }))
    xhr.onabort = () => reject(new StudioError(0, { message: 'Upload cancelled', code: 'UPLOAD_CANCELLED' }))
    options.signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(form)
  })
}

export const MEDIA_POLL_MS = 5000
export const MEDIA_POLL_MAX_MS = 180_000

export interface WaitForMediaOptions {
  intervalMs?: number
  maxMs?: number
  /** Gets every reading. */
  onUpdate?: (media: StudioMedia) => void
  /** Stops the polling (the editor was closed): resolves with the last reading and `aborted`. */
  signal?: AbortSignal
}

export type WaitedMedia = StudioMedia & { timedOut?: true; aborted?: true }

/**
 * Reads a media until it is `ready` or `error` (every 5 s, 3 min at most —
 * the provider takes ~40 s to process an upload). Out of time: the last
 * reading with `timedOut: true`. A reading that fails (a network blip) counts
 * as an attempt and the polling goes on; a 401, 403 or 404 ends it.
 */
export async function waitForMedia(read: () => Promise<StudioMedia>, mediaId: number, options: WaitForMediaOptions = {}): Promise<WaitedMedia> {
  const intervalMs = Math.max(1, options.intervalMs ?? MEDIA_POLL_MS)
  const maxMs = options.maxMs ?? MEDIA_POLL_MAX_MS
  const attempts = Math.max(1, Math.ceil(maxMs / intervalMs))
  let media: StudioMedia | null = null
  const last = (): StudioMedia => media ?? pendingMedia(mediaId)
  for (let i = 0; i < attempts; i += 1) {
    if (options.signal?.aborted) return { ...last(), aborted: true }
    try {
      media = await read()
      options.onUpdate?.(media)
      if (media.status === 'ready' || media.status === 'error') return media
    } catch (e) {
      const err = toStudioError(e)
      if (err.status === 401 || err.status === 403 || err.status === 404) throw err
    }
    if (i < attempts - 1 && !(await sleep(intervalMs, options.signal))) return { ...last(), aborted: true }
  }
  return { ...last(), timedOut: true }
}

const pendingMedia = (id: number): StudioMedia => ({
  id,
  provider: 'cloudflare-stream',
  status: 'pending',
  playbackUrl: null,
  dashUrl: null,
  posterUrl: null,
  durationSeconds: null,
  width: null,
  height: null,
  errorText: null,
  createdAt: null,
})

/** Resolves `true` after `ms`, or `false` at once when the signal aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal?.aborted) {
      resolve(false)
      return
    }
    const onAbort = () => {
      clearTimeout(timer)
      resolve(false)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve(true)
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

// ── Client ──────────────────────────────────────────────────────────────────

/** What a write is based on: the experience as it was read. */
export type ExperienceRef = Pick<StudioExperience, 'id' | 'version'>

export type CreateMediaInput =
  | { kind: 'upload'; name?: string }
  /** A file hosted elsewhere, copied into Vio's streaming: `pending` until it is processed, like an upload. */
  | { kind: 'import'; src: string; posterUrl?: string | null; name?: string }
  /** A file (or an HLS manifest) hosted elsewhere, played as it is. */
  | { kind: 'url'; src: string; posterUrl?: string | null }

export class StudioClient {
  constructor(private readonly transport: StudioTransport) {
    if (!transport || typeof transport.request !== 'function') {
      throw new StudioError(0, { message: 'StudioClient needs a transport ({ request })', code: 'NO_TRANSPORT' })
    }
  }

  private async send(req: StudioRequest): Promise<unknown> {
    try {
      return await this.transport.request(req)
    } catch (e) {
      throw toStudioError(e)
    }
  }

  private experience(raw: unknown): StudioExperience {
    const exp = fromExperience(raw)
    if (!exp) throw new StudioError(0, { message: 'The service answered something that is not an experience', code: 'BAD_ANSWER' })
    return exp
  }

  /** The experiences the session can see, newest first (no media, no revisions). With `campaignId`, only that campaign's. */
  async list(campaignId?: number | null): Promise<StudioExperience[]> {
    const raw = await this.send({ method: 'GET', path: '', query: { campaignId: campaignId || undefined } })
    return (Array.isArray(raw) ? raw : [])
      .map(fromExperience)
      .filter((e): e is StudioExperience => e !== null)
      .sort(byExperienceNewest)
  }

  /** A new experience: an empty draft in a campaign (201). */
  async create(input: StudioCreateInput): Promise<StudioExperience> {
    const body: Record<string, unknown> = { campaignId: Number(input.campaignId), title: String(input.title ?? '').trim() }
    if (input.sponsorId !== undefined) body.sponsorId = input.sponsorId
    if (input.slotId !== undefined && input.slotId !== null) body.slotId = input.slotId
    if (input.draft !== undefined) body.draft = normalizeDraft(input.draft)
    return this.experience(await this.send({ method: 'POST', path: '', body }))
  }

  /** The whole experience: draft, media and revisions. (`view=editor` is what the CMS door needs; the dashboard door ignores it.) */
  async get(id: number): Promise<StudioExperience> {
    return this.experience(await this.send({ method: 'GET', path: `/${id}`, query: { view: 'editor' } }))
  }

  /** The SAVED draft resolved into the document players read — what `<vio-reel>` takes as its `experience`. Not mapped. */
  preview(id: number): Promise<unknown> {
    return this.send({ method: 'GET', path: `/${id}`, query: { preview: 'draft' } })
  }

  /** Saves over the version that was read (`If-Match`); only the fields given travel. The answer has no revisions. */
  async updateDraft(exp: ExperienceRef, patch: StudioDraftPatch = {}): Promise<StudioExperience> {
    const body: Record<string, unknown> = {}
    if (patch.title !== undefined) body.title = String(patch.title).trim()
    if (patch.sponsorId !== undefined) body.sponsorId = patch.sponsorId
    if (patch.slotId !== undefined) body.slotId = patch.slotId
    if (patch.draft !== undefined) body.draft = normalizeDraft(patch.draft)
    return this.experience(await this.send({ method: 'PUT', path: `/${exp.id}/draft`, body, ifMatch: String(exp.version) }))
  }

  /** Publishes the version that was read: when the service has another, 409 `EXPERIENCE_STALE`. */
  async publish(exp: ExperienceRef): Promise<StudioExperience> {
    return this.experience(await this.send({ method: 'POST', path: `/${exp.id}/publish`, ifMatch: String(exp.version) }))
  }

  /** Points readers back to an earlier revision; the history stays. */
  async rollback(exp: ExperienceRef, revision: number): Promise<StudioExperience> {
    return this.experience(
      await this.send({ method: 'POST', path: `/${exp.id}/rollback`, body: { revision: Number(revision) }, ifMatch: String(exp.version) }),
    )
  }

  /** Deletes the experience with its revisions and its media. */
  async remove(id: number): Promise<void> {
    await this.send({ method: 'DELETE', path: `/${id}` })
  }

  /** The published revisions, newest first, each with its document. */
  async revisions(id: number): Promise<StudioRevision[]> {
    const raw = await this.send({ method: 'GET', path: `/${id}/revisions` })
    return (Array.isArray(raw) ? raw : []).map(fromRevision).sort(byRevisionNewest)
  }

  async listMedia(id: number): Promise<StudioMedia[]> {
    const raw = await this.send({ method: 'GET', path: `/${id}/media` })
    return (Array.isArray(raw) ? raw : []).map(fromMedia).filter((m): m is StudioMedia => m !== null)
  }

  /**
   * A new media of the experience. `upload`: `pending`, with `upload.url`
   * where the browser sends the file (`uploadToProvider`). `import`: a file
   * hosted elsewhere that Vio copies into its streaming — `pending` until it
   * is processed (`waitForMedia`); 503 `MEDIA_UPLOADS_NOT_CONFIGURED` where
   * there is no streaming, 400 `MEDIA_IMPORT_REFUSED` when the address does
   * not give a video. `url`: that file played as it is, `ready` at once (one
   * quality: it stalls on a slow connection).
   */
  async createMedia(id: number, input: CreateMediaInput): Promise<StudioCreatedMedia> {
    const body =
      input.kind === 'url' || input.kind === 'import'
        ? {
            kind: input.kind,
            src: String(input.src ?? '').trim(),
            ...(input.posterUrl ? { posterUrl: String(input.posterUrl).trim() } : {}),
            ...(input.kind === 'import' && input.name ? { name: String(input.name) } : {}),
          }
        : { kind: 'upload', ...(input.name ? { name: String(input.name) } : {}) }
    const raw = await this.send({ method: 'POST', path: `/${id}/media`, body })
    const media = fromMedia(raw)
    if (!media) throw new StudioError(0, { message: 'The service answered something that is not a media', code: 'BAD_ANSWER' })
    const upload = (raw as { upload?: { url?: unknown; expiresAt?: unknown } | null }).upload
    return {
      ...media,
      upload: upload && typeof upload.url === 'string' ? { url: upload.url, expiresAt: typeof upload.expiresAt === 'string' ? upload.expiresAt : null } : null,
    }
  }

  /** One media, refreshed against the provider: `pending` becomes `ready` or `error`. */
  async getMedia(id: number, mediaId: number): Promise<StudioMedia> {
    const media = fromMedia(await this.send({ method: 'GET', path: `/${id}/media/${mediaId}` }))
    if (!media) throw new StudioError(0, { message: 'The service answered something that is not a media', code: 'BAD_ANSWER' })
    return media
  }

  /** 409 `MEDIA_IN_USE` while the saved draft uses it. */
  async deleteMedia(id: number, mediaId: number): Promise<void> {
    await this.send({ method: 'DELETE', path: `/${id}/media/${mediaId}` })
  }

  /** The sponsor's products — the same set publishing checks the draft against. */
  async catalog(id: number): Promise<StudioCatalogProduct[]> {
    const raw = await this.send({ method: 'GET', path: `/${id}/catalog` })
    return (Array.isArray(raw) ? raw : []).map(fromCatalogProduct).filter((p): p is StudioCatalogProduct => p !== null)
  }

  /** `uploadToProvider`, here so an editor only needs the client. */
  upload(url: string, file: Blob, onProgress?: (fraction: number) => void, options?: { signal?: AbortSignal }): Promise<void> {
    return uploadToProvider(url, file, onProgress, options)
  }

  /** Polls a media until it is `ready` or `error` (see `waitForMedia`). */
  waitForMedia(id: number, mediaId: number, options?: WaitForMediaOptions): Promise<WaitedMedia> {
    return waitForMedia(() => this.getMedia(id, mediaId), mediaId, options)
  }
}
