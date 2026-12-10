/**
 * Tests only: the experiences routes in memory, behind a `StudioTransport`.
 *
 * It answers with the SHAPES of the campaigns service (what its presenters
 * and its contract tests say): versions that go up with every write, 409
 * `EXPERIENCE_STALE` when `If-Match` is not the current version, a draft save
 * that answers without revisions, a publish that adds one. Not part of any
 * entry.
 */

import type { StudioRequest, StudioTransport } from './client.js'
import { StudioError } from './errors.js'

type Raw = Record<string, any>

export const rawExperience = (over: Raw = {}): Raw => ({
  id: 5,
  surfaceId: 12,
  campaignId: 77,
  sponsorId: 1338,
  slotId: null,
  slot: null,
  title: 'Winter looks',
  version: 3,
  publishedRevision: 1,
  publishedAt: '2026-11-04T12:00:00.000Z',
  etag: 'W/"exp-5-r1"',
  draft: {
    schemaVersion: 1,
    theme: {},
    player: { fullscreen: true, opens: 'load' },
    brand: { name: null, logoUrl: null },
    labels: { products: null, cue: null, sale: null, freeShipping: null },
    videos: [
      { id: 'look-1', title: 'Look 1', mediaId: 1, products: [{ productId: 416052, imageOverrideUrl: null, focal: null }], cues: [] },
      { id: 'look-2', title: 'Look 2', mediaId: 2, products: [], cues: [] },
    ],
  },
  media: [
    { id: 1, experienceId: 5, provider: 'url', status: 'ready', playbackUrl: 'https://cdn.x/look1.mp4', dashUrl: null, posterUrl: 'https://cdn.x/look1.jpg', durationSeconds: 12, width: null, height: null, errorText: null },
    { id: 2, experienceId: 5, provider: 'url', status: 'ready', playbackUrl: 'https://cdn.x/look2.mp4', dashUrl: null, posterUrl: null, durationSeconds: 20, width: null, height: null, errorText: null },
  ],
  revisions: [{ number: 1, publishedBy: 'management', publishedAt: '2026-11-04T12:00:00.000Z', videos: 1, player: { fullscreen: true, opens: 'load' } }],
  createdAt: '2026-11-04T11:00:00.000Z',
  updatedAt: '2026-11-04T12:00:00.000Z',
  ...over,
})

export const CATALOG: Raw[] = [
  { id: 416052, name: 'Careless tights', sku: 'CT-1', imageUrl: 'https://cdn.x/t.jpg', price: 299, currency: 'NOK' },
  { id: 416053, name: 'Careless top', sku: 'CTOP', imageUrl: null, price: 499, currency: 'NOK' },
  { id: 416054, name: 'Wool socks', sku: 'WS-9', imageUrl: null, price: 99, currency: 'NOK' },
]

const clone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T))

/** As the service reads it: a draft that does not say has full screen on, opened when the page loads. */
const playerOf = (draft: Raw): { fullscreen: boolean; opens: 'load' | 'view'; hints?: false } => ({
  fullscreen: draft?.player?.fullscreen !== false,
  opens: draft?.player?.opens === 'view' ? 'view' : 'load',
  // The first-time hints: only turned off is kept.
  ...(draft?.player?.hints === false ? { hints: false as const } : {}),
})
/** As the service reads it: a draft that says no test has none; one that does keeps it, each half with a whole player. */
const experimentOf = (draft: Raw): Raw | null =>
  draft?.experiment && Array.isArray(draft.experiment.variants)
    ? { id: draft.experiment.id, variants: draft.experiment.variants.map((v: Raw) => ({ id: v.id, weight: v.weight, player: playerOf(v) })) }
    : null
/** As the service reads them: a draft that does not say names nobody and keeps the player's texts. */
const brandOf = (source: Raw): { name: string | null; logoUrl: string | null } => ({
  name: typeof source?.brand?.name === 'string' ? source.brand.name : null,
  logoUrl: typeof source?.brand?.logoUrl === 'string' ? source.brand.logoUrl : null,
})
const labelsOf = (draft: Raw): Record<'products' | 'cue' | 'sale' | 'freeShipping', string | null> => {
  const one = (value: unknown): string | null => (typeof value === 'string' ? value : null)
  return { products: one(draft?.labels?.products), cue: one(draft?.labels?.cue), sale: one(draft?.labels?.sale), freeShipping: one(draft?.labels?.freeShipping) }
}
/** What a publish freezes of an experience (its media never change here). */
const stateOf = (exp: Raw): string =>
  canonical({
    title: exp.title,
    draft: {
      ...exp.draft,
      player: playerOf(exp.draft),
      experiment: experimentOf(exp.draft),
      brand: brandOf(exp.draft),
      labels: labelsOf(exp.draft),
      // A video that names no brand is the same with or without the key.
      videos: (exp.draft?.videos ?? []).map((v: Raw) => ({ ...v, brand: v.brand ? brandOf(v) : null })),
    },
  })
