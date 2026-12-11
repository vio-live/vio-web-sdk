/**
 * Pure logic of the studio: mapping what the campaigns service answers to the
 * editor's model, normalising the draft that travels in a save, and checking
 * it against the service's limits BEFORE sending it — so the editor hears
 * about a problem next to the field, not from a 400.
 *
 * The limits mirror the service (campaigns micro, `domain/experience.ts`):
 * video ids `^[a-z0-9][a-z0-9_-]{0,63}$` and unique, at most 30 videos, 12
 * products and 60 cues per video, cue times from 0 to a day, product images
 * https, theme tokens `--vio-*` whose values cannot load anything or leave
 * their declaration. The service checks again; this is the fast answer.
 *
 * No DOM, no network.
 */

import type {
  StudioBrand,
  StudioCatalogProduct,
  StudioCue,
  StudioDraft,
  StudioDraftInput,
  StudioExperience,
  StudioLabelKey,
  StudioLabels,
  StudioMedia,
  StudioMediaStatus,
  StudioExperiment,
  StudioExperimentVariant,
  StudioPlayer,
  StudioPlayerMode,
  StudioProductRef,
  StudioRevision,
  StudioVideo,
} from './types.js'

// ── Limits and rules (the service's) ────────────────────────────────────────

export const VIDEO_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/

export const STUDIO_LIMITS = {
  videos: 30,
  products: 12,
  cues: 60,
  /** Characters of the experience title and of a video title. */
  title: 120,
  /** Characters of a brand's name over the video. */
  brandName: 80,
  /** Characters of one of the reel's texts. */
  label: 40,
  themeTokens: 40,
  themeValue: 64,
  url: 2048,
  /** A cue cannot be further than a day into the video. */
  cueSeconds: 86_400,
} as const

