/**
 * Managed shoppable-video experiences — what `<vio-reel>` reads
 * (`GET /v2/experiences/:id`, ADR-0042 of the handbook).
 *
 * The experience lives in Vio: ordered videos, each with its media (HLS from
 * Cloudflare Stream or a plain file), its products and its cues («this
 * product is on screen from second N»). The page only names it
 * (`experience-id`); Vio decides what it shows. Everything here is pure —
 * the element does the DOM.
 *
 * Rules the element relies on (ADR-0042 points 6–8):
 *   - a revision is never swapped mid-interaction: a newer one takes the
 *     place of the stored one only while the reader has not touched the reel
 *     and its video has barely started; otherwise it is stored for the next
 *     mount;
 *   - an experience the service says is gone (404) is forgotten: it is not
 *     the network failing;
 *   - the last good revision is kept per experience and used when the
 *     network fails;
 *   - an experience of another campaign than the page's is NOT shown — never
 *     products of another campaign as a fallback, never a default sponsor.
 */

/* localStorage that may be missing, blocked or full (Safari private mode, a
   locked-down kiosk): read and write never throw into the element. */
function safeStorageGet(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}
function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
  } catch {
    /* quota or blocked: the reel just has no offline copy */
  }
}
function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

export const EXPERIENCE_SCHEMA_VERSION = 1

export interface ExperienceMedia {
  mediaId: number
  provider: 'cloudflare-stream' | 'url' | string
  /** HLS manifest (`.m3u8`) or the file itself. */
  playbackUrl: string
  dashUrl: string | null
  posterUrl: string | null
  durationSeconds: number | null
  width: number | null
  height: number | null
}

export interface ExperienceFocal {
  x: number
  y: number
}

export interface ExperienceProduct {
  productId: number
  /** Image the editor chose over the catalogue's; null = the catalogue's. */
  imageOverrideUrl: string | null
  focal: ExperienceFocal | null
}

export interface ExperienceCue {
  productId: number
  /** Seconds from the start of the video. */
  at: number
}

/**
 * Whose reel it is, as the reader sees it over the video: a name and an
 * avatar. What is not said (`null`) is the brand's own in Vio — its profile,
 * which reaches the reel with the bootstrap, so a change there needs no
 * publish. What is said here takes its place: for the whole reel, or for one
 * of its videos when that one is of another brand (a shop that sells several).
 */
export interface ExperienceBrand {
  name: string | null
  /** The avatar's image (https). */
  logoUrl: string | null
}

/**
 * The reel's texts that are decided in Vio, per reel, and published with it.
 * `null` = the reel's own (its attribute on the page, else Norwegian);
 * `''` = not shown.
 */
export interface ExperienceLabels {
  /** Over the product cards («Direkte kjøp»). */
  products: string | null
  /** On the card of the product the current second names («I videoen nå»). */
  cue: string | null
  /** The ribbon of a lowered price («Salg»); a text too long for it is a tag, where `{percent}` becomes the discount. */
  sale: string | null
  /** The tag of a free delivery («Gratis frakt»). */
  freeShipping: string | null
}

/** The longest name and label the reel takes (the service's own limits). */
export const EXPERIENCE_BRAND_NAME_MAX = 80
export const EXPERIENCE_LABEL_MAX = 40

export interface ExperienceVideo {
  /** Stable id (`video_id` in analytics). */
  id: string
  title: string | null
  /** This video's brand, when it is not the reel's; `null` = the reel's. */
  brand: ExperienceBrand | null
  media: ExperienceMedia
  products: ExperienceProduct[]
  cues: ExperienceCue[]
}

/**
 * How the player behaves. Decided in Vio, per experience and published with
 * it (ADR-0054) — not on the page: a publisher's code is not touched to try
 * another configuration, and each revision carries the one it was read with.
 */