/** JSON with its keys in order, as the service compares: the same draft is the same text however its keys came. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  )
}

export class FakeBackend {
  /** Every request, in order, as the transport got it. */
  requests: StudioRequest[] = []
  experience: Raw
  catalog: Raw[] = clone(CATALOG)
  /** What `GET ''` answers; by default, the one experience. */
  list: Raw[] | null = null
  nextMediaId = 9
  nextExperienceId = 6
  /** false = the service has no streaming: uploads and imports answer 503 `MEDIA_UPLOADS_NOT_CONFIGURED`. */
  streaming = true
  /** false = a service from before `import`: the kind itself is refused (400). */
  knowsImport = true
  /** false = a service from before `unpublishedChanges`: its answers do not carry it. */
  tellsUnpublishedChanges = true
  /** What each revision froze, to tell whether the draft is still it. A revision from before the test is unknown: never equal. */
  private frozen = new Map<number, string>()
  private overrides: Array<(req: StudioRequest) => unknown> = []

  /** `unpublishedChanges: false` in the experience given = its draft is what its published revision froze. */
  constructor(experience: Raw = rawExperience()) {
    this.experience = clone(experience)
    if (this.experience.unpublishedChanges === false && this.experience.publishedRevision != null) {
      this.frozen.set(this.experience.publishedRevision, stateOf(this.experience))
    }
    delete this.experience.unpublishedChanges
  }

  /** The experience as the service presents it: with whether publishing now would change what readers get. */
  private present(exp: Raw, over: Raw = {}): Raw {
    const out: Raw = { ...exp, ...over }
    if (this.tellsUnpublishedChanges) out.unpublishedChanges = exp.publishedRevision == null || this.frozen.get(exp.publishedRevision) !== stateOf(exp)
    return out
  }

  readonly transport: StudioTransport = {
    request: async (req) => {
      this.requests.push(clone(req))
      for (const override of [...this.overrides]) {
        const out = override(req)
        if (out === undefined) continue
        if (out instanceof Error) throw out
        return clone(out)
      }
      return clone(this.route(req))
    },
  }

  /** Answer (or fail, with an Error) the requests `match` picks, instead of the routes below. Returns how to take it off. */
  on(match: (req: StudioRequest) => boolean, answer: unknown | ((req: StudioRequest) => unknown), opts: { once?: boolean } = {}): () => void {
    const override = (req: StudioRequest): unknown => {
      if (!match(req)) return undefined
      if (opts.once) off()
      return typeof answer === 'function' ? (answer as (req: StudioRequest) => unknown)(req) : answer
    }
    const off = () => {
      this.overrides = this.overrides.filter((o) => o !== override)
    }
    this.overrides.push(override)
    return off
  }

  /** The requests of one route: `sent('PUT', '/5/draft')`. */
  sent(method: string, path: string): StudioRequest[] {
    return this.requests.filter((r) => r.method === method && r.path === path)
  }

  /** Someone else saved: the version moves without this editor knowing. */
  editElsewhere(patch: Raw): void {
    Object.assign(this.experience, patch)
    this.experience.version += 1
  }

  private stale(): StudioError {
    return new StudioError(409, {
      message: 'The experience changed since you read it; reload and retry',
      code: 'EXPERIENCE_STALE',
      details: { version: this.experience.version },
    })
  }

  private requireVersion(req: StudioRequest): void {
    if (req.ifMatch === undefined) throw new StudioError(428, { message: 'If-Match with the experience version is required', code: 'IF_MATCH_REQUIRED' })
    if (String(req.ifMatch) !== String(this.experience.version)) throw this.stale()
  }

  private route(req: StudioRequest): unknown {
    const exp = this.experience
    const { method, path } = req
    const body = (req.body ?? {}) as Raw
    if (path === '' && method === 'GET') {
      return (this.list ?? [exp]).map((e) => (e === exp ? this.present(e, { media: [], revisions: undefined }) : { ...e, media: [], revisions: undefined }))
    }
    if (path === '' && method === 'POST') {
      return rawExperience({
        id: this.nextExperienceId++,
        campaignId: body.campaignId,
        title: body.title,
        version: 1,
        publishedRevision: null,
        publishedAt: null,
        etag: null,
        draft: {
          schemaVersion: 1,
          theme: {},
          player: { fullscreen: true, opens: 'load' },
          brand: { name: null, logoUrl: null },
          labels: { products: null, cue: null, sale: null, freeShipping: null },
          videos: [],
        },
        media: [],
        revisions: undefined,
      })
    }
    const media = path.match(/^\/(\d+)\/media(?:\/(\d+))?$/)
    if (media) {
      const mediaId = media[2] ? Number(media[2]) : null
      if (method === 'POST') {
        if (body.kind === 'import' && !this.knowsImport) throw new StudioError(400, { message: 'kind must be one of the following values: upload, url' })
        if (body.kind !== 'url' && !this.streaming) {
          throw new StudioError(503, { message: 'Video uploads are not configured on this environment', code: 'MEDIA_UPLOADS_NOT_CONFIGURED' })
        }
        const id = this.nextMediaId++
        const row =
          body.kind === 'url'
            ? { id, experienceId: exp.id, provider: 'url', status: 'ready', playbackUrl: body.src, dashUrl: null, posterUrl: body.posterUrl ?? null, durationSeconds: null, width: null, height: null, errorText: null }
            : { id, experienceId: exp.id, provider: 'cloudflare-stream', status: 'pending', playbackUrl: null, dashUrl: null, posterUrl: body.kind === 'import' ? (body.posterUrl ?? null) : null, durationSeconds: null, width: null, height: null, errorText: null }
        exp.media.push(row)
        return { ...row, upload: body.kind === 'upload' ? { url: `https://upload.cf/${id}`, expiresAt: '2026-11-05T13:00:00.000Z' } : null }
      }
      if (method === 'GET' && mediaId === null) return exp.media
      const row = exp.media.find((m: Raw) => m.id === mediaId)
      if (!row) throw new StudioError(404, { message: 'Media not found' })
      if (method === 'GET') return row
      if (method === 'DELETE') {
        if (exp.draft.videos.some((v: Raw) => v.mediaId === mediaId)) {
          throw new StudioError(409, { message: 'The video is used by the draft; remove it from the draft first', code: 'MEDIA_IN_USE', details: { mediaId } })
        }
        exp.media = exp.media.filter((m: Raw) => m.id !== mediaId)
        return { message: 'Media deleted' }
      }
    }
    if (path === `/${exp.id}/catalog` && method === 'GET') return this.catalog
    if (path === `/${exp.id}/revisions` && method === 'GET') return exp.revisions
    if (path === `/${exp.id}` && method === 'GET') {
      if (req.query?.preview === 'draft') return this.previewDocument()
      return this.present(exp)
    }
    if (path === `/${exp.id}` && method === 'DELETE') return { message: 'Experience deleted' }
    if (path === `/${exp.id}/draft` && method === 'PUT') {
      this.requireVersion(req)
      if (body.title !== undefined) exp.title = body.title
      if (body.slotId !== undefined) exp.slotId = body.slotId
      if (body.draft !== undefined) exp.draft = body.draft
      exp.version += 1
      // A draft save answers without revisions.
      return this.present(exp, { revisions: undefined })
    }
    if (path === `/${exp.id}/publish` && method === 'POST') {
      this.requireVersion(req)
      const number = Math.max(0, ...exp.revisions.map((r: Raw) => r.number)) + 1
      exp.revisions = [
        // Each revision keeps the configuration it went out with, as the service's do.
        { number, publishedBy: 'management', publishedAt: '2026-11-05T12:00:00.000Z', videos: exp.draft.videos.length, player: { ...playerOf(exp.draft) }, experiment: experimentOf(exp.draft) },
        ...exp.revisions,
      ]
      exp.publishedRevision = number
      exp.publishedAt = '2026-11-05T12:00:00.000Z'
      exp.etag = `W/"exp-${exp.id}-r${number}"`
      exp.version += 1
      this.frozen.set(number, stateOf(exp))
      return this.present(exp)
    }
    if (path === `/${exp.id}/rollback` && method === 'POST') {
      this.requireVersion(req)
      exp.publishedRevision = body.revision
      exp.version += 1
      return this.present(exp)
    }
    throw new StudioError(404, { message: `No route: ${method} ${path}` })
  }

  /** The draft with its media resolved: what `?preview=draft` answers and `<vio-reel>` reads. */
  previewDocument(): Raw {
    const exp = this.experience
    return {
      schemaVersion: 1,
      id: exp.id,
      revision: null,
      preview: true,
      version: exp.version,
      publishedAt: null,
      campaignId: exp.campaignId,
      sponsorId: exp.sponsorId,
      campaign: { id: exp.campaignId, name: 'Lyko week' },
      title: exp.title,
      binding: { slot: null },
      theme: exp.draft.theme,
      player: playerOf(exp.draft),
      experiment: experimentOf(exp.draft),
      brand: brandOf(exp.draft),
      labels: labelsOf(exp.draft),
      videos: exp.draft.videos.map((v: Raw) => {
        const m = exp.media.find((x: Raw) => x.id === v.mediaId)
        return {
          id: v.id,
          title: v.title,
          ...(v.brand ? { brand: brandOf(v) } : {}),
          media: { mediaId: m.id, provider: m.provider, playbackUrl: m.playbackUrl, dashUrl: null, posterUrl: m.posterUrl, durationSeconds: m.durationSeconds, width: null, height: null },
          products: v.products,
          cues: v.cues,
        }
      }),
    }
  }
}