export const THEME_NAME_RE = /^--vio-[a-z0-9-]{1,48}$/
/** A style value cannot load anything or leave its declaration. */
const THEME_VALUE_BAD = /[;{}<>\\]|url\s*\(|expression\s*\(|@import|javascript:/i

export const isThemeName = (name: unknown): boolean => THEME_NAME_RE.test(String(name ?? ''))
export const isThemeValue = (value: unknown): boolean => {
  const v = String(value ?? '')
  return v.length <= STUDIO_LIMITS.themeValue && !THEME_VALUE_BAD.test(v)
}

export interface ThemeTokenField {
  name: string
  /** Key of the field's label in the strings table (./i18n.ts → `themeTokens`). */
  key: 'accent' | 'radius' | 'height' | 'cardWidth' | 'serif'
  placeholder: string
}

/** The tokens the editor offers with a text field. Any other token of the draft is kept as it is. */
export const THEME_TOKENS: readonly ThemeTokenField[] = [
  { name: '--vio-color-accent', key: 'accent', placeholder: '#10B981' },
  { name: '--vio-radius-lg', key: 'radius', placeholder: '12px' },
  { name: '--vio-reel-height', key: 'height', placeholder: '70vh' },
  { name: '--vio-reel-card-width', key: 'cardWidth', placeholder: '220px' },
  { name: '--vio-font-serif', key: 'serif', placeholder: 'Georgia, serif' },
]

export function isHttpsUrl(value: unknown): boolean {
  const text = String(value ?? '').trim()
  if (!/^https:\/\/\S+$/i.test(text) || text.length > STUDIO_LIMITS.url) return false
  try {
    const url = new URL(text)
    return url.protocol === 'https:' && !!url.hostname
  } catch {
    return false
  }
}

// ── Mapping ─────────────────────────────────────────────────────────────────

type Raw = Record<string, unknown>
const isRecord = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const textOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

const MEDIA_STATUSES: readonly StudioMediaStatus[] = ['pending', 'ready', 'error']

export function fromMedia(raw: unknown): StudioMedia | null {
  if (!isRecord(raw)) return null
  const status = MEDIA_STATUSES.includes(raw.status as StudioMediaStatus) ? (raw.status as StudioMediaStatus) : 'pending'
  return {
    id: Number(raw.id),
    provider: textOrNull(raw.provider) ?? 'url',
    status,
    playbackUrl: textOrNull(raw.playbackUrl),
    dashUrl: textOrNull(raw.dashUrl),
    posterUrl: textOrNull(raw.posterUrl),
    durationSeconds: numOrNull(raw.durationSeconds),
    width: numOrNull(raw.width),
    height: numOrNull(raw.height),
    errorText: textOrNull(raw.errorText),
    createdAt: textOrNull(raw.createdAt),
  }
}

/** The reel's texts, in the order the editor lists them. */
export const LABEL_KEYS: readonly StudioLabelKey[] = ['products', 'cue', 'sale', 'freeShipping']

/** What the player says when the reel says nothing (`<vio-reel>`'s own, Norwegian): the editor shows them as what an empty field means. */
export const PLAYER_TEXTS: Readonly<Record<StudioLabelKey, string>> = {
  products: 'Direkte kjøp',
  cue: 'I videoen nå',
  sale: 'Salg',
  freeShipping: 'Gratis frakt',
}

/** A brand as the service sends it: what it does not say is null. */
export function fromBrand(raw: unknown): StudioBrand {
  const b = isRecord(raw) ? raw : {}
  return { name: textOrNull(b.name), logoUrl: textOrNull(b.logoUrl) }
}

/** The brand of a video: null when it says neither a name nor an avatar. */
const fromVideoBrand = (raw: unknown): StudioBrand | null => {
  const brand = fromBrand(raw)
  return brand.name === null && brand.logoUrl === null ? null : brand
}

/** The texts as the service sends them: null = the player's own, '' = not shown. */
export function fromLabels(raw: unknown): StudioLabels {
  const l = isRecord(raw) ? raw : {}
  const one = (value: unknown): string | null => (typeof value === 'string' ? value : null)
  return { products: one(l.products), cue: one(l.cue), sale: one(l.sale), freeShipping: one(l.freeShipping) }
}

function fromVideo(raw: unknown): StudioVideo {
  const v = isRecord(raw) ? raw : {}
  return {
    id: v.id == null ? '' : String(v.id),
    title: typeof v.title === 'string' ? v.title : '',
    brand: fromVideoBrand(v.brand),
    mediaId: numOrNull(v.mediaId),
    products: list(v.products)
      .filter(isRecord)
      .map((p): StudioProductRef => {
        const focal = isRecord(p.focal) ? p.focal : null
        const x = focal ? Number(focal.x) : NaN
        const y = focal ? Number(focal.y) : NaN
        return {
          productId: Number(p.productId),
          imageOverrideUrl: textOrNull(p.imageOverrideUrl),
          focal: Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null,
        }
      }),
    cues: list(v.cues)
      .filter(isRecord)
      .map((c): StudioCue => ({ productId: Number(c.productId), at: Number(c.at) || 0 })),
  }
}

/** The draft as the service sends it, with its lists guaranteed. */
export function fromDraft(raw: unknown): StudioDraft {
  const d = isRecord(raw) ? raw : {}
  const theme: Record<string, string> = {}
  if (isRecord(d.theme)) for (const [k, v] of Object.entries(d.theme)) theme[k] = String(v ?? '')
  const experiment = fromExperiment(d.experiment)
  return {
    schemaVersion: typeof d.schemaVersion === 'number' ? d.schemaVersion : 1,
    theme,
    player: fromPlayer(d.player),
    // Only a draft that runs a test carries one.
    ...(experiment ? { experiment } : {}),
    brand: fromBrand(d.brand),
    labels: fromLabels(d.labels),
    videos: list(d.videos).map(fromVideo),
  }
}

/**
 * Only an explicit `false` turns full screen off, and only `view` moves its
 * opening to when the reader gets to the reel: a draft that does not say is
 * the default — full screen, opened when the page loads.
 */
export function fromPlayer(raw: unknown): StudioPlayer {
  const given = isRecord(raw) ? raw : {}
  return {
    fullscreen: given.fullscreen !== false,
    opens: given.opens === 'view' ? 'view' : 'load',
    // The first-time hints are on unless they are turned off: only that is said.
    ...(given.hints === false ? { hints: false } : {}),
  }
}

/** The one choice the editor shows for a player, and back. */
export const playerMode = (player: StudioPlayer): StudioPlayerMode => (player.fullscreen ? player.opens : 'off')
export const playerOfMode = (mode: StudioPlayerMode): StudioPlayer =>
  mode === 'off' ? { fullscreen: false, opens: 'load' } : { fullscreen: true, opens: mode }

// ── The A/B test of the player ──────────────────────────────────────────────

/** An `experiment` as the service sends it; null when there is none (or it is not one). */
export function fromExperiment(raw: unknown): StudioExperiment | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !Array.isArray(raw.variants)) return null
  return {
    id: raw.id,
    variants: raw.variants.filter(isRecord).map(
      (v): StudioExperimentVariant => ({ id: String(v.id ?? ''), weight: Number(v.weight) || 0, player: fromPlayer(v.player) }),
    ),
  }
}