export interface ExperiencePlayer {
  /**
   * The reel can cover the whole screen, its videos a feed. Off: it stays in
   * the article, its videos one below the other.
   */
  fullscreen: boolean
  /**
   * With `fullscreen` on, when the reel covers the screen by itself:
   *   - `load`: as soon as the page has it — the reel comes first, the
   *     article is under it;
   *   - `view`: when the reader gets to it in the article.
   * Once per visit to the page either way: closed, it stays in the article
   * and its button opens it again.
   */
  opens: ExperienceOpens
  /**
   * The first-time hints: the finger that shows a reader, once, how to swipe
   * to the next video, move through the products and open one. Absent or
   * `true` = shown; `false` = none. Decided in Vio like the rest (the
   * editor's «First-time hints»). Only `false` is ever carried: a player that
   * says nothing has them.
   */
  hints?: boolean
  /**
   * The gift's product under «Kjøp nå og få gave» over the video — its photo,
   * its name, its price struck and «Gratis» — when Commerce names the product
   * a code of the campaign gives (`CampaignOffer.giftProductId`). Absent or
   * `true` = shown; `false` = the label alone, as before (Angelo, 2026-12-12:
   * «que lo podamos activar o desactivar»). Only `false` is ever carried.
   */
  giftProduct?: boolean
}

export type ExperienceOpens = 'load' | 'view'

/** What a document that does not say reads as. */
export const DEFAULT_PLAYER: ExperiencePlayer = { fullscreen: true, opens: 'load' }

/** A `player` as it came (a document, a draft, a page's own object) → a complete one. */
export function readPlayer(raw: unknown): ExperiencePlayer {
  const given = isRecord(raw) ? raw : {}
  return {
    // Only an explicit `false` turns it off.
    fullscreen: given.fullscreen !== false,
    opens: given.opens === 'view' ? 'view' : DEFAULT_PLAYER.opens,
    // The same for the first-time hints — and nothing else is said of them.
    ...(given.hints === false ? { hints: false as const } : {}),
    // And for the gift's product over the video.
    ...(given.giftProduct === false ? { giftProduct: false as const } : {}),
  }
}

/**
 * Whether a reel shows the gift's product under its gift label
 * (`ExperiencePlayer.giftProduct`): only an explicit `false` turns it off.
 * Read from the document as it comes, whatever its type says.
 */
export function reelShowsGiftProduct(doc: unknown): boolean {
  if (!isRecord(doc)) return true
  const player = doc.player
  return !isRecord(player) || player.giftProduct !== false
}

/** One half of an A/B test: its share of the readers (`weight`, of the sum of both) and the `player` they get instead of the document's. */
export interface ExperienceExperimentVariant {
  id: string
  weight: number
  player: ExperiencePlayer
}

/**
 * An A/B test of the player, decided in Vio and published with the experience
 * like the rest of its configuration: every reader is split between its
 * variants (`./experiment.ts` chooses, once per browser and test) and every
 * event the reel sends for them says which test and which half
 * (`experiment_id` / `variant_id`). The id is new for every test, so the
 * numbers of two tests never mix.
 */
export interface ExperienceExperiment {
  id: string
  variants: ExperienceExperimentVariant[]
}

/** A test's id (`[a-z0-9-]`, 40 at most) and a variant's (16 at most): both fit the wire's `experiment_id` / `variant_id`. */
const EXPERIMENT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const EXPERIMENT_VARIANT_ID = /^[a-z0-9][a-z0-9-]{0,15}$/

/**
 * An `experiment` as it came → a whole one, or `null`: no test. A test that
 * is not whole — no id, fewer than two variants, a repeated variant, a weight
 * that is no positive number — is no test at all, and every reader gets the
 * document's own `player`: half a test would count readers it did not split.
 */
export function readExperiment(raw: unknown): ExperienceExperiment | null {
  if (!isRecord(raw) || !Array.isArray(raw.variants)) return null
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!EXPERIMENT_ID.test(id)) return null
  const variants: ExperienceExperimentVariant[] = []
  for (const item of raw.variants) {
    if (!isRecord(item)) return null
    const variantId = typeof item.id === 'string' ? item.id.trim() : ''
    const weight = item.weight
    if (!EXPERIMENT_VARIANT_ID.test(variantId) || variants.some((v) => v.id === variantId)) return null
    if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0) return null
    variants.push({ id: variantId, weight, player: readPlayer(item.player) })
  }
  return variants.length >= 2 ? { id, variants } : null
}

