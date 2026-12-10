/**
 * <vio-reel-editor> — edits ONE Vio reel experience (ADR-0042).
 *
 *   const editor = document.createElement('vio-reel-editor')
 *   editor.transport = createSessionTransport({ session: () => fetch('/cms/vio-session', { method: 'POST' }).then((r) => r.json()) })
 *   editor.experienceId = 7
 *
 * The one editor of Vio reel experiences: Vio's dashboard and a publisher's
 * CMS mount this same element, each with its own transport (./client.ts).
 * What it edits is the experience's DRAFT: its title, its ordered videos
 * (uploaded straight to the video provider, or an https URL), the products of
 * each video (from the sponsor's catalogue, with an optional replacement image
 * and focal point), the cues («this product is on screen from second N») and
 * a few theme tokens. Readers only see a draft once it is published.
 *
 * Rules it keeps:
 *   - saving is explicit (the button, Ctrl/⌘ S), never automatic. The form
 *     has a baseline — the last state that matches the service — and "unsaved"
 *     is the difference with it;
 *   - every write carries the version that was read (`If-Match`). When the
 *     service has a newer one (409 `EXPERIENCE_STALE`) the editor says someone
 *     else changed the experience and offers to reload; it never writes over
 *     the other version unless the editor explicitly asks for that;
 *   - the draft is checked against the service's limits before it is sent,
 *     and what the service still refuses (`details.path`) is shown at the
 *     field it is about;
 *   - Preview and Publish act on the SAVED draft, so they wait for a save;
 *   - the preview is the real `<vio-reel>` with the draft the service
 *     resolved (`?preview=draft`) as its `experience`.
 *
 * Properties: `transport` (required), `experienceId` (attribute
 * `experience-id`), `slots` (optional: shows the Placement selector), `lang`
 * (`en` default, `nb`), `noClose` (attribute `no-close`: hides Back).
 *
 * Events (bubbling, composed): `vio-studio-saved`, `vio-studio-published`,
 * `vio-studio-deleted`, `vio-studio-error`, `vio-studio-close`,
 * `vio-studio-preview` (cancelable: a host with a preview of its own shows
 * that instead of the dialog) — see the `Studio*Detail` types.
 */

import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { ifDefined } from 'lit/directives/if-defined.js'
import { keyed } from 'lit/directives/keyed.js'
import { live } from 'lit/directives/live.js'
import { repeat } from 'lit/directives/repeat.js'
import { attachSource, type AttachedSource } from '../../ui/hls.js'
import { StudioClient, type StudioTransport } from '../client.js'
import {
  LABEL_KEYS,
  PLAYER_TEXTS,
  STUDIO_LIMITS,
  THEME_TOKENS,
  activeCueProductId,
  cueTime,
  draftErrors,
  errorAt,
  EXPERIMENT_DEFAULT_MODES,
  experimentFor,
  experimentModes,
  fromExperiment,
  fromPlayer,
  furtherMedia,
  isDefaultVideoTitle,
  isHttpsUrl,
  isThemeValue,
  localErrorPath,
  mediaUsedElsewhere,
  playerMode,
  playerOfMode,
  priceLabel,
  revisionMediaIds,
  searchCatalog,
  slugifyVideoId,
  titleError,
  titleFromFileName,
  type DraftError,
} from '../draft.js'
import { isExperienceStale, isMediaInUse, studioErrorOf, toStudioError, type StudioErrorInfo } from '../errors.js'
import { dateTimeText, errorText, studioStrings, type StudioStrings } from '../i18n.js'
import { pageSdk } from '../sdk.js'
import { studioStyles } from '../styles.js'
import type {
  StudioBrand,
  StudioCatalogProduct,
  StudioCreatedMedia,
  StudioDraft,
  StudioExperience,
  StudioExperiment,
  StudioLabelKey,
  StudioMedia,
  StudioOpens,
  StudioPlayer,
  StudioPlayerMode,
  StudioProductRef,
  StudioRevision,
  StudioSlot,
  StudioVideo,
} from '../types.js'

// ── Events ──────────────────────────────────────────────────────────────────

export type StudioAction = 'load' | 'save' | 'publish' | 'rollback' | 'delete' | 'media' | 'catalog' | 'preview' | 'list' | 'create'

/** `vio-studio-saved`: the draft is on the service. */
export interface StudioSavedDetail {
  experienceId: number
  /** The version the experience has now. */
  version: number
  experience: StudioExperience
}
/** `vio-studio-published`: readers get another revision — a publish, or an earlier revision restored (`restored`). */
export interface StudioPublishedDetail {
  experienceId: number
  revision: number | null
  restored: boolean
  experience: StudioExperience
}
/** `vio-studio-deleted`: the experience is gone. */
export interface StudioDeletedDetail {
  experienceId: number
}
/** `vio-studio-error`: the service (or the network) refused something. */
export interface StudioErrorDetail {
  action: StudioAction
  experienceId: number | null
  error: StudioErrorInfo
}
/** `vio-studio-close`: the editor asked to leave (Back, or after deleting). Unsaved changes were already confirmed. */
export interface StudioCloseDetail {
  experienceId: number
  reason: 'back' | 'deleted'
}
/**
 * `vio-studio-preview`: Preview was asked for, of the saved draft. Cancelable:
 * a host that calls `preventDefault()` shows its own preview (a page with its
 * own address, say) and the editor's dialog does not open.
 */
export interface StudioPreviewDetail {
  experienceId: number
}

// ── Internals ───────────────────────────────────────────────────────────────

type Phase = 'idle' | 'loading' | 'ready' | 'missing' | 'failed' | 'deleted'

interface EditorForm {
  title: string
  slotId: number | null
  draft: StudioDraft
}

/** What is happening to a video's file right now; it wins over the saved status. */
interface Job {
  phase: 'creating' | 'uploading' | 'processing' | 'error'
  progress?: number
  error?: string
}

interface DialogAction {
  label: string
  kind?: 'primary' | 'danger'
  run: () => void | Promise<void>
}
interface DialogSpec {
  title: string
  body: string[]
  cancel: string
  actions: DialogAction[]
}

type PreviewState =
  | { status: 'loading' }
  | { status: 'nosdk' }
  | { status: 'error'; message: string }
  | { status: 'ready'; doc: Record<string, unknown>; campaign: string | undefined }

const emptyForm = (): EditorForm => ({
  title: '',
  slotId: null,
  draft: {
    schemaVersion: 1,
    theme: {},
    player: { fullscreen: true, opens: 'load' },
    brand: { name: null, logoUrl: null },
    labels: { products: null, cue: null, sale: null, freeShipping: null },
    videos: [],
  },
})
const toForm = (exp: StudioExperience): EditorForm =>
  JSON.parse(JSON.stringify({ title: exp.title, slotId: exp.slotId, draft: exp.draft })) as EditorForm
/** The A/B test goes apart: «none» is the same whether the draft has no `experiment` or a null one, wherever the key sits. */
const snapshot = (form: EditorForm): string => {
  const { experiment, ...draft } = form.draft
  return JSON.stringify({ title: form.title, slotId: form.slotId, draft, experiment: experiment ?? null })
}