/** What each half of a new test gets until the editor says otherwise: A the full screen opened on load, B the reel in the article. */
export const EXPERIMENT_DEFAULT_MODES: readonly [StudioPlayerMode, StudioPlayerMode] = ['load', 'off']

/**
 * An id for a NEW test: `ab-<date>-<six random characters>` (`ab-20261210-k3f9x2`).
 * Lowercase letters, digits and hyphens, well within the service's 40 — and
 * within what the analytics keep (`[A-Za-z0-9._:-]`, 64).
 */
export function newExperimentId(now: Date = new Date(), random: () => number = Math.random): string {
  const day = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`
  let tail = ''
  for (let i = 0; i < 6; i++) tail += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.min(35, Math.max(0, Math.floor(random() * 36)))]
  return `ab-${day}-${tail}`
}

/** What the two halves of a test get, as the editor shows them; `null` for a test that is not two halves. */
export function experimentModes(experiment: StudioExperiment | null | undefined): [StudioPlayerMode, StudioPlayerMode] | null {
  const [a, b] = experiment?.variants ?? []
  return a && b && experiment!.variants.length === 2 ? [playerMode(a.player), playerMode(b.player)] : null
}

/**
 * The test for those two halves, split 50/50. While they are what the SAVED
 * test has, it is that test — same id: going back to it is no change. As soon
 * as a half gets something else it is another test, with a new id: the
 * results of two different comparisons never end up under one.
 */
export function experimentFor(
  a: StudioPlayerMode,
  b: StudioPlayerMode,
  saved: StudioExperiment | null | undefined,
  newId: () => string = newExperimentId,
): StudioExperiment {
  const savedModes = experimentModes(saved)
  if (saved && savedModes && savedModes[0] === a && savedModes[1] === b) return JSON.parse(JSON.stringify(saved)) as StudioExperiment
  return {
    id: newId(),
    variants: [
      { id: 'a', weight: 50, player: playerOfMode(a) },
      { id: 'b', weight: 50, player: playerOfMode(b) },
    ],
  }
}

export function fromRevision(raw: unknown): StudioRevision {
  const r = isRecord(raw) ? raw : {}
  const experiment = fromExperiment(r.experiment)
  return {
    number: Number(r.number),
    publishedBy: textOrNull(r.publishedBy),
    publishedAt: textOrNull(r.publishedAt),
    videos: numOrNull(r.videos),
    player: isRecord(r.player) ? fromPlayer(r.player) : null,
    // Only a revision that went out with a test says one.
    ...(experiment ? { experiment } : {}),
    document: r.document ?? null,
  }
}

/** Newest first; same date, by id (a stable order between reloads). */
export const byExperienceNewest = (a: Pick<StudioExperience, 'id' | 'createdAt'>, b: Pick<StudioExperience, 'id' | 'createdAt'>): number =>
  (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0) || (b.id ?? 0) - (a.id ?? 0)

export const byRevisionNewest = (a: Pick<StudioRevision, 'number'>, b: Pick<StudioRevision, 'number'>): number =>
  (b.number ?? 0) - (a.number ?? 0)

/** An answer of the experiences routes → the editor's model. null when it is not one. */
export function fromExperience(raw: unknown): StudioExperience | null {
  if (!isRecord(raw)) return null
  const draft = fromDraft(raw.draft)
  const slot = isRecord(raw.slot) && numOrNull(raw.slot.id) !== null ? { id: Number(raw.slot.id), name: String(raw.slot.name ?? '') } : null
  return {
    id: Number(raw.id),
    surfaceId: numOrNull(raw.surfaceId),
    campaignId: numOrNull(raw.campaignId),
    sponsorId: numOrNull(raw.sponsorId),
    slotId: numOrNull(raw.slotId),
    slot,
    title: typeof raw.title === 'string' ? raw.title : '',
    version: numOrNull(raw.version) ?? 0,
    publishedRevision: numOrNull(raw.publishedRevision),
    publishedAt: textOrNull(raw.publishedAt),
    etag: textOrNull(raw.etag),
    unpublishedChanges: typeof raw.unpublishedChanges === 'boolean' ? raw.unpublishedChanges : null,
    videoCount: draft.videos.length,
    mediaCount: list(raw.media).length,
    draft,
    media: list(raw.media)
      .map(fromMedia)
      .filter((m): m is StudioMedia => m !== null),
    revisions: Array.isArray(raw.revisions) ? raw.revisions.map(fromRevision).sort(byRevisionNewest) : null,
    createdAt: textOrNull(raw.createdAt),
    updatedAt: textOrNull(raw.updatedAt),
  }
}

/** A product of `GET /:id/catalog`. null when it has no usable id. */
export function fromCatalogProduct(raw: unknown): StudioCatalogProduct | null {
  if (!isRecord(raw)) return null
  const id = Number(raw.id)
  if (!Number.isInteger(id) || id <= 0) return null
  return {
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : `#${id}`,
    sku: textOrNull(raw.sku),
    imageUrl: textOrNull(raw.imageUrl),
    price: numOrNull(raw.price),
    currency: typeof raw.currency === 'string' ? raw.currency : '',
  }
}