/** An https address, as it came; anything else is no image. */
function httpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value || value.length > 2048) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname ? value : null
  } catch {
    return null
  }
}

/** A `brand` as it came → a complete one: a name (trimmed, cut to its limit) and an https avatar, each `null` when not said. */
export function readBrand(raw: unknown): ExperienceBrand {
  const given = isRecord(raw) ? raw : {}
  const name = typeof given.name === 'string' ? given.name.trim().slice(0, EXPERIENCE_BRAND_NAME_MAX) : ''
  return { name: name || null, logoUrl: httpsUrl(given.logoUrl) }
}

/** One of the reel's texts as it came: a string is kept (trimmed, one line, cut to its limit — `''` means «not shown»), anything else is `null`. */
function readLabel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, EXPERIENCE_LABEL_MAX)
}

/** `labels` as they came → complete ones. */
export function readLabels(raw: unknown): ExperienceLabels {
  const given = isRecord(raw) ? raw : {}
  return {
    products: readLabel(given.products),
    cue: readLabel(given.cue),
    sale: readLabel(given.sale),
    freeShipping: readLabel(given.freeShipping),
  }
}

/** Who a video is shown as, and what its image is: one made for a round mark (`avatar`, it fills it) or the brand's wide logo (`logo`, shown whole). */
export interface ExperienceBrandShown extends ExperienceBrand {
  logoKind: 'avatar' | 'logo' | null
}

/**
 * Who a video is shown as: what the video says, else what the reel says, else
 * the brand in Vio (`sponsor`). A level that gives a name and no avatar is
 * another brand without an image — the avatar of the level below is not put
 * next to its name.
 */
export function brandShown(
  doc: { brand?: ExperienceBrand | null },
  video: { brand?: ExperienceBrand | null } | null | undefined,
  sponsor: { name?: string | null; logoUrl?: string | null; avatarUrl?: string | null } | null | undefined,
): ExperienceBrandShown {
  const own = (value: string | null | undefined): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)
  const sponsorAvatar = own(sponsor?.avatarUrl)
  const levels: ExperienceBrandShown[] = [
    { name: own(video?.brand?.name), logoUrl: own(video?.brand?.logoUrl), logoKind: 'avatar' },
    { name: own(doc.brand?.name), logoUrl: own(doc.brand?.logoUrl), logoKind: 'avatar' },
    // The brand's avatar is made for a round mark; its logo is the next best.
    { name: own(sponsor?.name), logoUrl: sponsorAvatar ?? own(sponsor?.logoUrl), logoKind: sponsorAvatar ? 'avatar' : 'logo' },
  ]
  const shown: ExperienceBrandShown = { name: null, logoUrl: null, logoKind: null }
  let named = false
  for (const level of levels) {
    if (shown.logoUrl === null && !named && level.logoUrl !== null) {
      shown.logoUrl = level.logoUrl
      shown.logoKind = level.logoKind
    }
    if (shown.name === null) shown.name = level.name
    if (level.name !== null) named = true
  }
  return shown
}

/**
 * The text of the sale tag for a price lowered from `before` to `price`:
 * `{percent}` in it becomes the discount in whole per cent («−{percent} %» →
 * «−25 %»). `''` when the text is empty, or when it asks for a per cent that
 * rounds to nothing.
 */
/**
 * What stands in the round mark of a brand that has no image: the first
 * letter of its first two words («Vendela Kirsebom» → «VK»), or the first
 * two letters of a one-word name («Faves» → «Fa»).
 */
export function brandInitials(name: string | null | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  const first = (word: string, n: number) => Array.from(word).slice(0, n).join('')
  return words.length === 1 ? first(words[0]!, 2) : first(words[0]!, 1) + first(words[1]!, 1)
}

/**
 * A product's name for a place that already says its brand: «Nude Beauty Shaping Brow Gel» under «NUDE BEAUTY» reads
 * «Shaping Brow Gel». The brand comes off the start only, as whole words, whatever its case, accents or spacing; a
 * name that is nothing but the brand stays as it is.
 */