const isHlsManifest = (url: string): boolean => /\.m3u8(\?|#|$)/i.test(url)

/** How many catalogue products the picker lists at once. */
const PICKER_PAGE = 50
/** How long a "saved" / "published" line stays. */
const NOTICE_MS = 5000
/** The slot the preview's reel declares itself as: one known name, never a page's own `reel-N`. */
const PREVIEW_SLOT = 'vio-studio-preview'

export class VioReelEditor extends LitElement {
  /** How the editor reaches the experiences routes (`createSessionTransport`, or the dashboard's own). Property only. */
  @property({ attribute: false }) transport: StudioTransport | null = null
  /** The experience to edit. */
  @property({ type: Number, attribute: 'experience-id' }) experienceId = 0
  /**
   * The places of the publisher's pages an experience can be put in. Given
   * (even empty), the editor shows a Placement selector that sets the
   * experience's slot; absent, placement is not shown at all.
   */
  @property({ attribute: false }) slots: StudioSlot[] | null = null
  /** Language of the UI: `en` (default) or `nb`. */
  @property({ type: String }) override lang = 'en'
  /** Hide the Back button (a host with its own way out). */
  @property({ type: Boolean, attribute: 'no-close' }) noClose = false
  /**
   * Offer «A/B test» in Player: readers split in two halves, each with its
   * own player. Off by default — tests are set by the Vio team, whose
   * dashboard turns this on; an editor without it shows «Full screen» and
   * «Standard» only, and leaves a test that is running as it is.
   */
  @property({ type: Boolean, attribute: 'allow-experiments' }) allowExperiments = false

  @state() private phase: Phase = 'idle'
  @state() private exp: StudioExperience | null = null
  @state() private loadError: StudioErrorInfo | null = null
  @state() private selected = 0
  @state() private saving = false
  @state() private publishing = false
  @state() private stale: { version: number | null } | null = null
  @state() private notice: { kind: 'ok' | 'error'; text: string } | null = null
  @state() private saveError: string | null = null
  @state() private publishError: string | null = null
  @state() private triedSave = false
  @state() private badProductIds = new Set<number>()
  @state() private dialog: DialogSpec | null = null
  @state() private dialogBusy = false
  @state() private preview: PreviewState | null = null
  /** Which half of an A/B test the preview shows (`a`, `b`). */
  @state() private previewHalf = 'a'
  @state() private catalog: StudioCatalogProduct[] | null = null
  @state() private catalogError: StudioErrorInfo | null = null
  @state() private query = ''
  @state() private time = 0
  @state() private duration = 0
  @state() private cueProduct = ''
  @state() private pasting: StudioVideo | null = null
  @state() private pasteBusy = false
  @state() private pasteErrors: { src?: string; poster?: string } = {}

  private client: StudioClient | null = null
  /** The editable state. Mutated in place (the videos keep their identity while an upload is running); `touch()` re-renders. */
  private form: EditorForm = emptyForm()
  /** The form as the service has it, as a snapshot. */
  private baseline = snapshot(emptyForm())
  private baselineTitle = ''
  /** The A/B test of the draft as the service has it: going back to its halves is going back to it, same id. */
  private savedExperiment: StudioExperiment | null = null
  /** The draft's own player as the service has it, next to that test. */
  private savedPlayer: StudioPlayer | null = null
  private dirty = false
  private localErrors: DraftError[] = []
  /** What the service refused in the last save, by field. */
  private serverErrors: Array<{ path: string; message: string }> = []
  private catalogById = new Map<number, StudioCatalogProduct>()
  /** Readings of a media newer than the experience's (just uploaded, polled). */
  private localMedia = new Map<number, StudioMedia>()
  private jobs = new Map<StudioVideo, Job>()
  private polling = new Set<number>()
  /** Media to delete once a save no longer uses them (until then the saved draft does: 409 MEDIA_IN_USE). */
  private pendingDeletes = new Set<number>()
  /** The `version` the experience got when THIS editor published it: what is left to go by when the service does not say `unpublishedChanges`. */
  private publishedAtVersion: number | null = null
  private editingId = new Set<StudioVideo>()
  private openProducts = new Set<StudioProductRef>()
  private pasteSrc = ''
  private pastePoster = ''
  private loadToken = 0
  private loadedId = 0
  private stop = new AbortController()
  private noticeTimer: ReturnType<typeof setTimeout> | null = null
  private attached: { el: HTMLVideoElement; url: string; handle: Promise<AttachedSource> } | null = null
  private dialogReturn: HTMLElement | null = null
  private previewToken = 0

  static override styles = studioStyles

  private get t(): StudioStrings {
    return studioStrings(this.lang)
  }

  /** Whether the form differs from what the service has. */
  get hasUnsavedChanges(): boolean {
    return snapshot(this.form) !== this.baseline
  }

  /**
   * Whether the SAVED draft is already what readers get: then there is nothing
   * to publish. The service says it (`unpublishedChanges`). One that does not
   * yet leaves what this editor knows by itself: it published this very
   * version and nothing was saved since.
   */
  private get draftIsLive(): boolean {
    const exp = this.exp
    if (!exp || exp.publishedRevision === null) return false
    if (exp.unpublishedChanges !== null) return !exp.unpublishedChanges
    return this.publishedAtVersion !== null && this.publishedAtVersion === exp.version
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────

  override connectedCallback(): void {
    super.connectedCallback()
    if (this.stop.signal.aborted) this.stop = new AbortController()
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeydown)
      window.addEventListener('beforeunload', this.onBeforeUnload)
    }
    // Back in the document after a move: the pending media are followed again.
    if (this.phase === 'ready') this.followPending()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    this.stop.abort()
    this.polling.clear()
    // What was in flight stopped with the element: a file being processed is
    // followed again on reconnect, an upload that was cut says so.
    for (const [video, job] of this.jobs) {
      if (job.phase === 'processing') this.jobs.delete(video)
      else if (job.phase !== 'error') this.jobs.set(video, { phase: 'error', error: this.t.uploadInterrupted })
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeydown)
      window.removeEventListener('beforeunload', this.onBeforeUnload)
    }
    if (this.noticeTimer) clearTimeout(this.noticeTimer)
    this.noticeTimer = null
    this.detachPlayer()
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has('transport')) this.client = this.transport ? new StudioClient(this.transport) : null
    this.dirty = this.hasUnsavedChanges
    this.localErrors = this.phase === 'ready' ? draftErrors(this.form.draft) : []
  }

  override updated(changed: PropertyValues): void {
    // A new experience id loads; a new transport object alone does not (a host
    // that re-creates it on every render must not throw the editor's work away)
    // — unless nothing is loaded yet.
    const idChanged = changed.has('experienceId') && this.experienceId !== this.loadedId
    const firstTransport = changed.has('transport') && !!this.transport && (this.phase === 'idle' || this.phase === 'failed' || this.phase === 'missing')
    // Off the update cycle: loading sets state.
    if (idChanged || firstTransport) queueMicrotask(() => void this.load())
    this.syncPlayer()
    if (changed.has('dialog') && this.dialog) this.focusIn('[data-dialog] [data-cancel]')
    if (changed.has('preview') && this.preview && !changed.get('preview')) this.focusIn('[data-preview] [data-cancel]')
  }

  private touch(): void {
    this.requestUpdate()
  }

  private setBaseline(form: EditorForm): void {
    this.baseline = snapshot(form)
    this.baselineTitle = form.title
    this.savedExperiment = fromExperiment(JSON.parse(JSON.stringify(form.draft.experiment ?? null)))
    this.savedPlayer = { ...form.draft.player }
  }

  private focusIn(selector: string): void {
    this.renderRoot.querySelector<HTMLElement>(selector)?.focus?.()
  }

  private emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }))
  }

  private fail(action: StudioAction, e: unknown): StudioErrorInfo {
    const error = studioErrorOf(e)
    this.emit<StudioErrorDetail>('vio-studio-error', { action, experienceId: this.exp?.id ?? (this.experienceId || null), error })
    return error
  }

  private say(kind: 'ok' | 'error', text: string): void {
    if (this.noticeTimer) clearTimeout(this.noticeTimer)
    this.noticeTimer = null
    this.notice = { kind, text }
    if (kind === 'ok' && this.isConnected) {
      this.noticeTimer = setTimeout(() => {
        this.noticeTimer = null
        this.notice = null
      }, NOTICE_MS)
    }
  }

  private readonly onKeydown = (e: KeyboardEvent): void => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || String(e.key).toLowerCase() !== 's') return
    if (this.phase !== 'ready') return
    // Only when the shortcut is meant for the editor: pressed inside it, or with nothing else focused on the page.
    const inside = e.composedPath().includes(this)
    const active = typeof document !== 'undefined' ? document.activeElement : null
    const nowhere = !active || active === document.body || active === document.documentElement
    if (!inside && !nowhere) return
    e.preventDefault()
    if (this.hasUnsavedChanges && !this.saving) void this.save()
  }

  private readonly onBeforeUnload = (e: BeforeUnloadEvent): string | undefined => {
    if (this.phase !== 'ready' || !this.hasUnsavedChanges) return undefined
    e.preventDefault()
    e.returnValue = this.t.leaveBody
    return this.t.leaveBody
  }

  // ── Loading ───────────────────────────────────────────────────────────────

  private async load(): Promise<void> {
    const token = ++this.loadToken
    const id = this.experienceId
    this.loadedId = id
    this.stop.abort()
    this.stop = new AbortController()
    this.polling.clear()
    this.jobs.clear()
    this.localMedia.clear()
    this.pendingDeletes.clear()
    this.editingId.clear()
    this.openProducts.clear()
    this.publishedAtVersion = null
    this.serverErrors = []
    this.exp = null
    this.loadError = null
    this.stale = null
    this.saveError = null
    this.publishError = null
    this.triedSave = false
    this.badProductIds = new Set()
    this.pasting = null
    this.preview = null
    this.dialog = null
    this.catalog = null
    this.catalogError = null
    this.catalogById = new Map()
    this.form = emptyForm()
    this.setBaseline(this.form)
    const client = this.client
    if (!client || !(id > 0)) {
      this.phase = 'idle'
      return
    }
    this.phase = 'loading'
    try {
      const exp = await client.get(id)
      if (token !== this.loadToken) return
      this.exp = exp
      this.form = toForm(exp)
      this.setBaseline(this.form)
      this.selected = Math.min(this.selected, Math.max(0, exp.draft.videos.length - 1))
      this.resetPlayerClock()
      this.phase = 'ready'
      void this.loadCatalog(token)
      this.followPending()
    } catch (e) {
      if (token !== this.loadToken) return
      const error = this.fail('load', e)
      this.loadError = error
      this.phase = error.status === 404 || error.status === 403 ? 'missing' : 'failed'
    }
  }

  private async loadCatalog(token: number = this.loadToken): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp) return
    this.catalogError = null
    try {
      const products = await client.catalog(exp.id)
      if (token !== this.loadToken) return
      this.catalogById = new Map(products.map((p) => [p.id, p]))
      this.catalog = products
    } catch (e) {
      if (token !== this.loadToken) return
      this.catalogError = this.fail('catalog', e)
    }
  }

  /** Every media the draft uses that is still `pending` is followed until the provider is done with it. */
  private followPending(): void {
    for (const video of this.form.draft.videos) {
      if (video.mediaId == null || this.jobs.has(video)) continue
      const media = this.mediaOf(video.mediaId)
      if (media?.status === 'pending') {
        this.setJob(video, { phase: 'processing' })
        void this.follow(video, media.id, { quiet: true })
      }
    }
  }

  // ── Media ─────────────────────────────────────────────────────────────────

  private mediaOf(id: number | null): StudioMedia | null {
    if (id == null) return null
    const server = this.exp?.media.find((m) => m.id === Number(id)) ?? null
    return furtherMedia(this.localMedia.get(Number(id)), server)
  }

  private setJob(video: StudioVideo, job: Job | null): void {
    if (job) this.jobs.set(video, job)
    else this.jobs.delete(video)
    this.touch()
  }

  private remember(media: StudioMedia): void {
    this.localMedia.set(media.id, media)
    this.touch()
  }

  private busyWith(video: StudioVideo): boolean {
    const phase = this.jobs.get(video)?.phase
    return phase === 'creating' || phase === 'uploading' || phase === 'processing'
  }

  private async upload(video: StudioVideo, file: File): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp) return
    const t = this.t
    const signal = this.stop.signal
    this.setJob(video, { phase: 'creating' })
    let media
    try {
      media = await client.createMedia(exp.id, { kind: 'upload', name: file.name })
    } catch (e) {
      const text = errorText(t, this.fail('media', e))
      this.setJob(video, { phase: 'error', error: text })
      this.say('error', text)
      return
    }
    if (signal.aborted) return
    this.remember(media)
    video.mediaId = media.id
    this.titleFromUpload(video, file.name)
    this.setJob(video, { phase: 'uploading', progress: 0 })
    try {
      await client.upload(media.upload?.url ?? '', file, (progress) => this.setJob(video, { phase: 'uploading', progress }), { signal })
    } catch (e) {
      if (signal.aborted) return
      const text = errorText(t, this.fail('media', e))
      this.setJob(video, { phase: 'error', error: text })
      this.say('error', text)
      return
    }
    this.setJob(video, { phase: 'processing' })
    await this.follow(video, media.id)
  }

  /** Polls a media until it is ready or failed, keeping the video's status line up to date. */
  private async follow(video: StudioVideo, mediaId: number, opts: { quiet?: boolean } = {}): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp || this.polling.has(mediaId)) return
    const t = this.t
    const signal = this.stop.signal
    this.polling.add(mediaId)
    try {
      const final = await client.waitForMedia(exp.id, mediaId, { onUpdate: (m) => this.remember(m), signal })
      if (final.aborted || signal.aborted) return
      if (final.status === 'ready') {
        this.setJob(video, null)
        if (!opts.quiet) this.say('ok', t.videoReady)
      } else if (final.status === 'error') {
        this.setJob(video, { phase: 'error', error: final.errorText || t.processingFailed })
      } else {
        this.setJob(video, { phase: 'error', error: t.stillProcessing })
      }
    } catch (e) {
      if (signal.aborted) return
      this.setJob(video, { phase: 'error', error: errorText(t, this.fail('media', e)) })
    } finally {
      this.polling.delete(mediaId)
    }
  }

  /** An upload over a video that still has its default title: the file's name becomes its title (and its id, while the id follows the title). */
  private titleFromUpload(video: StudioVideo, fileName: string): void {
    const title = titleFromFileName(fileName)
    if (!title || !isDefaultVideoTitle(video.title)) return
    const others = this.form.draft.videos.filter((v) => v !== video).map((v) => v.id)
    if (video.id === slugifyVideoId(video.title, others)) video.id = slugifyVideoId(title, others)
    video.title = title
    this.touch()
  }

  private openPaste(video: StudioVideo): void {
    this.pasting = video
    this.pasteSrc = ''
    this.pastePoster = ''
    this.pasteErrors = {}
  }

  private async submitPaste(e: Event): Promise<void> {
    e.preventDefault()
    const client = this.client
    const exp = this.exp
    const video = this.pasting
    if (!client || !exp || !video || this.pasteBusy) return
    const t = this.t
    const src = this.pasteSrc.trim()
    const poster = this.pastePoster.trim()
    const errors: { src?: string; poster?: string } = {}
    if (!isHttpsUrl(src)) errors.src = t.videoUrlError
    if (poster && !isHttpsUrl(poster)) errors.poster = t.posterUrlError
    this.pasteErrors = errors
    if (errors.src || errors.poster) return
    this.pasteBusy = true
    try {
      const media = await this.linkVideo(client, exp.id, src, poster || undefined)
      this.remember(media)
      video.mediaId = media.id
      this.pasting = null
      if (media.status === 'pending') {
        // Vio is copying the file into its streaming: followed like an upload.
        this.setJob(video, { phase: 'processing' })
        this.say('ok', t.videoImporting)
        void this.follow(video, media.id)
      } else {
        this.jobs.delete(video)
        // A plain file where there is no streaming plays in one quality: said, not hidden.
        this.say('ok', media.provider === 'url' && !isHlsManifest(src) ? t.videoLinkedPlain : t.videoLinked)
      }
    } catch (err) {
      this.pasteErrors = { src: errorText(t, this.fail('media', err)) }
    } finally {
      this.pasteBusy = false
    }
  }

  /**
   * A video by its address. A file is copied into Vio's streaming (`import`),
   * so it adapts to each reader's connection. It stays at its address, played
   * as it is (`url`), when it is an HLS manifest — it is streaming already —
   * and where the service has no streaming or does not know `import` yet.
   */
  private async linkVideo(client: StudioClient, id: number, src: string, posterUrl: string | undefined): Promise<StudioCreatedMedia> {
    if (isHlsManifest(src)) return client.createMedia(id, { kind: 'url', src, posterUrl })
    try {
      return await client.createMedia(id, { kind: 'import', src, posterUrl })
    } catch (e) {
      const err = toStudioError(e)
      const noStreaming = err.code === 'MEDIA_UPLOADS_NOT_CONFIGURED'
      // A service from before `import` refuses the kind itself (a 400 that is about neither the address nor the file).
      const unknownKind = err.status === 400 && err.code !== 'MEDIA_IMPORT_REFUSED' && err.code !== 'INVALID_MEDIA_URL'
      if (!noStreaming && !unknownKind) throw e
      return client.createMedia(id, { kind: 'url', src, posterUrl })
    }
  }

  // ── Editing the draft ─────────────────────────────────────────────────────

  private get videos(): StudioVideo[] {
    return this.form.draft.videos
  }

  private get current(): StudioVideo | null {
    return this.videos[this.selected] ?? this.videos[0] ?? null
  }

  private select(index: number): void {
    if (index === this.selected) return
    this.selected = index
    this.cueProduct = ''
    this.query = ''
    this.resetPlayerClock()
  }

  private resetPlayerClock(): void {
    this.time = 0
    const video = this.videos[this.selected]
    this.duration = Number(video ? this.mediaOf(video.mediaId)?.durationSeconds : 0) || 0
  }

  private setTitle(value: string): void {
    this.form.title = value
    this.touch()
  }

  private setVideoTitle(video: StudioVideo, title: string): void {
    // The id follows the title until it was edited by hand.
    const others = this.videos.filter((v) => v !== video).map((v) => v.id)
    if (!video.id || video.id === slugifyVideoId(video.title, others)) video.id = slugifyVideoId(title, others)
    video.title = title
    this.touch()
  }

  private addVideo(): void {
    if (this.videos.length >= STUDIO_LIMITS.videos) return
    const title = this.t.videoDefaultTitle(this.videos.length + 1)
    const id = slugifyVideoId(
      title,
      this.videos.map((v) => v.id),
    )
    this.videos.push({ id, title, mediaId: null, products: [], cues: [] })
    this.select(this.videos.length - 1)
    this.touch()
  }

  private moveVideo(index: number, dir: -1 | 1): void {
    const to = index + dir
    const list = this.videos
    if (to < 0 || to >= list.length) return
    const moved = list[index]!
    list[index] = list[to]!
    list[to] = moved
    // The selection follows the video, not the position.
    if (this.selected === index) this.selected = to
    else if (this.selected === to) this.selected = index
    this.touch()
  }

  private askRemoveVideo(video: StudioVideo): void {
    const t = this.t
    // Empty: nothing to lose, it goes without asking.
    if (video.mediaId == null && !video.products.length && !video.cues.length) {
      this.removeVideo(video, false)
      return
    }
    const media = this.mediaOf(video.mediaId)
    const canDeleteFile = !!media && !mediaUsedElsewhere(this.videos, video.mediaId, video)
    const body = [t.removeVideoBody(video.title || video.id)]
    if (canDeleteFile) body.push(t.removeVideoFileFree)
    else if (media) body.push(t.removeVideoFileShared)
    body.push(t.nothingUntilSave)
    this.openDialog({
      title: t.removeVideoTitle,
      body,
      cancel: t.keepIt,
      actions: [
        ...(canDeleteFile ? [{ label: t.removeAndDeleteFile, kind: 'danger' as const, run: () => this.removeVideo(video, true) }] : []),
        { label: t.remove, kind: 'primary' as const, run: () => this.removeVideo(video, false) },
      ],
    })
  }

  private removeVideo(video: StudioVideo, deleteFile: boolean): void {
    const index = this.videos.indexOf(video)
    if (index < 0) return
    this.videos.splice(index, 1)
    if (deleteFile && video.mediaId != null) this.pendingDeletes.add(Number(video.mediaId))
    if (this.pasting === video) this.pasting = null
    if (index < this.selected || this.selected >= this.videos.length) this.selected = Math.max(0, this.selected - 1)
    this.cueProduct = ''
    this.resetPlayerClock()
    this.touch()
  }

  private addProduct(video: StudioVideo, product: StudioCatalogProduct): void {
    if (video.products.length >= STUDIO_LIMITS.products || video.products.some((p) => p.productId === product.id)) return
    video.products.push({ productId: product.id, imageOverrideUrl: null, focal: null })
    this.touch()
  }

  private moveProduct(video: StudioVideo, index: number, dir: -1 | 1): void {
    const to = index + dir
    if (to < 0 || to >= video.products.length) return
    const moved = video.products[index]!
    video.products[index] = video.products[to]!
    video.products[to] = moved
    this.touch()
  }

  private removeProduct(video: StudioVideo, index: number): void {
    const [gone] = video.products.splice(index, 1)
    // Its cues point nowhere now.
    if (gone) video.cues = video.cues.filter((c) => c.productId !== gone.productId)
    this.touch()
  }

  private addCue(video: StudioVideo, productId: number): void {
    if (!productId || video.cues.length >= STUDIO_LIMITS.cues) return
    // Down to the tenth, never up: the cue must not land after the moment the editor stopped at.
    video.cues.push({ productId, at: Math.floor((this.time || 0) * 10 + 1e-6) / 10 })
    this.sortCues(video)
  }

  /**
   * The cues stay in time order, as readers meet them and as the service
   * stores them — so `cues[2]` here is `cues[2]` in what is saved and in what
   * the service says about it.
   */
  private sortCues(video: StudioVideo): void {
    video.cues.sort((a, b) => a.at - b.at)
    this.touch()
  }

  /**
   * One fixed player for every reader: part of the draft, so it is saved and
   * published like the rest (ADR-0054). In an editor that sets A/B tests,
   * choosing it ends the test of the draft; in one that does not, a test that
   * is running is not this editor's to end.
   */
  private setPlayer(change: Partial<StudioPlayer>): void {
    this.form.draft.player = { ...this.form.draft.player, ...change }
    if (this.allowExperiments) delete this.form.draft.experiment
    this.touch()
  }

  /**
   * The first-time hints, for every reader of the reel — whatever the player,
   * and in both halves of an A/B test (it does not end one). On is the
   * default and is not said: the draft carries `hints` only to turn them off.
   */
  private setHints(on: boolean): void {
    const { hints: _was, ...player } = this.form.draft.player
    this.form.draft.player = on ? player : { ...player, hints: false }
    this.touch()
  }

  /**
   * The A/B test: every reader split 50/50 between two halves. Turned on, it
   * is the saved test again if the draft had one, else a new one — half A
   * the full screen opened on load, half B the reel in the article. A half
   * that gets something else makes it another test, with a new id
   * (`experimentFor`), so two comparisons never share results.
   */
  private setSplit(half?: 0 | 1, mode?: StudioPlayerMode): void {
    const draft = this.form.draft
    const modes = experimentModes(draft.experiment) ?? experimentModes(this.savedExperiment) ?? [...EXPERIMENT_DEFAULT_MODES]
    if (half !== undefined && mode) modes[half] = mode
    // Back to the test the draft was saved with (a look at «Standard», then «A/B test» again): the saved draft, nothing changed.
    // (How the reel uses the screen, that is: the first-time hints are a setting of their own and stay as they are now.)
    else if (!draft.experiment && this.savedExperiment && this.savedPlayer) {
      draft.player = { ...draft.player, fullscreen: this.savedPlayer.fullscreen, opens: this.savedPlayer.opens }
    }
    draft.experiment = experimentFor(modes[0], modes[1], this.savedExperiment)
    this.touch()
  }

  /** Who the reel is of, when not the brand's own name and avatar: part of the draft, published with it. An empty field is «not said». */
  private setBrand(change: Partial<StudioBrand>): void {
    this.form.draft.brand = { ...this.form.draft.brand, ...change }
    this.touch()
  }

  /** The brand of one video; with neither a name nor an avatar it is the reel's again. */
  private setVideoBrand(video: StudioVideo, change: Partial<StudioBrand>): void {
    const brand = { name: null, logoUrl: null, ...(video.brand ?? {}), ...change }
    video.brand = brand.name || brand.logoUrl ? brand : null
    this.touch()
  }

  /** One of the reel's texts: null = the player's own, '' = not shown. */
  private setLabel(key: StudioLabelKey, value: string | null): void {
    this.form.draft.labels = { ...this.form.draft.labels, [key]: value }
    this.touch()
  }

  private setTheme(name: string, value: string): void {
    const theme = this.form.draft.theme
    if (value.trim() === '') delete theme[name]
    else theme[name] = value
    this.touch()
  }

  // ── Errors next to the fields ─────────────────────────────────────────────

  private errorFor(path: string): string | null {
    const local = this.localErrors.find((e) => e.path === path)
    if (local) return this.t.validation[local.code](local.id)
    return this.serverErrors.find((e) => errorAt(e.path, path))?.message ?? null
  }

  private titleErrorText(): string | null {
    const code = titleError(this.form.title)
    if (!code) return null
    // Not while the editor has not touched the title yet.
    if (!this.triedSave && this.baselineTitle === this.form.title) return null
    return this.t.validation[code]()
  }

  // ── Save ──────────────────────────────────────────────────────────────────

  /** Saves the draft over the version that was read. `over` = a newer version the editor explicitly chose to write over. */
  private async save(over?: number): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp || this.saving) return
    const t = this.t
    this.triedSave = true
    this.saveError = null
    this.serverErrors = []
    if (titleError(this.form.title) || draftErrors(this.form.draft).length) {
      this.say('error', t.fixFields)
      return
    }
    this.saving = true
    const sent = snapshot(this.form)
    try {
      const saved = await client.updateDraft(
        { id: exp.id, version: over ?? exp.version },
        {
          title: this.form.title,
          draft: this.form.draft,
          // The placement only travels when it was changed here.
          ...(this.form.slotId !== exp.slotId ? { slotId: this.form.slotId } : {}),
        },
      )
      this.adopt(saved, sent)
      this.stale = null
      this.triedSave = false
      this.say('ok', t.draftSaved)
      this.emit<StudioSavedDetail>('vio-studio-saved', { experienceId: saved.id, version: saved.version, experience: this.exp ?? saved })
      await this.deleteDroppedMedia(saved)
    } catch (e) {
      if (isExperienceStale(e)) {
        // Someone else wrote first. Nothing is overwritten: the editor decides.
        this.markStale('save', e)
      } else {
        const error = this.fail('save', e)
        const path = localErrorPath(error.details?.path)
        const text = errorText(t, error)
        if (path !== null) {
          const reason = typeof error.details?.reason === 'string' ? error.details.reason : text
          this.serverErrors = [{ path, message: reason }]
        }
        this.saveError = path ? `${text} (${path})` : text
      }
    } finally {
      this.saving = false
    }
  }

  private markStale(action: StudioAction, e: unknown): void {
    const error = this.fail(action, e)
    const version = Number(error.details?.version)
    this.stale = { version: Number.isFinite(version) && version > 0 ? version : null }
  }

  /**
   * The service's answer becomes the baseline. The form takes it too — the
   * service trims and sorts — unless the editor kept typing while the save
   * was out: then the form stays as it is, still unsaved.
   */
  private adopt(saved: StudioExperience, sent: string | null): void {
    this.exp = { ...saved, revisions: saved.revisions ?? this.exp?.revisions ?? null }
    const server = toForm(saved)
    this.setBaseline(server)
    if (sent !== null && snapshot(this.form) !== sent) return
    this.form.title = server.title
    this.form.slotId = server.slotId
    this.form.draft.schemaVersion = server.draft.schemaVersion
    this.form.draft.theme = server.draft.theme
    this.form.draft.player = server.draft.player
    if (server.draft.experiment) this.form.draft.experiment = server.draft.experiment
    else delete this.form.draft.experiment
    this.form.draft.brand = server.draft.brand
    this.form.draft.labels = server.draft.labels
    const mine = this.form.draft.videos
    const theirs = server.draft.videos
    if (mine.length !== theirs.length) {
      this.form.draft.videos = theirs
      return
    }
    // Same videos, in place: an upload still running holds on to these objects.
    mine.forEach((video, i) => {
      const from = theirs[i]!
      video.id = from.id
      video.title = from.title
      video.brand = from.brand ?? null
      video.mediaId = from.mediaId
      video.cues = from.cues
      if (video.products.length === from.products.length) video.products.forEach((p, j) => Object.assign(p, from.products[j]))
      else video.products = from.products
    })
  }

  /** The files of removed videos the editor asked to delete: now that the saved draft no longer uses them. */
  private async deleteDroppedMedia(saved: StudioExperience): Promise<void> {
    const client = this.client
    if (!client) return
    const used = new Set(saved.draft.videos.map((v) => Number(v.mediaId)))
    const dropped = [...this.pendingDeletes].filter((id) => !used.has(id))
    if (!dropped.length) return
    // The service only refuses a file the DRAFT uses. One a published revision
    // plays has to stay too: readers are watching it, and it can be restored.
    let published = new Set<number>()
    if (this.exp?.revisions?.length !== 0) {
      try {
        published = revisionMediaIds(await client.revisions(saved.id))
      } catch {
        // Not known: nothing is deleted now; the next save asks again.
        return
      }
    }
    for (const id of dropped) {
      this.pendingDeletes.delete(id)
      if (published.has(id)) continue
      try {
        await client.deleteMedia(saved.id, id)
        this.localMedia.delete(id)
      } catch (e) {
        if (!isMediaInUse(e)) this.say('error', this.t.fileDeleteFailed(errorText(this.t, this.fail('media', e))))
      }
    }
  }

  private async reload(): Promise<void> {
    await this.load()
  }

  private askOverwrite(): void {
    const t = this.t
    this.openDialog({
      title: t.overwriteTitle,
      body: [t.overwriteBody],
      cancel: t.cancel,
      actions: [{ label: t.overwrite, kind: 'danger', run: () => this.overwrite() }],
    })
  }

  /** The editor chose its own version over the other one: save on top of the service's current version. */
  private async overwrite(): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp) return
    let version = this.stale?.version ?? null
    if (version === null) {
      try {
        version = (await client.get(exp.id)).version
      } catch (e) {
        this.saveError = errorText(this.t, this.fail('save', e))
        return
      }
    }
    await this.save(version)
  }

  // ── Publish, restore, delete ──────────────────────────────────────────────

  private askPublish(): void {
    const t = this.t
    const exp = this.exp
    if (!exp || this.draftIsLive) return
    const latest = exp.revisions?.length ? Math.max(...exp.revisions.map((r) => r.number)) : exp.publishedRevision
    this.openDialog({
      title: t.publishTitle,
      body: [t.publishBody(exp.revisions || exp.publishedRevision === null ? (latest ?? 0) + 1 : null)],
      cancel: t.notYet,
      actions: [{ label: t.publish, kind: 'primary', run: () => this.publish() }],
    })
  }

  private async publish(): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp || this.publishing) return
    const t = this.t
    this.publishing = true
    this.publishError = null
    try {
      const published = await client.publish(exp)
      this.exp = { ...published, revisions: published.revisions ?? exp.revisions }
      this.publishedAtVersion = published.version
      this.badProductIds = new Set()
      this.stale = null
      this.say('ok', t.publishedNotice(published.publishedRevision ?? 0))
      this.emit<StudioPublishedDetail>('vio-studio-published', {
        experienceId: published.id,
        revision: published.publishedRevision,
        restored: false,
        experience: this.exp,
      })
    } catch (e) {
      if (isExperienceStale(e)) {
        this.markStale('publish', e)
      } else {
        const error = this.fail('publish', e)
        this.publishError = errorText(t, error)
        const ids = error.code === 'PRODUCT_NOT_IN_SPONSOR_CATALOG' && Array.isArray(error.details?.productIds) ? error.details.productIds : []
        this.badProductIds = new Set(ids.map(Number))
      }
    } finally {
      this.publishing = false
    }
  }

  private askRestore(revision: StudioRevision): void {
    const t = this.t
    this.openDialog({
      title: t.restoreTitle(revision.number),
      body: [t.restoreBody(dateTimeText(t, revision.publishedAt))],
      cancel: t.keepCurrent,
      actions: [{ label: t.restore, kind: 'primary', run: () => this.restore(revision.number) }],
    })
  }

  private async restore(revision: number): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp) return
    const t = this.t
    try {
      const restored = await client.rollback(exp, revision)
      // Restoring moves what readers get; the draft is not touched.
      this.exp = { ...restored, revisions: restored.revisions ?? exp.revisions }
      this.publishedAtVersion = null
      this.say('ok', t.restoredNotice(restored.publishedRevision ?? revision))
      this.emit<StudioPublishedDetail>('vio-studio-published', {
        experienceId: restored.id,
        revision: restored.publishedRevision,
        restored: true,
        experience: this.exp,
      })
    } catch (e) {
      if (isExperienceStale(e)) this.markStale('rollback', e)
      else this.say('error', errorText(t, this.fail('rollback', e)))
    }
  }

  private askDelete(): void {
    const t = this.t
    const exp = this.exp
    if (!exp) return
    this.openDialog({
      title: t.deleteTitle(exp.title || t.untitled),
      body: [t.deleteBody],
      cancel: t.keepIt,
      actions: [{ label: t.deleteConfirm, kind: 'danger', run: () => this.delete() }],
    })
  }

  private async delete(): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp) return
    try {
      await client.remove(exp.id)
      this.stop.abort()
      this.setBaseline(this.form)
      this.phase = 'deleted'
      this.emit<StudioDeletedDetail>('vio-studio-deleted', { experienceId: exp.id })
      this.emit<StudioCloseDetail>('vio-studio-close', { experienceId: exp.id, reason: 'deleted' })
    } catch (e) {
      this.say('error', errorText(this.t, this.fail('delete', e)))
    }
  }

  /** Back: asks first when there are unsaved changes, then `vio-studio-close`. */
  requestClose(): void {
    const t = this.t
    const close = () => this.emit<StudioCloseDetail>('vio-studio-close', { experienceId: this.exp?.id ?? this.experienceId, reason: 'back' })
    if (this.phase !== 'ready' || !this.hasUnsavedChanges) {
      close()
      return
    }
    this.openDialog({ title: t.leaveTitle, body: [t.leaveBody], cancel: t.stay, actions: [{ label: t.leave, kind: 'danger', run: close }] })
  }

  // ── Dialogs ───────────────────────────────────────────────────────────────

  private openDialog(spec: DialogSpec): void {
    const active = this.shadowRoot?.activeElement
    this.dialogReturn = active instanceof HTMLElement ? active : null
    this.dialog = spec
  }

  private closeDialog(): void {
    if (this.dialogBusy) return
    this.dialog = null
    const back = this.dialogReturn
    this.dialogReturn = null
    if (back?.isConnected) void this.updateComplete.then(() => back.focus?.())
  }

  private async runDialog(action: DialogAction): Promise<void> {
    if (this.dialogBusy) return
    this.dialogBusy = true
    try {
      await action.run()
    } finally {
      this.dialogBusy = false
      this.closeDialog()
    }
  }

  /** Escape closes; Tab stays inside. */
  private onLayerKeydown(e: KeyboardEvent, close: () => void): void {
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
      return
    }
    if (e.key !== 'Tab') return
    const layer = e.currentTarget as HTMLElement
    const items = Array.from(layer.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, select, [tabindex]:not([tabindex="-1"])'))
    if (!items.length) return
    const first = items[0]!
    const last = items[items.length - 1]!
    const active = this.shadowRoot?.activeElement
    if (e.shiftKey && active === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  // ── Preview: the real <vio-reel> ──────────────────────────────────────────

  private async openPreview(): Promise<void> {
    const client = this.client
    const exp = this.exp
    if (!client || !exp) return
    // A host with a preview of its own takes over here. Asked before anything is awaited: it may open a window.
    const asked = new CustomEvent<StudioPreviewDetail>('vio-studio-preview', {
      detail: { experienceId: exp.id },
      bubbles: true,
      composed: true,
      cancelable: true,
    })
    if (!this.dispatchEvent(asked)) return
    const token = ++this.previewToken
    // The reel reads the products with the page's SDK: without it there is nothing to show.
    if (!pageSdk()) {
      this.preview = { status: 'nosdk' }
      return
    }
    this.preview = { status: 'loading' }
    try {
      const [doc] = await Promise.all([client.preview(exp.id), ensureReelElement()])
      if (token !== this.previewToken || !this.preview) return
      this.preview = { status: 'ready', doc: (doc ?? {}) as Record<string, unknown>, campaign: this.previewCampaign(exp) }
    } catch (e) {
      if (token !== this.previewToken || !this.preview) return
      this.preview = { status: 'error', message: errorText(this.t, this.fail('preview', e)) }
    }
  }

  /**
   * The reel shows nothing when the page declares ANOTHER campaign than the
   * experience's. A CMS page that does (a `data-vio-campaign` above the
   * editor) would get an empty preview, so the preview's reel then names the
   * experience's own campaign. Otherwise it names none.
   */
  private previewCampaign(exp: StudioExperience): string | undefined {
    if (exp.campaignId === null) return undefined
    let node: Element | null = this
    while (node) {
      const found = node.closest?.('[data-vio-campaign]')
      if (found) return found.getAttribute('data-vio-campaign') === String(exp.campaignId) ? undefined : String(exp.campaignId)
      const root = node.getRootNode() as ShadowRoot
      node = root && root.host ? root.host : null
    }
    return undefined
  }

  /**
   * A draft that runs an A/B test has no one player to preview: readers get
   * one of its two halves. The preview shows a half — A first — and the
   * buttons above it switch. (The reel in a preview splits nobody: it shows
   * the player of the document it is given.)
   */
  private previewDocument(doc: Record<string, unknown>): Record<string, unknown> {
    const test = fromExperiment(doc.experiment)
    const variant = test && experimentModes(test) ? (test.variants.find((v) => v.id === this.previewHalf) ?? test.variants[0]!) : null
    if (!variant) return doc
    // The same object for the same half: the reel loads again only when what it is given changes.
    if (this.previewShown?.doc !== doc || this.previewShown.half !== variant.id) {
      // As for a reader: the half's player, and the draft's own word on the first-time hints.
      const off = fromPlayer(doc.player).hints === false && variant.player.hints !== false
      this.previewShown = { doc, half: variant.id, shown: { ...doc, player: off ? { ...variant.player, hints: false } : variant.player } }
    }
    return this.previewShown.shown
  }
  private previewShown: { doc: Record<string, unknown>; half: string; shown: Record<string, unknown> } | null = null

  private renderPreviewHalves(): TemplateResult | typeof nothing {
    const preview = this.preview
    if (preview?.status !== 'ready') return nothing
    const test = fromExperiment(preview.doc.experiment)
    if (!test || !experimentModes(test)) return nothing
    const t = this.t
    const shown = test.variants.some((v) => v.id === this.previewHalf) ? this.previewHalf : test.variants[0]!.id
    return html`
      <div class="row" role="group" aria-label=${t.previewHalfLabel} data-preview-halves>
        <span class="muted">${t.previewSplit}</span>
        ${test.variants.map(
          (v) => html`<button
            type="button"
            class="btn small"
            data-preview-half=${v.id}
            aria-pressed=${v.id === shown ? 'true' : 'false'}
            @click=${() => (this.previewHalf = v.id)}
          >
            ${t.splitHalf(v.id.toUpperCase())}
          </button>`,
        )}
      </div>
    `
  }

  private closePreview(): void {
    this.previewToken++
    this.preview = null
    void this.updateComplete.then(() => this.focusIn('[data-action="preview"]'))
  }

  // ── Player ────────────────────────────────────────────────────────────────

  private get player(): HTMLVideoElement | null {
    return this.renderRoot.querySelector<HTMLVideoElement>('video[data-player]')
  }

  /** Wires the selected video's source into the player (HLS through the SDK's loader) and unwires the previous one. */
  private syncPlayer(): void {
    const el = this.player
    const url = el?.dataset.src ?? ''
    if (this.attached && (this.attached.el !== el || this.attached.url !== url)) this.detachPlayer()
    if (el && url && !this.attached) this.attached = { el, url, handle: attachSource(el, url) }
  }

  private detachPlayer(): void {
    const attached = this.attached
    this.attached = null
    if (attached) void attached.handle.then((source) => source.detach()).catch(() => undefined)
  }

  private onPlayerTime(e: Event): void {
    this.time = (e.currentTarget as HTMLVideoElement).currentTime || 0
  }

  private onPlayerDuration(e: Event): void {
    const el = e.currentTarget as HTMLVideoElement
    if (Number.isFinite(el.duration) && el.duration > 0) this.duration = el.duration
    this.time = el.currentTime || 0
  }

  private seek(seconds: number): void {
    const el = this.player
    if (!el || !Number.isFinite(seconds)) return
    el.currentTime = Math.max(0, seconds)
    this.time = el.currentTime || 0
  }

  // ── Render ────────────────────────────────────────────────────────────────

  override render(): TemplateResult | typeof nothing {
    const t = this.t
    if (!this.transport) return html`<p class="empty" role="note">${t.noTransport}</p>`
    switch (this.phase) {
      case 'idle':
        return nothing
      case 'loading':
        return html`<p class="empty" aria-busy="true">${t.loading}</p>`
      case 'missing':
      case 'failed':
        return html`
          <div class="empty" data-load-error>
            <p role="alert">${this.phase === 'missing' ? t.notFound : `${t.loadFailed} ${this.loadError ? errorText(t, this.loadError) : ''}`}</p>
            <div class="row" style="justify-content:center">
              ${this.phase === 'failed' ? html`<button type="button" class="btn" @click=${() => void this.load()}>${t.retry}</button>` : nothing}
              ${this.noClose ? nothing : html`<button type="button" class="btn" data-action="close" @click=${() => this.requestClose()}>${t.back}</button>`}
            </div>
          </div>
        `
      case 'deleted':
        return html`<p class="empty" role="status">${t.deletedNotice}</p>`
      default:
        return html`
          <div class="root" part="editor" role="group" aria-label=${t.editorLabel}>
            ${this.renderHeader()} ${this.renderNotices()} ${this.renderPlacement()}
            <div class="cols">${this.renderVideos()} ${this.renderSelected()}</div>
            ${this.renderBrand()} ${this.renderTexts()} ${this.renderPlayer()} ${this.renderTheme()} ${this.renderHistory()}
            <div class="danger-zone">
              <button type="button" class="btn danger" data-action="delete" @click=${() => this.askDelete()}>${t.deleteExperience}</button>
            </div>
          </div>
          ${this.renderPreview()} ${this.renderDialog()}
        `
    }
  }

  private renderHeader(): TemplateResult {
    const t = this.t
    const exp = this.exp!
    const dirty = this.dirty
    // Nothing to publish: the saved draft is what readers get. An unsaved change is "save first", as always.
    const isLive = !dirty && this.draftIsLive
    const titleErr = this.titleErrorText()
    return html`
      <header class="bar">
        ${this.noClose
          ? nothing
          : html`<button type="button" class="btn ghost" data-action="close" @click=${() => this.requestClose()}><span aria-hidden="true">←</span> ${t.back}</button>`}
        <div class="bar-main">
          <div class="bar-title">
            <input
              class="title-input"
              type="text"
              data-field="title"
              aria-label=${t.titleLabel}
              aria-invalid=${titleErr ? 'true' : 'false'}
              .value=${live(this.form.title)}
              @input=${(e: Event) => this.setTitle((e.target as HTMLInputElement).value)}
            />
            <span class="badge ${exp.publishedRevision === null ? '' : 'live'}" data-status-badge title=${t.versionHint(exp.version)}>
              ${exp.publishedRevision === null ? t.statusDraft : t.statusPublished(exp.publishedRevision)}
            </span>
            ${dirty ? html`<span class="badge warn" data-unsaved>${t.unsaved}</span>` : nothing}
            ${!dirty && exp.publishedRevision !== null && exp.unpublishedChanges === true
              ? html`<span class="badge warn" data-unpublished>${t.unpublishedChanges}</span>`
              : nothing}
          </div>
          ${titleErr ? html`<p class="field-error" role="alert">${titleErr}</p>` : nothing}
        </div>
        <div class="bar-actions">
          <button type="button" class="btn" data-action="preview" ?disabled=${dirty} title=${ifDefined(dirty ? t.saveFirst : undefined)} @click=${() => void this.openPreview()}>
            ${t.preview}
          </button>
          <button type="button" class="btn" data-action="save" ?disabled=${!dirty || this.saving} title=${t.saveShortcut} @click=${() => void this.save()}>
            ${this.saving ? t.saving : t.saveDraft}
          </button>
          <button
            type="button"
            class="btn primary"
            data-action="publish"
            ?disabled=${dirty || this.publishing || isLive}
            title=${ifDefined(dirty ? t.saveFirst : isLive ? t.nothingToPublish : undefined)}
            @click=${() => this.askPublish()}
          >
            ${this.publishing ? t.publishing : isLive ? t.published : t.publish}
          </button>
        </div>
      </header>
    `
  }

  private renderNotices(): TemplateResult {
    const t = this.t
    const dirty = this.dirty
    return html`
      ${this.stale
        ? html`
            <div class="notice warn" role="alert" data-stale>
              <strong>${t.staleTitle}</strong> ${dirty ? t.staleBody(this.stale.version) : t.staleClean}
              <div class="notice-actions">
                <button type="button" class="btn primary" data-action="reload" @click=${() => void this.reload()}>${t.reload}</button>
                ${dirty ? html`<button type="button" class="btn" data-action="overwrite" @click=${() => this.askOverwrite()}>${t.overwrite}</button>` : nothing}
              </div>
            </div>
          `
        : nothing}
      ${this.saveError ? html`<p class="notice error" role="alert" data-save-error>${this.saveError}</p>` : nothing}
      ${this.publishError
        ? html`<p class="notice error" role="alert" data-publish-error>${t.couldntPublish(this.publishError)} ${this.badProductIds.size ? t.badProducts : ''}</p>`
        : nothing}
      ${dirty && !this.stale ? html`<p class="hint">${t.saveHint}</p>` : nothing}
      <p class="status ${this.notice?.kind === 'error' ? 'error' : ''}" role="status" aria-live="polite" data-notice>${this.notice?.text ?? ''}</p>
    `
  }

  private renderPlacement(): TemplateResult | typeof nothing {
    if (!Array.isArray(this.slots)) return nothing
    const t = this.t
    const current = this.form.slotId
    const options = this.slots.map((s) => ({ id: Number(s.id), label: s.displayName?.trim() || s.name }))
    // The slot it already sits in, even when the host's list does not have it.
    if (current !== null && !options.some((o) => o.id === current)) {
      options.push({ id: current, label: this.exp?.slot?.id === current && this.exp.slot.name ? this.exp.slot.name : `#${current}` })
    }
    return html`
      <section class="section" data-placement>
        <label class="field">
          <span>${t.placement}</span>
          <select
            data-field="slot"
            @change=${(e: Event) => {
              const value = (e.target as HTMLSelectElement).value
              this.form.slotId = value === '' ? null : Number(value)
              this.touch()
            }}
          >
            <option value="" .selected=${current === null}>${t.placementNone}</option>
            ${options.map((o) => html`<option value=${String(o.id)} .selected=${o.id === current}>${o.label}</option>`)}
          </select>
          <span class="hint">${t.placementHint}</span>
        </label>
      </section>
    `
  }

  private renderVideos(): TemplateResult {
    const t = this.t
    const videos = this.videos
    const listError = this.errorFor('videos')
    return html`
      <section class="section" data-videos>
        <div class="section-head">
          <h2>${t.videos}</h2>
          <button type="button" class="btn small" data-action="add-video" ?disabled=${videos.length >= STUDIO_LIMITS.videos} @click=${() => this.addVideo()}>
            + ${t.addVideo}
          </button>
        </div>
        <p class="section-blurb">${t.videosBlurb(STUDIO_LIMITS.videos)}</p>
        ${videos.length === 0
          ? html`<p class="muted">${t.noVideos}</p>`
          : html`<ul class="videos">
              ${repeat(
                videos,
                (v) => v,
                (v, i) => this.renderVideoRow(v, i),
              )}
            </ul>`}
        ${listError ? html`<p class="field-error" role="alert">${listError}</p>` : nothing}
      </section>
    `
  }

  private renderMediaBadge(media: StudioMedia | null, job: Job | undefined): TemplateResult {
    const t = this.t
    if (job?.phase === 'creating') return html`<span class="badge warn">${t.mediaPreparing}</span>`
    if (job?.phase === 'uploading') return html`<span class="badge warn">${t.mediaUploading(Math.round((job.progress ?? 0) * 100))}</span>`
    if (job?.phase === 'processing') return html`<span class="badge warn">${t.mediaProcessing}</span>`
    if (job?.phase === 'error') return html`<span class="badge bad">${t.mediaError(job.error ?? t.processingFailed)}</span>`
    if (!media) return html`<span class="badge">${t.mediaNone}</span>`
    if (media.status === 'ready') return html`<span class="badge ok">${t.mediaReady}</span>`
    if (media.status === 'error') return html`<span class="badge bad">${t.mediaError(media.errorText || t.processingFailed)}</span>`
    return html`<span class="badge warn">${t.mediaPending}</span>`
  }

  private renderVideoRow(video: StudioVideo, i: number): TemplateResult {
    const t = this.t
    const n = i + 1
    const media = this.mediaOf(video.mediaId)
    const job = this.jobs.get(video)
    const busy = this.busyWith(video)
    const selected = video === this.current
    const idError = this.errorFor(`videos[${i}].id`)
    const titleErr = this.errorFor(`videos[${i}].title`)
    const showIdInput = this.editingId.has(video) || !!idError
    const name = video.title || video.id || String(n)
    return html`
      <li class="video" data-video=${video.id} ?data-selected=${selected}>
        <button type="button" class="pick" aria-pressed=${selected ? 'true' : 'false'} aria-label=${t.videoLabel(name)} @click=${() => this.select(i)}>
          ${media?.posterUrl ? html`<img src=${media.posterUrl} alt="" />` : html`<span aria-hidden="true">${n}</span>`}
        </button>
        <div class="video-main" @focusin=${() => this.select(i)}>
          <input
            type="text"
            data-field="video-title"
            aria-label=${t.videoTitleLabel(n)}
            aria-invalid=${titleErr ? 'true' : 'false'}
            placeholder=${t.videoTitlePlaceholder}
            .value=${live(video.title)}
            @input=${(e: Event) => this.setVideoTitle(video, (e.target as HTMLInputElement).value)}
          />
          ${titleErr ? html`<p class="field-error" role="alert">${titleErr}</p>` : nothing}
          <div class="video-id">
            <span>id</span>
            ${showIdInput
              ? html`<input
                  type="text"
                  class="mono"
                  data-field="video-id"
                  aria-label=${t.videoIdLabel(n)}
                  aria-invalid=${idError ? 'true' : 'false'}
                  .value=${live(video.id)}
                  @input=${(e: Event) => {
                    video.id = (e.target as HTMLInputElement).value.toLowerCase()
                    this.touch()
                  }}
                  @blur=${() => {
                    this.editingId.delete(video)
                    this.touch()
                  }}
                />`
              : html`<span class="mono" data-video-id>${video.id}</span>
                  <button
                    type="button"
                    class="link"
                    aria-label=${t.editId(n)}
                    title=${t.idHint}
                    @click=${() => {
                      this.editingId.add(video)
                      this.touch()
                      void this.updateComplete.then(() => this.renderRoot.querySelectorAll<HTMLElement>('.video')[i]?.querySelector<HTMLElement>('[data-field="video-id"]')?.focus())
                    }}
                  >
                    ✎
                  </button>`}
          </div>
          ${idError ? html`<p class="field-error" role="alert">${idError}</p>` : nothing}
          <div class="row" data-media-status>
            ${this.renderMediaBadge(media, job)}
            ${media?.durationSeconds != null && media.status === 'ready' ? html`<span class="muted">${Math.round(media.durationSeconds)} ${t.secondsUnit}</span>` : nothing}
          </div>
          ${job?.phase === 'uploading' ? html`<progress max="1" .value=${job.progress ?? 0}></progress>` : nothing}
          <div class="row">
            <input
              type="file"
              accept="video/*"
              tabindex="-1"
              aria-label=${t.fileLabel(name)}
              @change=${(e: Event) => {
                const input = e.target as HTMLInputElement
                const file = input.files?.[0]
                if (file) void this.upload(video, file)
                input.value = ''
              }}
            />
            <button
              type="button"
              class="btn small"
              data-action="upload"
              ?disabled=${busy}
              @click=${(e: Event) => ((e.currentTarget as HTMLElement).previousElementSibling as HTMLInputElement | null)?.click()}
            >
              ${t.uploadVideo}
            </button>
            <button type="button" class="btn small ghost" data-action="paste" ?disabled=${busy} @click=${() => this.openPaste(video)}>${t.pasteUrl}</button>
          </div>
          ${this.pasting === video ? this.renderPaste() : nothing}
        </div>
        <div class="video-order">
          <button type="button" class="btn icon ghost" aria-label=${t.moveVideoUp(n)} ?disabled=${i === 0} @click=${() => this.moveVideo(i, -1)}>↑</button>
          <button type="button" class="btn icon ghost" aria-label=${t.moveVideoDown(n)} ?disabled=${i === this.videos.length - 1} @click=${() => this.moveVideo(i, 1)}>
            ↓
          </button>
          <button type="button" class="btn icon ghost" aria-label=${t.removeVideo(name)} ?disabled=${busy} @click=${() => this.askRemoveVideo(video)}>✕</button>
        </div>
      </li>
    `
  }

  private renderPaste(): TemplateResult {
    const t = this.t
    return html`
      <form class="paste" data-paste novalidate @submit=${(e: Event) => void this.submitPaste(e)}>
        <strong>${t.pasteTitle}</strong>
        <span class="hint">${t.pasteBlurb}</span>
        <label class="field">
          <span>${t.videoUrl}</span>
          <input
            type="url"
            data-field="paste-src"
            placeholder="https://…/video.mp4"
            aria-invalid=${this.pasteErrors.src ? 'true' : 'false'}
            .value=${live(this.pasteSrc)}
            @input=${(e: Event) => (this.pasteSrc = (e.target as HTMLInputElement).value)}
          />
          ${this.pasteErrors.src ? html`<span class="field-error" role="alert">${this.pasteErrors.src}</span>` : nothing}
        </label>
        <label class="field">
          <span>${t.posterUrl}</span>
          <input
            type="url"
            data-field="paste-poster"
            placeholder="https://…/poster.jpg"
            aria-invalid=${this.pasteErrors.poster ? 'true' : 'false'}
            .value=${live(this.pastePoster)}
            @input=${(e: Event) => (this.pastePoster = (e.target as HTMLInputElement).value)}
          />
          ${this.pasteErrors.poster ? html`<span class="field-error" role="alert">${this.pasteErrors.poster}</span>` : html`<span class="hint">${t.posterHint}</span>`}
        </label>
        <div class="row">
          <button type="submit" class="btn small primary" ?disabled=${this.pasteBusy}>${t.useVideo}</button>
          <button type="button" class="btn small ghost" ?disabled=${this.pasteBusy} @click=${() => (this.pasting = null)}>${t.cancel}</button>
        </div>
      </form>
    `
  }

  private nameOf(productId: number): string {
    return this.catalogById.get(productId)?.name ?? this.t.productFallback(productId)
  }

  private renderSelected(): TemplateResult {
    const t = this.t
    const video = this.current
    if (!video) {
      return html`<section class="section selected" data-selected-video><p class="muted">${t.selectVideoHint}</p></section>`
    }
    const index = this.videos.indexOf(video)
    const media = this.mediaOf(video.mediaId)
    const url = media?.status === 'ready' ? media.playbackUrl : null
    const duration = this.duration || Number(media?.durationSeconds) || 0
    const activeId = activeCueProductId(video.cues, this.time)
    const name = video.title || video.id
    return html`
      <section class="section selected" data-selected-video>
        <div class="section-head"><h2>${t.selectedVideo(name)}</h2></div>
        <div class="selected-grid">
          <div class="player-col">
            ${url
              ? html`
                  ${keyed(
                    url,
                    html`<video
                      data-player
                      data-src=${url}
                      controls
                      playsinline
                      preload="metadata"
                      aria-label=${t.playerLabel(name)}
                      poster=${ifDefined(media?.posterUrl ?? undefined)}
                      @timeupdate=${(e: Event) => this.onPlayerTime(e)}
                      @seeked=${(e: Event) => this.onPlayerTime(e)}
                      @loadedmetadata=${(e: Event) => this.onPlayerDuration(e)}
                      @durationchange=${(e: Event) => this.onPlayerDuration(e)}
                    ></video>`,
                  )}
                  ${this.renderTimeline(video, duration)}
                `
              : html`<div class="player-empty" data-player-empty>
                  ${media ? (media.status === 'error' ? t.playerFailed(media.errorText || t.processingError) : t.playerProcessing) : t.playerEmpty}
                </div>`}
          </div>
          <div class="side">${this.renderProducts(video, index, activeId)} ${this.renderCues(video, index)}</div>
        </div>
        ${this.renderVideoBrand(video, index, name)}
      </section>
    `
  }

  /** The two fields of a brand: its name and its avatar's image, with the image beside them once it is an https one. */
  private renderBrandFields(
    brand: StudioBrand | null | undefined,
    path: string,
    set: (change: Partial<StudioBrand>) => void,
    labels: { name?: string; avatar?: string } = {},
  ): TemplateResult {
    const t = this.t
    const name = brand?.name ?? ''
    const logo = brand?.logoUrl ?? ''
    const nameError = this.errorFor(`${path}.name`)
    const logoError = this.errorFor(`${path}.logoUrl`) ?? (logo.trim() && !isHttpsUrl(logo.trim()) ? t.validation.image_https() : null)
    return html`
      <div class="brand-row">
        <div class="theme-grid">
          <label class="field">
            <span>${t.brandName}</span>
            <input
              type="text"
              data-brand-name
              maxlength=${STUDIO_LIMITS.brandName}
              aria-label=${ifDefined(labels.name)}
              aria-invalid=${nameError ? 'true' : 'false'}
              placeholder=${t.brandFromProfile}
              .value=${live(name)}
              @input=${(e: Event) => set({ name: (e.target as HTMLInputElement).value || null })}
            />
            ${nameError ? html`<span class="field-error" role="alert">${nameError}</span>` : nothing}
          </label>
          <label class="field">
            <span>${t.brandAvatar}</span>
            <input
              type="url"
              class="mono"
              data-brand-avatar
              aria-label=${ifDefined(labels.avatar)}
              aria-invalid=${logoError ? 'true' : 'false'}
              placeholder=${t.brandAvatarPlaceholder}
              .value=${live(logo)}
              @input=${(e: Event) => set({ logoUrl: (e.target as HTMLInputElement).value || null })}
            />
            ${logoError ? html`<span class="field-error" role="alert">${logoError}</span>` : html`<span class="hint">${t.brandAvatarHint}</span>`}
          </label>
        </div>
        ${logo.trim() && !logoError ? html`<span class="avatar-preview" data-avatar-preview><img src=${logo.trim()} alt="" /></span>` : nothing}
      </div>
    `
  }

  /** Whose reel it is: nothing said is the brand's own name and logo in Vio. */
  private renderBrand(): TemplateResult {
    const t = this.t
    return html`
      <details class="section" data-brand>
        <summary>${t.brand}</summary>
        <p class="section-blurb">${t.brandBlurb}</p>
        ${this.renderBrandFields(this.form.draft.brand, 'brand', (change) => this.setBrand(change))}
      </details>
    `
  }

  /** A video of another brand than the reel's (a shop that sells several). */
  private renderVideoBrand(video: StudioVideo, index: number, name: string): TemplateResult {
    const t = this.t
    const said = !!(video.brand?.name || video.brand?.logoUrl)
    return html`
      <details class="video-brand" data-video-brand ?open=${said}>
        <summary>${t.videoBrand}</summary>
        <p class="section-blurb">${t.videoBrandBlurb}</p>
        ${this.renderBrandFields(video.brand, `videos[${index}].brand`, (change) => this.setVideoBrand(video, change), {
          name: t.videoBrandNameLabel(name),
          avatar: t.videoBrandAvatarLabel(name),
        })}
      </details>
    `
  }

  /**
   * The reel's texts. An empty field is the player's own text (shown as the
   * placeholder); «Hide» is a text that is not shown at all.
   */
  private renderTexts(): TemplateResult {
    const t = this.t
    const labels = this.form.draft.labels
    return html`
      <details class="section" data-texts>
        <summary>${t.texts}</summary>
        <p class="section-blurb">${t.textsBlurb}</p>
        <div class="theme-grid">
          ${LABEL_KEYS.map((key) => {
            const value = labels[key]
            const hidden = value === ''
            const error = this.errorFor(`labels.${key}`)
            return html`<div class="text-row">
              <label class="field">
                <span>${t.textLabels[key]}</span>
                <input
                  type="text"
                  data-text=${key}
                  maxlength=${STUDIO_LIMITS.label}
                  aria-invalid=${error ? 'true' : 'false'}
                  placeholder=${hidden ? '' : PLAYER_TEXTS[key]}
                  ?disabled=${hidden}
                  .value=${live(value ?? '')}
                  @input=${(e: Event) => this.setLabel(key, (e.target as HTMLInputElement).value || null)}
                />
                ${error
                  ? html`<span class="field-error" role="alert">${error}</span>`
                  : key === 'sale'
                    ? html`<span class="hint">${t.textSaleHint}</span>`
                    : nothing}
              </label>
              <label class="hide">
                <input
                  type="checkbox"
                  data-text-hide=${key}
                  aria-label=${t.textHideLabel(t.textLabels[key])}
                  .checked=${hidden}
                  @change=${(e: Event) => this.setLabel(key, (e.target as HTMLInputElement).checked ? '' : null)}
                />
                ${t.textHide}
              </label>
            </div>`
          })}
        </div>
      </details>
    `
  }

  private renderTimeline(video: StudioVideo, duration: number): TemplateResult | typeof nothing {
    if (!duration) return nothing
    const t = this.t
    const pct = (seconds: number) => `${Math.min(100, Math.max(0, (seconds / duration) * 100))}%`
    const seekAt = (e: MouseEvent) => {
      const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
      if (box.width) this.seek(((e.clientX - box.left) / box.width) * duration)
    }
    return html`
      <div data-timeline>
        <div class="timeline" role="group" aria-label=${t.timeline} title=${t.seekHint} @click=${seekAt}>
          <span class="played" style=${`width:${pct(this.time)}`}></span>
          ${video.cues.map(
            (c) =>
              html`<button
                type="button"
                class="mark"
                style=${`left:${pct(c.at)}`}
                aria-label=${t.goToCue(this.nameOf(c.productId), cueTime(c.at))}
                title=${`${cueTime(c.at)} · ${this.nameOf(c.productId)}`}
                @click=${(e: Event) => {
                  e.stopPropagation()
                  this.seek(c.at)
                }}
              ></button>`,
          )}
          <span class="head" style=${`left:${pct(this.time)}`}></span>
        </div>
        <div class="timeline-times"><span>${cueTime(this.time)}</span><span>${cueTime(duration)}</span></div>
      </div>
    `
  }

  private renderProducts(video: StudioVideo, index: number, activeId: number | null): TemplateResult {
    const t = this.t
    const full = video.products.length >= STUDIO_LIMITS.products
    const listError = this.errorFor(`videos[${index}].products`)
    return html`
      <div data-products>
        <div class="sub-head">
          <h3>${t.products} <span class="count">${video.products.length}/${STUDIO_LIMITS.products}</span></h3>
        </div>
        ${video.products.length
          ? html`<ul class="products">
              ${repeat(
                video.products,
                (p) => p,
                (p, j) => this.renderProductRow(video, index, p, j, activeId === p.productId),
              )}
            </ul>`
          : nothing}
        ${listError ? html`<p class="field-error" role="alert">${listError}</p>` : nothing} ${this.renderPicker(video, full)}
      </div>
    `
  }

  private renderProductRow(video: StudioVideo, index: number, entry: StudioProductRef, j: number, active: boolean): TemplateResult {
    const t = this.t
    const product = this.catalogById.get(entry.productId)
    const name = product?.name ?? t.productFallback(entry.productId)
    const image = entry.imageOverrideUrl || product?.imageUrl || null
    // Refused by the last publish, or simply not in the catalogue publishing checks against.
    const flagged = this.badProductIds.has(entry.productId) || (this.catalog !== null && !product)
    const open = this.openProducts.has(entry)
    const base = `videos[${index}].products[${j}]`
    const rowError = this.errorFor(`${base}.productId`)
    const meta = [product?.sku, priceLabel(product?.price, product?.currency, t.locale), `ID ${entry.productId}`].filter(Boolean).join(' · ')
    return html`
      <li class="product" data-product-id=${entry.productId} ?data-active=${active} ?data-flagged=${flagged}>
        <div class="product-row">
          ${image ? html`<img class="thumb" src=${image} alt="" />` : html`<span class="thumb" aria-hidden="true"></span>`}
          <div class="product-text">
            <div class="product-name">
              <span>${name}</span>
              ${active ? html`<span class="badge now">${t.inVideoNow}</span>` : entry.imageOverrideUrl || entry.focal ? html`<span class="muted">${t.customImage}</span>` : nothing}
            </div>
            <div class="product-meta">${meta} ${flagged ? html`<span class="flag">${t.notInCatalogue}</span>` : nothing}</div>
          </div>
          <div class="product-actions">
            <button type="button" class="btn icon ghost" aria-label=${t.moveProductUp(name)} ?disabled=${j === 0} @click=${() => this.moveProduct(video, j, -1)}>↑</button>
            <button
              type="button"
              class="btn icon ghost"
              aria-label=${t.moveProductDown(name)}
              ?disabled=${j === video.products.length - 1}
              @click=${() => this.moveProduct(video, j, 1)}
            >
              ↓
            </button>
            <button
              type="button"
              class="btn small ghost"
              aria-label=${`${open ? t.done : t.editImage}: ${name}`}
              aria-expanded=${open ? 'true' : 'false'}
              @click=${() => {
                if (open) this.openProducts.delete(entry)
                else this.openProducts.add(entry)
                this.touch()
              }}
            >
              ${open ? t.done : t.editImage}
            </button>
            <button type="button" class="btn icon ghost" aria-label=${t.removeProduct(name)} @click=${() => this.removeProduct(video, j)}>✕</button>
          </div>
        </div>
        ${rowError ? html`<p class="field-error" role="alert">${rowError}</p>` : nothing} ${open ? this.renderProductEdit(entry, base, image) : nothing}
      </li>
    `
  }

  private renderProductEdit(entry: StudioProductRef, base: string, image: string | null): TemplateResult {
    const t = this.t
    const urlError = this.errorFor(`${base}.imageOverrideUrl`)
    const focalError = this.errorFor(`${base}.focal`)
    const x = entry.focal?.x ?? 0.5
    const y = entry.focal?.y ?? 0.5
    const setFocal = (focal: { x: number; y: number } | null) => {
      entry.focal = focal
      this.touch()
    }
    const pick = (e: MouseEvent) => {
      const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
      if (!box.width || !box.height) return
      setFocal({
        x: Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)),
        y: Math.min(1, Math.max(0, (e.clientY - box.top) / box.height)),
      })
    }
    return html`
      <div class="product-edit" data-product-edit>
        <label class="field">
          <span>${t.imageUrlLabel}</span>
          <input
            type="url"
            data-field="image-url"
            placeholder=${t.imageUrlPlaceholder}
            aria-invalid=${urlError ? 'true' : 'false'}
            .value=${live(entry.imageOverrideUrl ?? '')}
            @input=${(e: Event) => {
              entry.imageOverrideUrl = (e.target as HTMLInputElement).value || null
              this.touch()
            }}
          />
          ${urlError ? html`<span class="field-error" role="alert">${urlError}</span>` : nothing}
        </label>
        <div>
          <h3>${t.focalPoint}</h3>
          <div class="focal">
            <button type="button" class="focal-pad" aria-label=${t.focalSet} @click=${pick}>
              ${image ? html`<img src=${image} alt="" style=${`object-position:${x * 100}% ${y * 100}%`} />` : nothing}
              <span class="focal-dot" style=${`left:${x * 100}%;top:${y * 100}%`}></span>
            </button>
            <div class="focal-sliders">
              <label>
                <span>x</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  aria-label=${t.focalX}
                  .value=${live(String(x))}
                  @input=${(e: Event) => setFocal({ x: Number((e.target as HTMLInputElement).value), y })}
                />
                <output>${x.toFixed(2)}</output>
              </label>
              <label>
                <span>y</span>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  aria-label=${t.focalY}
                  .value=${live(String(y))}
                  @input=${(e: Event) => setFocal({ x, y: Number((e.target as HTMLInputElement).value) })}
                />
                <output>${y.toFixed(2)}</output>
              </label>
              ${entry.focal ? html`<button type="button" class="link" @click=${() => setFocal(null)}>${t.focalReset}</button>` : nothing}
            </div>
          </div>
          ${focalError ? html`<p class="field-error" role="alert">${focalError}</p>` : nothing}
        </div>
      </div>
    `
  }

  private renderPicker(video: StudioVideo, full: boolean): TemplateResult {
    const t = this.t
    if (this.catalogError) {
      const noChannel = this.catalogError.code === 'SPONSOR_MISSING_COMMERCE_KEY'
      return html`
        <div class="picker" data-picker>
          <p class="picker-note" role="alert">${noChannel ? t.catalogNoChannel : `${t.catalogFailed} ${errorText(t, this.catalogError)}`}</p>
          ${noChannel
            ? nothing
            : html`<p class="picker-note"><button type="button" class="btn small" @click=${() => void this.loadCatalog()}>${t.retry}</button></p>`}
        </div>
      `
    }
    if (this.catalog === null) return html`<div class="picker" data-picker><p class="picker-note" aria-busy="true">${t.catalogLoading}</p></div>`
    const picked = new Set(video.products.map((p) => p.productId))
    const found = searchCatalog(this.catalog, this.query)
    const shown = found.slice(0, PICKER_PAGE)
    return html`
      <div class="picker" data-picker>
        <div class="picker-search">
          <input
            type="search"
            data-field="product-search"
            aria-label=${t.searchLabel}
            placeholder=${t.searchProducts}
            .value=${live(this.query)}
            @input=${(e: Event) => (this.query = (e.target as HTMLInputElement).value)}
          />
        </div>
        ${shown.length === 0
          ? html`<p class="picker-note">${this.query.trim() ? t.noMatch : t.catalogEmpty}</p>`
          : html`<ul class="picker-list">
              ${repeat(
                shown,
                (p) => p.id,
                (p) => {
                  const already = picked.has(p.id)
                  const meta = [p.sku || `ID ${p.id}`, priceLabel(p.price, p.currency, t.locale)].filter(Boolean).join(' · ')
                  return html`<li>
                    <button
                      type="button"
                      class="picker-item"
                      data-catalog-id=${p.id}
                      aria-label=${already ? `${p.name} · ${t.added}` : t.addProduct(p.name)}
                      ?disabled=${already || full}
                      @click=${() => this.addProduct(video, p)}
                    >
                      ${p.imageUrl ? html`<img class="thumb" src=${p.imageUrl} alt="" loading="lazy" />` : html`<span class="thumb" aria-hidden="true"></span>`}
                      <span class="grow">
                        <span class="cue-name" style="display:block">${p.name}</span>
                        <span class="product-meta">${meta}</span>
                      </span>
                      <span class="muted" aria-hidden="true">${already ? t.added : '+'}</span>
                    </button>
                  </li>`
                },
              )}
            </ul>`}
        ${found.length > shown.length ? html`<p class="picker-note">${t.moreResults(shown.length)}</p>` : nothing}
      </div>
    `
  }

  private renderCues(video: StudioVideo, index: number): TemplateResult {
    const t = this.t
    const products = video.products
    const chosen = products.some((p) => String(p.productId) === this.cueProduct) ? this.cueProduct : products[0] ? String(products[0].productId) : ''
    const listError = this.errorFor(`videos[${index}].cues`)
    return html`
      <div data-cues>
        <div class="sub-head">
          <h3>${t.cues} <span class="count">${video.cues.length}/${STUDIO_LIMITS.cues}</span></h3>
          <span class="now-time" data-now>${cueTime(this.time)}</span>
        </div>
        ${products.length === 0
          ? html`<p class="muted">${t.cuesNeedProduct}</p>`
          : html`
              <div class="cue-add">
                <select data-field="cue-product" aria-label=${t.cueProduct} @change=${(e: Event) => (this.cueProduct = (e.target as HTMLSelectElement).value)}>
                  ${products.map(
                    (p) => html`<option value=${String(p.productId)} .selected=${String(p.productId) === chosen}>${this.nameOf(p.productId)}</option>`,
                  )}
                </select>
                <button
                  type="button"
                  class="btn small"
                  data-action="add-cue"
                  ?disabled=${!chosen || video.cues.length >= STUDIO_LIMITS.cues}
                  @click=${() => this.addCue(video, Number(chosen))}
                >
                  + ${t.addCue}
                </button>
              </div>
              ${video.cues.length === 0
                ? html`<p class="hint" style="margin-top:8px">${t.cuesHint}</p>`
                : html`<ul class="cue-list">
                    ${video.cues.map((cue, i) => {
                      const name = this.nameOf(cue.productId)
                      const error = this.errorFor(`videos[${index}].cues[${i}].at`) ?? this.errorFor(`videos[${index}].cues[${i}].productId`)
                      return html`<li class="cue" data-cue>
                        <span class="cue-name">${name}${error ? html`<span class="field-error" role="alert" style="display:block">${error}</span>` : nothing}</span>
                        <button type="button" class="cue-time" title=${t.seekHint} @click=${() => this.seek(cue.at)}>${cueTime(cue.at)}</button>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          aria-label=${t.cueTimeLabel(name)}
                          .value=${live(String(cue.at))}
                          @change=${(e: Event) => {
                            cue.at = Math.max(0, Number((e.target as HTMLInputElement).value) || 0)
                            this.sortCues(video)
                          }}
                        />
                        <span class="muted">${t.secondsUnit}</span>
                        <button
                          type="button"
                          class="btn icon ghost"
                          aria-label=${t.removeCue(name, cueTime(cue.at))}
                          @click=${() => {
                            video.cues.splice(i, 1)
                            this.touch()
                          }}
                        >
                          ✕
                        </button>
                      </li>`
                    })}
                  </ul>`}
            `}
        ${listError ? html`<p class="field-error" role="alert">${listError}</p>` : nothing}
      </div>
    `
  }

  /**
   * One choice: «Full screen» — with when it opens, as the page loads or when
   * the reader gets to the reel —, «Standard» (the reel in the article, its
   * videos one below the other) or, in an editor that sets them, «A/B test»:
   * readers split in two halves, each with one of those players. «Standard»
   * keeps which opening it was, so «Full screen» goes back to it.
   */
  private renderPlayer(): TemplateResult {
    const t = this.t
    const draft = this.form.draft
    const split = this.allowExperiments ? experimentModes(draft.experiment) : null
    const mode = playerMode(draft.player)
    const fixed = (value: StudioPlayerMode): boolean => !split && mode === value
    const opening = (value: StudioOpens, title: string, text: string) => html`
      <label class="check">
        <input type="radio" name="player-opens" data-player-mode=${value} .checked=${fixed(value)} @change=${() => this.setPlayer(playerOfMode(value))} />
        <span>
          <span class="check-title">${title}</span>
          <span class="muted">${text}</span>
        </span>
      </label>
    `
    const half = (index: 0 | 1, letter: string) => html`
      <label class="field">
        <span>${t.splitHalf(letter)}</span>
        <select
          data-split-half=${letter.toLowerCase()}
          aria-label=${t.splitHalfLabel(letter)}
          @change=${(e: Event) => this.setSplit(index, (e.target as HTMLSelectElement).value as StudioPlayerMode)}
        >
          ${(['load', 'view', 'off'] as const).map(
            (value) => html`<option value=${value} ?selected=${split?.[index] === value}>${{ load: t.splitFullscreenLoad, view: t.splitFullscreenView, off: t.splitStandard }[value]}</option>`,
          )}
        </select>
      </label>
    `
    return html`
      <details class="section" data-player-settings open>
        <summary>${t.player}</summary>
        <p class="section-blurb">${t.playerBlurb}</p>
        <div class="choices" role="radiogroup" aria-label=${t.player}>
          <div class="choice">
            <label class="check">
              <input
                type="radio"
                name="player-choice"
                data-player-choice="fullscreen"
                .checked=${!split && mode !== 'off'}
                @change=${() => this.setPlayer({ fullscreen: true })}
              />
              <span>
                <span class="check-title">${t.playerFullscreen}</span>
                <span class="muted">${t.playerFullscreenText}</span>
              </span>
            </label>
            <div class="choices sub" role="radiogroup" aria-label=${t.playerOpens}>
              ${opening('load', t.playerOpensLoad, t.playerOpensLoadText)} ${opening('view', t.playerOpensView, t.playerOpensViewText)}
            </div>
          </div>
          <label class="check">
            <input
              type="radio"
              name="player-choice"
              data-player-choice="standard"
              data-player-mode="off"
              .checked=${fixed('off')}
              @change=${() => this.setPlayer({ fullscreen: false })}
            />
            <span>
              <span class="check-title">${t.playerFullscreenNone}</span>
              <span class="muted">${t.playerFullscreenNoneText}</span>
            </span>
          </label>
          ${this.allowExperiments
            ? html`<div class="choice">
                <label class="check">
                  <input type="radio" name="player-choice" data-player-choice="split" .checked=${!!split} @change=${() => this.setSplit()} />
                  <span>
                    <span class="check-title">${t.playerSplit}</span>
                    <span class="muted">${t.playerSplitText}</span>
                  </span>
                </label>
                ${split
                  ? html`<div class="choices sub" data-split>
                      <div class="row halves">${half(0, 'A')} ${half(1, 'B')}</div>
                      <p class="muted" data-split-share>${t.splitShare} ${t.splitNew}</p>
                      ${split[0] === split[1] ? html`<p class="notice" role="status" data-split-same>${t.splitSame}</p>` : nothing}
                    </div>`
                  : nothing}
              </div>`
            : nothing}
        </div>
        ${!this.allowExperiments && experimentModes(draft.experiment) ? html`<p class="notice" role="note" data-split-running>${t.splitRunning}</p>` : nothing}
        <label class="check hints">
          <input
            type="checkbox"
            data-player-hints
            .checked=${draft.player.hints !== false}
            @change=${(e: Event) => this.setHints((e.target as HTMLInputElement).checked)}
          />
          <span>
            <span class="check-title">${t.playerHints}</span>
            <span class="muted">${t.playerHintsText}</span>
          </span>
        </label>
      </details>
    `
  }

  /** What a revision's readers got: its one player, or the two halves of its A/B test — and whether it went out without the first-time hints. */
  private revisionPlayerText(r: StudioRevision): string {
    const t = this.t
    const halves = experimentModes(r.experiment)
    const name = { load: t.splitFullscreenLoad, view: t.splitFullscreenView, off: t.splitStandard }
    const screen = halves
      ? t.splitSummary(name[halves[0]], name[halves[1]])
      : r.player
        ? { load: t.fullscreenLoad, view: t.fullscreenView, off: t.fullscreenOff }[playerMode(r.player)]
        : ''
    return [screen, r.player?.hints === false ? t.hintsOff : ''].filter(Boolean).join(', ')
  }

  private renderTheme(): TemplateResult {
    const t = this.t
    const theme = this.form.draft.theme
    const offered = new Set(THEME_TOKENS.map((token) => token.name))
    const others = Object.entries(theme).filter(([name]) => !offered.has(name))
    const listError = this.errorFor('theme')
    return html`
      <details class="section" data-theme>
        <summary>${t.theme}</summary>
        <p class="section-blurb">${t.themeBlurb}</p>
        <div class="theme-grid">
          ${THEME_TOKENS.map((token) => {
            const value = theme[token.name] ?? ''
            const error = this.errorFor(`theme.${token.name}`) ?? (value && !isThemeValue(value) ? t.validation.theme_value() : null)
            return html`<label class="field">
              <span>${t.themeTokens[token.key]}</span>
              <input
                type="text"
                class="mono"
                data-theme-token=${token.name}
                placeholder=${token.placeholder}
                aria-invalid=${error ? 'true' : 'false'}
                .value=${live(value)}
                @input=${(e: Event) => this.setTheme(token.name, (e.target as HTMLInputElement).value)}
              />
              ${error ? html`<span class="field-error" role="alert">${error}</span>` : html`<span class="hint mono">${token.name}</span>`}
            </label>`
          })}
        </div>
        ${listError ? html`<p class="field-error" role="alert">${listError}</p>` : nothing}
        ${others.length
          ? html`<div class="theme-others" data-theme-others>
              <p>${t.themeOthers}</p>
              <ul class="mono">
                ${others.map(([name, value]) => {
                  const error = this.errorFor(`theme.${name}`)
                  return html`<li>${name}: ${String(value)} ${error ? html`<span class="field-error">${error}</span>` : nothing}</li>`
                })}
              </ul>
            </div>`
          : nothing}
      </details>
    `
  }

  private publishedByText(by: string | null): string {
    if (by === 'management') return this.t.publishedByCms
    if (by === 'dashboard') return this.t.publishedByVio
    return by ?? ''
  }

  private renderHistory(): TemplateResult {
    const t = this.t
    const exp = this.exp!
    const revisions = exp.revisions ?? []
    return html`
      <details class="section" data-history>
        <summary>${t.history}</summary>
        <p class="section-blurb">${t.historyBlurb}</p>
        ${revisions.length === 0
          ? html`<p class="muted">${t.neverPublished}</p>`
          : html`<ul class="revisions">
              ${revisions.map((r) => {
                const current = r.number === exp.publishedRevision
                const meta = [
                  dateTimeText(t, r.publishedAt),
                  this.publishedByText(r.publishedBy),
                  r.videos != null ? t.videosCount(r.videos) : '',
                  // The configuration the revision went out with: what its numbers are read against.
                  this.revisionPlayerText(r),
                ]
                  .filter(Boolean)
                  .join(' · ')
                return html`<li data-revision=${r.number}>
                  <span class="grow">
                    <span>r${r.number}${current ? ` · ${t.live}` : ''}</span>
                    <span class="muted" style="display:block">${meta}</span>
                  </span>
                  ${current
                    ? nothing
                    : html`<button type="button" class="btn small" aria-label=${t.restoreRevision(r.number)} @click=${() => this.askRestore(r)}>${t.restore}</button>`}
                </li>`
              })}
            </ul>`}
      </details>
    `
  }

  private renderDialog(): TemplateResult | typeof nothing {
    const dialog = this.dialog
    if (!dialog) return nothing
    return html`
      <div class="scrim" data-dialog @keydown=${(e: KeyboardEvent) => this.onLayerKeydown(e, () => this.closeDialog())}>
        <div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="vio-studio-dialog-title" aria-describedby="vio-studio-dialog-body">
          <h2 id="vio-studio-dialog-title">${dialog.title}</h2>
          <div id="vio-studio-dialog-body">${dialog.body.map((line) => html`<p>${line}</p>`)}</div>
          <div class="dialog-actions">
            <button type="button" class="btn" data-cancel ?disabled=${this.dialogBusy} @click=${() => this.closeDialog()}>${dialog.cancel}</button>
            ${dialog.actions.map(
              (action) =>
                html`<button type="button" class="btn ${action.kind ?? ''}" data-confirm ?disabled=${this.dialogBusy} @click=${() => void this.runDialog(action)}>
                  ${action.label}
                </button>`,
            )}
          </div>
        </div>
      </div>
    `
  }

  /* The reel here has `no-shell`: the product page, the cart and the checkout
     would open UNDER this dialog. A host that wants a preview one can buy from
     shows the draft on a page of its own (`vio-studio-preview`). */
  private renderPreview(): TemplateResult | typeof nothing {
    const preview = this.preview
    if (!preview) return nothing
    const t = this.t
    return html`
      <div class="scrim" data-preview @keydown=${(e: KeyboardEvent) => this.onLayerKeydown(e, () => this.closePreview())}>
        <div class="dialog preview" role="dialog" aria-modal="true" aria-labelledby="vio-studio-preview-title">
          <div class="dialog-head">
            <h2 id="vio-studio-preview-title">${t.previewTitle(this.exp?.title ?? '')}</h2>
            <button type="button" class="btn small" data-cancel @click=${() => this.closePreview()}>${t.close}</button>
          </div>
          <p class="hint">${t.previewBlurb}</p>
          ${this.renderPreviewHalves()}
          ${preview.status === 'loading'
            ? html`<p class="muted" aria-busy="true">${t.previewLoading}</p>`
            : preview.status === 'nosdk'
              ? html`<p class="notice" data-preview-nosdk>${t.previewNeedsSdk}</p>`
              : preview.status === 'error'
                ? html`<p class="notice error" role="alert" data-preview-error>${t.previewFailed} ${preview.message}</p>`
                : html`<div class="preview-frame">
                    <vio-reel
                      preview
                      no-shell
                      style="--vio-reel-z: calc(var(--vio-studio-z, 10000) + 2)"
                      .experience=${this.previewDocument(preview.doc)}
                      vio-slot=${PREVIEW_SLOT}
                      vio-slot-name="Studio preview"
                      vio-campaign=${ifDefined(preview.campaign)}
                    ></vio-reel>
                  </div>`}
        </div>
      </div>
    `
  }
}

/**
 * `<vio-reel>` for the preview. A page that shows reels already has it; a
 * CMS page may not, and then the SDK's UI entry is loaded — the same module a
 * page imports to register the elements — and the reel through it, so there
 * is still ONE reel class. Asked for by name: the preview's reel is inside
 * this editor, where the page's own watch for a `<vio-reel>` does not look.
 */
async function ensureReelElement(): Promise<void> {
  if (typeof customElements === 'undefined' || customElements.get('vio-reel')) return
  const ui = await import('../../ui/index.js')
  await ui.loadVioReel()
}