/** The catalogue products that match what the editor typed: every word, in the name or the sku. */
export function searchCatalog(products: readonly StudioCatalogProduct[], query: string): StudioCatalogProduct[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return [...products]
  return products.filter((p) => {
    const hay = `${fold(p.name)} ${fold(p.sku ?? '')} ${p.id}`
    return words.every((w) => hay.includes(w))
  })
}

/** Lowercase without accents, so «ete» finds «Été». */
function fold(text: string): string {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
}

// ── The draft: normalise and check ──────────────────────────────────────────

const clamp01 = (n: unknown): number => Math.min(1, Math.max(0, Number(n) || 0))

/** A video id from its title, unique among `taken`: "Look 1" → "look-1". */
export function slugifyVideoId(title: unknown, taken: readonly string[] = []): string {
  let base = fold(String(title ?? ''))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 64)
    .replace(/[-_]+$/g, '')
  if (!base || !VIDEO_ID_RE.test(base)) base = 'video'
  const used = new Set(taken)
  if (!used.has(base)) return base
  for (let n = 2; ; n += 1) {
    const candidate = `${base.slice(0, 64 - String(n).length - 1)}-${n}`
    if (!used.has(candidate)) return candidate
  }
}

/** «Video 3» (or nothing) = the title the editor gave by default. */
export const isDefaultVideoTitle = (title: unknown): boolean => {
  const t = String(title ?? '').trim()
  return !t || /^Video \d+$/.test(t)
}