export function titleWithoutBrand(title: string | null | undefined, brand: string | null | undefined): string {
  const fold = (text: string) => text.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()
  const name = (title ?? '').trim()
  const want = fold((brand ?? '').trim()).replace(/\s+/g, ' ')
  if (!name || !want) return name
  const chars = Array.from(name)
  let seen = ''
  let end = -1
  for (let i = 0; i < chars.length && end < 0; i++) {
    const char = chars[i]!
    if (/\s/.test(char)) {
      if (!seen.endsWith(' ')) seen += ' '
    } else seen += fold(char)
    if (!want.startsWith(seen)) return name
    if (seen === want) end = i + 1
  }
  if (end < 0) return name
  const rest = chars.slice(end).join('')
  // «Nude» does not come off «Nudestix»: the brand ends where a word ends.
  const gap = /^[\s\-–—:|,·/]+/u
  if (rest && !gap.test(rest)) return name
  const left = rest.replace(gap, '')
  if (!left) return name
  const first = Array.from(left)[0]!
  return first.toLocaleUpperCase() + left.slice(first.length)
}

export function saleTagText(template: string | null | undefined, price: number, before: number): string {
  const label = (template ?? '').trim()
  if (!label || !label.includes('{percent}')) return label
  const percent = before > 0 && price >= 0 && before > price ? Math.round(((before - price) / before) * 100) : 0
  return percent > 0 ? label.split('{percent}').join(String(percent)) : ''
}

/** The most characters a card's ribbon holds: the band is cut where it meets the card's two edges. */
export const SALE_RIBBON_MAX = 8

/**
 * The word on the ribbon of a card whose price is lowered: the sale label
 * without its `{percent}` and the signs around it — how much lower is said
 * over the video, not on the card —, «Salg» when nothing else is left. `''`
 * for no label (the reel says none) and for one too long for a ribbon: that
 * one stays a tag under the price (`saleTagText`).
 */
