/**
 * Vio REST API client — talks to `api-staging.vio.live` (or override).
 *
 * Endpoints (mirrors the iOS SDK's surface):
 *   GET  /v2/mobile/config                                bootstrap (sponsors + market)
 *   GET  /v2/mobile/campaigns/:id/components              placement components (TBD)
 *   POST /v2/mobile/campaigns/:id/cart-intent             cross-device cart-intent (TBD)
 *
 * Auth: `X-API-Key: <apiKey>` header (the top-level Vio apiKey).
 *
 * Note: until the backend exposes a dedicated `/v2/web/*` surface we
 * reuse the `/v2/mobile/*` paths — the apiKey identifies the client_app
 * and the response shape is platform-agnostic enough.
 */

import type {
  BootstrapResponse,
  ManifestRequest,
  ManifestResult,
  PlacementComponent,
  SurfaceResponse,
} from '../types.js'

export interface VioApiOptions {
  /** REST API base URL, e.g. `https://api-staging.vio.live`. */
  apiBase: string
  /** Top-level Vio apiKey for this client app. */
  apiKey: string
}

export class VioApi {
  private readonly apiBase: string
  private readonly apiKey: string

  constructor(options: VioApiOptions) {
    if (!options.apiBase) throw new Error('[VioApi] apiBase is required')
    if (!options.apiKey) throw new Error('[VioApi] apiKey is required')
    this.apiBase = options.apiBase.replace(/\/+$/, '')
    this.apiKey = options.apiKey
  }

  /**
   * Bootstrap — fetches client app config (sponsors with commerce keys,
   * default market, campaign id). Called once at SDK init.
   *
   * With `platform`, `campaigns[].slots[]` only lists the assignments of that
   * platform (plus the ones with no platform) — see ADR-0027.
   */
  async bootstrap(platform?: string): Promise<BootstrapResponse> {
    const query = platform ? `?platform=${encodeURIComponent(platform)}` : ''
    return this.get<BootstrapResponse>(`/v2/mobile/config${query}`)
  }

  /**
   * Declare the slots of this page to the campaigns service
   * (`POST /v2/mobile/components/manifest`, ADR-0034). The web SDK always
   * sends `mode: 'merge'`; see `Vio.declareSlots()` for the dedupe on top.
   */
  async declareManifest(body: ManifestRequest): Promise<ManifestResult> {
    return this.post<ManifestResult>('/v2/mobile/components/manifest', body)
  }

  /**
   * The surface of the key (`GET /v2/mobile/surface`): its id, name, status
   * and `privacyMode` — what decides whether the order attribution may carry
   * the entry context (ADR-0035). A 404 means a service that predates it.
   */
  async surface(): Promise<SurfaceResponse> {
    return this.get<SurfaceResponse>('/v2/mobile/surface')
  }

  /**
   * Get placement components for a campaign. Used by the carousel auto-fetch
   * mode (`<vio-product-carousel campaign-id="36" location="news-favorites">`).
   */
  async getComponents(campaignId: number | string): Promise<PlacementComponent[]> {
    const path = `/v2/mobile/campaigns/${encodeURIComponent(String(campaignId))}/components`
    const res = await this.get<{ components: PlacementComponent[] } | PlacementComponent[]>(path)
    return Array.isArray(res) ? res : (res?.components ?? [])
  }

  /**
   * A managed shoppable-video experience (`GET /v2/experiences/:id`,
   * ADR-0042): the published revision for the key of the surface. Sends
   * `If-None-Match` with the ETag the page last saw and answers `304` when
   * nothing changed, so a reel re-opened with its cached revision costs no
   * body. A 404 (unknown, unpublished or another surface's) throws a
   * `VioApiError` like every other error.
   *
   * `revalidate`: the service is asked even when the browser holds an answer
   * it still considers good (the response is cacheable for a minute, and
   * served stale for ten more). For the check of a reader who already has a
   * revision: what was published since has to be seen now. It is needed
   * because a page on another origin cannot read `ETag` unless the service
   * exposes it — there no `If-None-Match` of ours goes out, and the browser's
   * cache would answer instead of the service. With `revalidate` the browser
   * makes the conditional request itself; unchanged still costs no body.
   */
  async experience(
    experienceId: number | string,
    opts: { ifNoneMatch?: string | null; revalidate?: boolean } = {},
  ): Promise<{ status: 200; body: unknown; etag: string | null } | { status: 304; etag: string | null }> {
    const path = `/v2/experiences/${encodeURIComponent(String(experienceId))}`
    const headers: Record<string, string> = { 'X-API-Key': this.apiKey, Accept: 'application/json' }
    if (opts.ifNoneMatch) headers['If-None-Match'] = opts.ifNoneMatch
    const init: RequestInit = { method: 'GET', headers }
    if (opts.revalidate) init.cache = 'no-cache'
    const res = await fetch(`${this.apiBase}${path}`, init)
    const etag = res.headers?.get?.('ETag') ?? null
    if (res.status === 304) return { status: 304, etag }
    if (!res.ok) throw new VioApiError(res.status, await safeText(res), `GET ${path}`)
    return { status: 200, body: await res.json(), etag }
  }

  // MARK: - HTTP plumbing

  private async get<T>(path: string): Promise<T> {
    const url = `${this.apiBase}${path}`
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'X-API-Key': this.apiKey,
        Accept: 'application/json',
      },
    })
    if (!res.ok) {
      throw new VioApiError(res.status, await safeText(res), `GET ${path}`)
    }
    return (await res.json()) as T
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const url = `${this.apiBase}${path}`
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'X-API-Key': this.apiKey,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      throw new VioApiError(res.status, await safeText(res), `POST ${path}`)
    }
    return (await res.json()) as T
  }
}

export class VioApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: string,
    public readonly endpoint: string,
  ) {
    super(`[VioApi] ${endpoint} → HTTP ${status}: ${body.slice(0, 200)}`)
    this.name = 'VioApiError'
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text()
  } catch {
    return ''
  }
}

export function createVioApi(options: VioApiOptions): VioApi {
  return new VioApi(options)
}