/** «look_otono-final.mp4» → «look otono final»: a readable title for an uploaded video. */
export const titleFromFileName = (name: unknown): string =>
  String(name ?? '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, STUDIO_LIMITS.title)

/** What travels in a save: no UI fields, numbers as numbers, cues by time. */
export function normalizeDraft(draft: Partial<StudioDraftInput> | null | undefined): StudioDraft {
  const theme: Record<string, string> = {}
  for (const [name, value] of Object.entries(draft?.theme ?? {})) {
    const v = String(value ?? '').trim()
    if (v) theme[String(name).trim()] = v
  }
  const brandOf = (raw: Partial<StudioBrand> | null | undefined): StudioBrand => ({
    name: String(raw?.name ?? '').trim() || null,
    logoUrl: String(raw?.logoUrl ?? '').trim() || null,
  })
  const labels = { products: null, cue: null, sale: null, freeShipping: null } as StudioLabels
  // An empty text is kept: it is «do not show it», not «the player's own».
  for (const key of LABEL_KEYS) {
    const value = draft?.labels?.[key]
    labels[key] = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : null
  }
  const test = fromExperiment(draft?.experiment)
  const experiment = test && { id: test.id.trim(), variants: test.variants.map((v) => ({ ...v, id: v.id.trim() })) }
  return {
    schemaVersion: 1,
    theme,
    player: fromPlayer(draft?.player),
    // A draft without a test says nothing of one: the service reads that as none.
    ...(experiment ? { experiment } : {}),
    brand: brandOf(draft?.brand),
    labels,
    videos: (draft?.videos ?? []).map((v) => ({
      id: String(v.id ?? '').trim(),
      title: String(v.title ?? '').trim(),
      brand: ((brand) => (brand.name === null && brand.logoUrl === null ? null : brand))(brandOf(v.brand)),
      mediaId: v.mediaId == null || (v.mediaId as unknown) === '' ? null : Number(v.mediaId),
      products: (v.products ?? []).map((p) => ({
        productId: Number(p.productId),
        imageOverrideUrl: String(p.imageOverrideUrl ?? '').trim() || null,
        focal: p.focal ? { x: clamp01(p.focal.x), y: clamp01(p.focal.y) } : null,
      })),
      cues: (v.cues ?? [])
        .map((c) => ({ productId: Number(c.productId), at: Math.max(0, Number(c.at) || 0) }))
        .sort((a, b) => a.at - b.at),
    })),
  }
}

export type DraftErrorCode =
  | 'videos_max'
  | 'video_id'
  | 'video_id_duplicate'
  | 'title_long'
  | 'brand_name_long'
  | 'label_long'
  | 'products_max'
  | 'product_invalid'
  | 'product_duplicate'
  | 'image_https'
  | 'focal_range'
  | 'cues_max'
  | 'cue_time'
  | 'cue_product'
  | 'theme_max'
  | 'theme_name'
  | 'theme_value'

export interface DraftError {
  /** Where: `videos[2].id`, `videos[0].products[1].imageOverrideUrl`, `theme.--vio-x`. */
  path: string
  /** What, for a translated message (./i18n.ts → `validation`). */
  code: DraftErrorCode
  /** The message in English. */
  message: string
  /** The video id a `video_id_duplicate` is about. */
  id?: string
}

/**
 * What is wrong with the draft, against the service's limits. Empty = it can
 * be sent. `path` has the form of the `details.path` of the service's 400
 * `INVALID_EXPERIENCE`, without its `draft.` prefix (see `localErrorPath`).
 */
export function draftErrors(draft: Partial<StudioDraft> | null | undefined): DraftError[] {
  const errors: DraftError[] = []
  const push = (path: string, code: DraftErrorCode, message: string, extra: Partial<DraftError> = {}) =>
    errors.push({ path, code, message, ...extra })
  const brandErrors = (brand: Partial<StudioBrand> | null | undefined, at: string): void => {
    if (String(brand?.name ?? '').trim().length > STUDIO_LIMITS.brandName) {
      push(`${at}.name`, 'brand_name_long', `Keep the name under ${STUDIO_LIMITS.brandName} characters.`)
    }
    const logo = String(brand?.logoUrl ?? '').trim()
    if (logo && !isHttpsUrl(logo)) push(`${at}.logoUrl`, 'image_https', 'The image must be an https URL.')
  }
  brandErrors(draft?.brand, 'brand')
  for (const key of LABEL_KEYS) {
    if (String(draft?.labels?.[key] ?? '').trim().length > STUDIO_LIMITS.label) {
      push(`labels.${key}`, 'label_long', `Keep the text under ${STUDIO_LIMITS.label} characters.`)
    }
  }
  const videos = draft?.videos ?? []
  if (videos.length > STUDIO_LIMITS.videos) push('videos', 'videos_max', `At most ${STUDIO_LIMITS.videos} videos.`)
  const ids = new Set<string>()
  videos.forEach((v, i) => {
    const at = `videos[${i}]`
    const id = String(v.id ?? '').trim()
    if (!VIDEO_ID_RE.test(id)) {
      push(`${at}.id`, 'video_id', 'Use lowercase letters, digits, "-" or "_" (max 64), starting with a letter or digit.')
    } else if (ids.has(id)) {
      push(`${at}.id`, 'video_id_duplicate', `Another video already uses the id "${id}".`, { id })
    }
    ids.add(id)
    if (String(v.title ?? '').trim().length > STUDIO_LIMITS.title) {
      push(`${at}.title`, 'title_long', `Keep the title under ${STUDIO_LIMITS.title} characters.`)
    }
    brandErrors(v.brand, `${at}.brand`)
    const products = v.products ?? []
    if (products.length > STUDIO_LIMITS.products) push(`${at}.products`, 'products_max', `At most ${STUDIO_LIMITS.products} products per video.`)
    const seen = new Set<number>()
    products.forEach((p, j) => {
      const pid = Number(p.productId)
      if (!Number.isInteger(pid) || pid <= 0) push(`${at}.products[${j}].productId`, 'product_invalid', 'Invalid product.')
      else if (seen.has(pid)) push(`${at}.products[${j}].productId`, 'product_duplicate', 'The same product is listed twice.')
      seen.add(pid)
      const url = String(p.imageOverrideUrl ?? '').trim()
      if (url && !isHttpsUrl(url)) push(`${at}.products[${j}].imageOverrideUrl`, 'image_https', 'The image must be an https URL.')
      if (p.focal && (!(Number(p.focal.x) >= 0 && Number(p.focal.x) <= 1) || !(Number(p.focal.y) >= 0 && Number(p.focal.y) <= 1))) {
        push(`${at}.products[${j}].focal`, 'focal_range', 'The focal point goes from 0 to 1.')
      }
    })
    const cues = v.cues ?? []
    if (cues.length > STUDIO_LIMITS.cues) push(`${at}.cues`, 'cues_max', `At most ${STUDIO_LIMITS.cues} cues per video.`)
    cues.forEach((c, j) => {
      const t = Number(c.at)
      if (!Number.isFinite(t) || t < 0 || t > STUDIO_LIMITS.cueSeconds) {
        push(`${at}.cues[${j}].at`, 'cue_time', 'The cue time must be 0 or more seconds.')
      }
      if (!seen.has(Number(c.productId))) {
        push(`${at}.cues[${j}].productId`, 'cue_product', 'The cue points to a product that is not in this video.')
      }
    })
  })
  const theme = Object.entries(draft?.theme ?? {})
  if (theme.length > STUDIO_LIMITS.themeTokens) push('theme', 'theme_max', `At most ${STUDIO_LIMITS.themeTokens} theme tokens.`)
  for (const [name, value] of theme) {
    if (!isThemeName(name)) push(`theme.${name}`, 'theme_name', 'Theme tokens start with "--vio-".')
    else if (!isThemeValue(value)) push(`theme.${name}`, 'theme_value', 'The value cannot contain ";", "{", "}" or "url(".')
  }
  return errors
}

/** What is wrong with the experience title; null = fine. */
export function titleError(title: unknown): 'title_required' | 'title_long' | null {
  const t = String(title ?? '').trim()
  if (!t) return 'title_required'
  return t.length > STUDIO_LIMITS.title ? 'title_long' : null
}

/**
 * The `details.path` of the service's `INVALID_EXPERIENCE` as the editor
 * names its fields: `draft.videos[0].id` → `videos[0].id`,
 * `draft.theme.--vio-x` → `theme.--vio-x`.
 */
export function localErrorPath(path: unknown): string | null {
  if (typeof path !== 'string' || !path) return null
  if (path === 'draft') return ''
  return path.startsWith('draft.') ? path.slice('draft.'.length) : path
}

/**
 * Whether an error at `errorPath` is about the field at `fieldPath`: the
 * field itself or a part of it (`….focal.x` is about `….focal`). An entry of
 * a list is its own field, so `videos[0].products[1].…` is NOT about
 * `videos[0].products`.
 */
export const errorAt = (errorPath: string, fieldPath: string): boolean =>
  errorPath === fieldPath || errorPath.startsWith(`${fieldPath}.`)

// ── Helpers of the view ─────────────────────────────────────────────────────

/** m:ss (with tenths when there are): 65 → "1:05", 4.5 → "0:04.5". */
export function cueTime(seconds: unknown): string {
  const s = Math.max(0, Number(seconds) || 0)
  let m = Math.floor(s / 60)
  const rest = s - m * 60
  let whole = Math.floor(rest)
  let tenth = Math.round((rest - whole) * 10)
  if (tenth === 10) {
    tenth = 0
    whole += 1
    if (whole === 60) {
      whole = 0
      m += 1
    }
  }
  return `${m}:${String(whole).padStart(2, '0')}${tenth ? `.${tenth}` : ''}`
}

/** The product of the last cue at or before `currentTime`; null before the first. */
export function activeCueProductId(cues: readonly StudioCue[] | null | undefined, currentTime: unknown): number | null {
  const t = Number(currentTime) || 0
  let active: number | null = null
  for (const c of [...(cues ?? [])].sort((a, b) => a.at - b.at)) {
    if (Number(c.at) <= t) active = c.productId
    else break
  }
  return active
}

/** Does another video of the draft use this media? (removing a video offers to delete its file only when not). */
export const mediaUsedElsewhere = (
  videos: ReadonlyArray<Pick<StudioVideo, 'mediaId'>> | null | undefined,
  mediaId: unknown,
  except?: Pick<StudioVideo, 'mediaId'> | null,
): boolean => (videos ?? []).some((v) => v !== except && v.mediaId != null && Number(v.mediaId) === Number(mediaId))

/**
 * The media the published revisions play (`document.videos[].media.mediaId`,
 * as `GET /:id/revisions` brings them). Readers get the live one, and any of
 * them can be restored: their files must outlive the draft that dropped them.
 */
export function revisionMediaIds(revisions: ReadonlyArray<Pick<StudioRevision, 'document'>> | null | undefined): Set<number> {
  const ids = new Set<number>()
  for (const revision of revisions ?? []) {
    const document = isRecord(revision.document) ? revision.document : {}
    for (const video of list(document.videos)) {
      const id = isRecord(video) && isRecord(video.media) ? Number(video.media.mediaId) : NaN
      if (Number.isInteger(id) && id > 0) ids.add(id)
    }
  }
  return ids
}

/** Which reading of a media wins when two are known: the one further along. */
const MEDIA_RANK: Record<StudioMediaStatus, number> = { pending: 0, error: 1, ready: 2 }
export function furtherMedia(a: StudioMedia | null | undefined, b: StudioMedia | null | undefined): StudioMedia | null {
  if (!a || !b) return a ?? b ?? null
  return (MEDIA_RANK[a.status] ?? 0) >= (MEDIA_RANK[b.status] ?? 0) ? a : b
}

/** A price as the reader's language writes it; null when there is none. */
export function priceLabel(price: number | null | undefined, currency: string | null | undefined, locale = 'en'): string | null {
  if (price === null || price === undefined || !Number.isFinite(price)) return null
  try {
    if (currency) return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(price)
  } catch {
    /* an unknown currency code: the plain number below */
  }
  return `${price}${currency ? ` ${currency}` : ''}`
}