export function saleRibbonText(template: string | null | undefined): string {
  const label = (template ?? '').trim()
  if (!label) return ''
  let word = label
  if (label.includes('{percent}')) {
    word = label
      .replace(/[\s\-−–—+(]*\{percent\}[\s%)]*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (!/[\p{L}\p{N}]/u.test(word)) word = 'Salg'
  }
  return word.length <= SALE_RIBBON_MAX ? word : ''
}

/** `GET /v2/experiences/:id` — the published revision (or a preview, `revision: null`). */
export interface Experience {
  schemaVersion: number
  id: number
  revision: number | null
  publishedAt: string | null
  campaignId: number
  sponsorId: number
  campaign?: { id: number; name: string } | null
  title: string
  binding: { slot: string | null }
  /** `--vio-*` tokens the reel applies on itself. */
  theme: Record<string, string>
  /** A document that does not say reads as the default: full screen, opened when the page loads. */
  player: ExperiencePlayer
  /** The A/B test of the player this revision runs; `null` (or not said) = none, every reader gets `player`. */
  experiment?: ExperienceExperiment | null
  /** Who the reel is shown as, when not the brand's own name and avatar in Vio. */
  brand: ExperienceBrand
  /** The reel's texts decided in Vio. */
  labels: ExperienceLabels
  videos: ExperienceVideo[]
  /** Only on a preview of the draft (editors). */
  preview?: boolean
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const positiveInt = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && Number.isInteger(n) && n > 0 ? n : null
}

/**
 * Reads what the API (or the cache) answered and keeps only what the reel
 * can play: a video without a playable `playbackUrl` is dropped, a product
 * without an id is dropped, a cue that names no product of its video is
 * dropped. `null` when it is not an experience at all (another schema
 * version, no id, no campaign): the element then renders nothing.
 */
export function parseExperience(raw: unknown): Experience | null {
  if (!isRecord(raw)) return null
  const schemaVersion = num(raw.schemaVersion) ?? EXPERIENCE_SCHEMA_VERSION
  if (schemaVersion !== EXPERIENCE_SCHEMA_VERSION) return null
  const id = positiveInt(raw.id)
  const campaignId = positiveInt(raw.campaignId)
  const sponsorId = positiveInt(raw.sponsorId)
  if (id === null || campaignId === null || sponsorId === null) return null

  const theme: Record<string, string> = {}
  if (isRecord(raw.theme)) {
    for (const [k, v] of Object.entries(raw.theme)) if (typeof v === 'string' && v.trim()) theme[k] = v.trim()
  }

  const videos: ExperienceVideo[] = []
  for (const v of Array.isArray(raw.videos) ? raw.videos : []) {
    if (!isRecord(v) || !isRecord(v.media)) continue
    const videoId = text(v.id)
    const playbackUrl = text(v.media.playbackUrl)
    if (!videoId || !playbackUrl) continue
    const products: ExperienceProduct[] = []
    for (const p of Array.isArray(v.products) ? v.products : []) {
      if (!isRecord(p)) continue
      const productId = positiveInt(p.productId)
      if (productId === null) continue
      const focal = isRecord(p.focal) && num(p.focal.x) !== null && num(p.focal.y) !== null ? { x: num(p.focal.x) as number, y: num(p.focal.y) as number } : null
      products.push({ productId, imageOverrideUrl: text(p.imageOverrideUrl), focal })
    }
    const known = new Set(products.map((p) => p.productId))
    const cues: ExperienceCue[] = []
    for (const c of Array.isArray(v.cues) ? v.cues : []) {
      if (!isRecord(c)) continue
      const productId = positiveInt(c.productId)
      const at = num(c.at)
      if (productId === null || at === null || at < 0 || !known.has(productId)) continue
      cues.push({ productId, at })
    }
    cues.sort((a, b) => a.at - b.at)
    videos.push({
      id: videoId,
      title: text(v.title),
      brand: ((brand) => (brand.name === null && brand.logoUrl === null ? null : brand))(readBrand(v.brand)),
      media: {
        mediaId: positiveInt(v.media.mediaId) ?? 0,
        provider: text(v.media.provider) ?? 'url',
        playbackUrl,
        dashUrl: text(v.media.dashUrl),
        posterUrl: text(v.media.posterUrl),
        durationSeconds: num(v.media.durationSeconds),
        width: num(v.media.width),
        height: num(v.media.height),
      },
      products,
      cues,
    })
  }

  const experiment = readExperiment(raw.experiment)
  return {
    schemaVersion,
    id,
    revision: positiveInt(raw.revision),
    publishedAt: text(raw.publishedAt),
    campaignId,
    sponsorId,
    campaign: isRecord(raw.campaign) && positiveInt(raw.campaign.id) !== null ? { id: positiveInt(raw.campaign.id) as number, name: text(raw.campaign.name) ?? '' } : null,
    title: text(raw.title) ?? '',
    binding: { slot: isRecord(raw.binding) ? text(raw.binding.slot) : null },
    theme,
    player: readPlayer(raw.player),
    // Only a document that runs a test carries one.
    ...(experiment ? { experiment } : {}),
    brand: readBrand(raw.brand),
    labels: readLabels(raw.labels),
    videos,
    ...(raw.preview === true ? { preview: true } : {}),
  }
}

/**
 * ADR-0042 point 7: the experience has to belong to the page's campaign. A
 * page that declares no campaign (no `vio-campaign`, no `data-vio-campaign`,
 * no `Vio.init({ campaignId })`) accepts any experience of its surface — the
 * key already scopes it; a page that declares one (or several candidates)
 * only accepts an experience of one of them. The reel never falls back.
 */
export function experienceCompatible(experience: Pick<Experience, 'campaignId'>, pageCampaigns: readonly number[]): boolean {
  if (!pageCampaigns.length) return true
  return pageCampaigns.includes(experience.campaignId)
}

/** The product the latest cue at or before `seconds` names; null before the first cue. */
export function cueProductAt(cues: readonly ExperienceCue[], seconds: number): number | null {
  let current: number | null = null
  for (const cue of cues) {
    if (cue.at <= seconds) current = cue.productId
    else break
  }
  return current
}

/**
 * The product a video shows «now» — the card the reel marks: the one the
 * latest cue names; before the first cue, and in a video without cues, the
 * video's first product (the reader always has one to start from, as the
 * first publisher's reel did). Null for a video without products.
 */
export function activeProductAt(video: Pick<ExperienceVideo, 'products' | 'cues'>, seconds: number): number | null {
  const at = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  return cueProductAt(video.cues, at) ?? video.products[0]?.productId ?? null
}

/**
 * The second a product comes up — where the reel takes the video when the
 * reader goes to its card: its first cue; without one, the start for the
 * video's first product (the one shown from there, see `activeProductAt`);
 * null for any other product the video never marks.
 */
export function productStartAt(video: Pick<ExperienceVideo, 'products' | 'cues'>, productId: number): number | null {
  const cue = video.cues.find((c) => c.productId === productId)
  if (cue) return cue.at
  return video.products[0]?.productId === productId ? 0 : null
}

/**
 * The theme tokens of the experience that may be applied: `--vio-*` names
 * only, short values that cannot load anything or escape their declaration.
 * The micro already enforces this; the reel checks again because the cache
 * is just localStorage.
 */
export function safeThemeEntries(theme: Record<string, string> | null | undefined): Array<[string, string]> {
  const out: Array<[string, string]> = []
  if (!theme) return out
  for (const [k, v] of Object.entries(theme)) {
    if (!/^--vio-[a-z0-9-]{1,48}$/.test(k)) continue
    if (typeof v !== 'string' || v.length > 64 || /[;{}<>\\]|url\s*\(|expression\s*\(|@import|javascript:/i.test(v)) continue
    out.push([k, v])
  }
  return out
}

// ── Last good revision per experience (ADR-0042 point 8) ───────────────────

export const EXPERIENCE_CACHE_PREFIX = 'vio.reel.'
/** A cached revision older than this is not used offline (the campaign may be long over). */
export const EXPERIENCE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

export interface CachedExperience {
  etag: string | null
  experience: Experience
  savedAt: number
}

/** Short non-reversible tag of the surface key, so two surfaces on one origin never share a slot — and the key itself is not written. */
export function keyTag(apiKey: string): string {
  let h = 5381
  for (let i = 0; i < apiKey.length; i++) h = ((h << 5) + h + apiKey.charCodeAt(i)) >>> 0
  return h.toString(36)
}

export const experienceCacheKey = (apiKey: string, experienceId: number): string =>
  `${EXPERIENCE_CACHE_PREFIX}${keyTag(apiKey)}.${experienceId}`

export function readCachedExperience(key: string, now: number = Date.now()): CachedExperience | null {
  const raw = safeStorageGet(key)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { etag?: unknown; experience?: unknown; savedAt?: unknown }
    const savedAt = num(parsed.savedAt)
    const experience = parseExperience(parsed.experience)
    if (!experience || savedAt === null || now - savedAt > EXPERIENCE_CACHE_TTL_MS) {
      safeStorageRemove(key)
      return null
    }
    return { etag: text(parsed.etag), experience, savedAt }
  } catch {
    safeStorageRemove(key)
    return null
  }
}

export function writeCachedExperience(key: string, value: CachedExperience): void {
  safeStorageSet(key, JSON.stringify(value))
}

/** Forget the stored revision: the experience is gone (deleted, or no longer this surface's). */
export function removeCachedExperience(key: string): void {
  safeStorageRemove(key)
}

/** The products of an experience, each with the sponsor that sells it (one sponsor per experience today). */
export function experienceProductRefs(experience: Experience): Array<{ sponsorId: number; productId: number }> {
  const seen = new Set<number>()
  const out: Array<{ sponsorId: number; productId: number }> = []
  for (const v of experience.videos) {
    for (const p of v.products) {
      if (seen.has(p.productId)) continue
      seen.add(p.productId)
      out.push({ sponsorId: experience.sponsorId, productId: p.productId })
    }
  }
  return out
}
