/**
 * The model of the studio — the editor of Vio reel experiences (ADR-0042).
 *
 * An experience lives in a campaign. It has a DRAFT (what the editor works
 * on: ordered videos, each with its media, its products and its cues) and
 * published REVISIONS (what readers get through `<vio-reel>`). Publishing
 * freezes the draft into a new revision.
 *
 * These are the shapes the editor works with, mapped from what the campaigns
 * service answers (`fromExperience()` in ./draft.ts). Nothing here touches
 * the DOM.
 */

/** Framing of a replaced product image: a focal point, 0..1 on each axis. */
export interface StudioFocal {
  x: number
  y: number
}

export interface StudioProductRef {
  productId: number
  /** Image that replaces the catalogue's (https); null = the catalogue's. */
  imageOverrideUrl: string | null
  focal: StudioFocal | null
}

/** «This product is on screen from second `at`». */
export interface StudioCue {
  productId: number
  at: number
}

/**
 * Whose reel it is, over the video: a name and an avatar. What is not said
 * (null) is the brand's own in Vio (its profile) — nothing to keep in step.
 * Said for the reel, or for one video when that one is of another brand.
 */
export interface StudioBrand {
  name: string | null
  /** The avatar's image (https). */
  logoUrl: string | null
}

/**
 * The reel's texts. null = the player's own (Norwegian); '' = not shown.
 * `sale` may carry `{percent}`, which readers see as the discount.
 */
export interface StudioLabels {
  products: string | null
  cue: string | null
  sale: string | null
  freeShipping: string | null
}

export type StudioLabelKey = keyof StudioLabels

export interface StudioVideo {
  /** Stable id (`video_id` in analytics): lowercase letters, digits, `-`, `_`. */
  id: string
  title: string
  /** This video's brand, when it is not the reel's; null (or absent) = the reel's. */
  brand?: StudioBrand | null
  /** The video file of this entry (a `StudioMedia.id`); null = none yet. */
  mediaId: number | null
  products: StudioProductRef[]
  cues: StudioCue[]
}

/**
 * How the player behaves for readers. Decided here, in Vio, and published with
 * the experience: the publisher's page is not changed to try another
 * configuration, and each revision keeps the one it went out with (ADR-0054).
 */
export interface StudioPlayer {
  /** The reel can cover the whole screen, its videos a feed. Off: it stays in the article, its videos one below the other. */
  fullscreen: boolean
  /** With full screen on, when the reel covers the screen by itself: when the page loads, or when the reader gets to it. */
  opens: StudioOpens
  /**
   * The first-time hints — the finger that shows a reader, once, how to swipe
   * to the next video, move through the products and open one. On unless
   * this is `false`; a player that has them does not carry the key.
   */
  hints?: boolean
}

export type StudioOpens = 'load' | 'view'
/** The three settings a player can have, as one value: full screen opened on load, full screen opened when reached, or none («Standard»). */
export type StudioPlayerMode = StudioOpens | 'off'

/** One half of an A/B test: its share of the readers (of 100) and the player they get. */
export interface StudioExperimentVariant {
  id: string
  weight: number
  player: StudioPlayer
}

/**
 * An A/B test of the player: while a draft has one, every reader of the
 * published reel is split between its two halves and gets their half's
 * player instead of the draft's own — and the results say each half apart.
 * Its `id` is new for every new test (`newExperimentId`), so the results of
 * two tests never mix.
 */
export interface StudioExperiment {
  id: string
  variants: StudioExperimentVariant[]
}

export interface StudioDraft {
  schemaVersion: number
  /** `--vio-*` tokens the reel applies on itself. */
  theme: Record<string, string>
  player: StudioPlayer
  /** The A/B test of the player; null (or absent) = none: one fixed player, the draft's. */
  experiment?: StudioExperiment | null
  brand: StudioBrand
  labels: StudioLabels
  videos: StudioVideo[]
}

/**
 * A draft as a host hands it to a save or a create: without `player` (or
 * without `opens`), the default — full screen, opened when the page loads;
 * without `brand` or `labels`, the brand's own and the player's texts.
 */
export type StudioDraftInput = Omit<StudioDraft, 'player' | 'brand' | 'labels'> & {
  player?: Partial<StudioPlayer>
  brand?: Partial<StudioBrand> | null
  labels?: Partial<StudioLabels> | null
}

export type StudioMediaStatus = 'pending' | 'ready' | 'error'

export interface StudioMedia {
  id: number
  provider: 'cloudflare-stream' | 'url' | string
  status: StudioMediaStatus
  /** HLS manifest (`.m3u8`) or the file itself; null until `ready`. */
  playbackUrl: string | null
  dashUrl: string | null
  posterUrl: string | null
  durationSeconds: number | null
  width: number | null
  height: number | null
  errorText: string | null
  createdAt: string | null
}

/** What `POST /:id/media {kind:'upload'}` adds: where the browser sends the file. */
export interface StudioUploadTarget {
  url: string
  expiresAt: string | null
}

export interface StudioCreatedMedia extends StudioMedia {
  upload: StudioUploadTarget | null
}

export interface StudioRevision {
  number: number
  publishedBy: string | null
  publishedAt: string | null
  /** How many videos the revision has. */
  videos: number | null
  /** The configuration the revision went out with; null when the service did not say. */
  player: StudioPlayer | null
  /** The A/B test the revision went out with; absent when it had none. */
  experiment?: StudioExperiment | null
  /** The published document; only `GET /:id/revisions` brings it. */
  document: unknown
}

/** A place on the publisher's pages an experience can be put in (the editor's "Placement"). */
export interface StudioSlot {
  id: number
  name: string
  displayName?: string | null
}

export interface StudioExperience {
  id: number
  surfaceId: number | null
  campaignId: number | null
  sponsorId: number | null
  slotId: number | null
  /** The slot it sits in, as the service names it (null = none). */
  slot: { id: number; name: string } | null
  title: string
  /** Goes up with every write; sent back as `If-Match`. */
  version: number
  /** Number of the revision readers get; null = never published. */
  publishedRevision: number | null
  publishedAt: string | null
  etag: string | null
  /**
   * Whether publishing now would change what readers get: the saved draft is
   * not the published revision (true as well when it was never published).
   * null = the service did not say (one from before it told).
   */
  unpublishedChanges: boolean | null
  videoCount: number
  /** Only on the full read; 0 in a list. */
  mediaCount: number
  draft: StudioDraft
  media: StudioMedia[]
  /** null = the answer did not bring them (a list, a draft save). */
  revisions: StudioRevision[] | null
  createdAt: string | null
  updatedAt: string | null
}

/** A product of the sponsor's catalogue (`GET /:id/catalog`), for the product picker. */
export interface StudioCatalogProduct {
  id: number
  name: string
  sku: string | null
  imageUrl: string | null
  price: number | null
  currency: string
}

/** What the editor may change with a draft save. Only the fields given travel. */
export interface StudioDraftPatch {
  title?: string
  sponsorId?: number
  /** null lets go of the slot. */
  slotId?: number | null
  draft?: StudioDraftInput
}

export interface StudioCreateInput {
  campaignId: number
  title: string
  sponsorId?: number
  slotId?: number | null
  draft?: StudioDraftInput
}
