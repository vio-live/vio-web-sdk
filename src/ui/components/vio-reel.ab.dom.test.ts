// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { experienceCacheKey, readCachedExperience } from '../../core/experience.js'
import { resetExperiments } from '../../core/experiment.js'
import { resetCommerceShell } from '../commerce-shell.js'

/**
 * `<vio-reel>` and the A/B test of its player (Angelo, 2026-12-10): a reel in
 * Vio has one fixed player, or the split is on — then every reader of the
 * article gets one of its two halves, keeps it, and everything the reel
 * reports for them says which test and which half.
 *
 * Its own file, with its own copy of the reel's fake API (./vio-reel.dom.test.ts).
 */

/** jsdom here has no usable localStorage (opaque origin): a Map stands in. */
function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => Array.from(m.keys())[i] ?? null,
    get length() {
      return m.size
    },
  } as Storage
}

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = []
  observed: Element[] = []
  constructor(
    readonly cb: (entries: unknown[]) => void,
    readonly options: { rootMargin?: string } = {},
  ) {
    FakeIntersectionObserver.instances.push(this)
  }
  observe(el: Element): void {
    this.observed.push(el)
  }
  disconnected = false
  disconnect(): void {
    this.disconnected = true
  }
  show(ratio = 1): void {
    for (const target of this.observed) this.cb([{ target, isIntersecting: ratio > 0, intersectionRatio: ratio }])
  }
}

const ON_LOAD = { fullscreen: true, opens: 'load' }
const WHEN_REACHED = { fullscreen: true, opens: 'view' }
const OFF = { fullscreen: false, opens: 'load' }

/** The split: half A gets full screen as the page loads, half B the reel in the article. */
const split = (over: Record<string, unknown> = {}) => ({
  id: 'fullscreen-2026-12',
  variants: [
    { id: 'a', weight: 50, player: ON_LOAD },
    { id: 'b', weight: 50, player: OFF },
  ],
  ...over,
})

/** The document's own player is neither half: «when reached». */
const experience = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  id: 7,
  revision: 3,
  publishedAt: '2026-11-05T12:00:00.000Z',
  campaignId: 12,
  sponsorId: 1338,
  campaign: { id: 12, name: 'Careless Aller' },
  title: 'Slik styler du Careless',
  binding: { slot: null },
  theme: {},
  player: WHEN_REACHED,
  experiment: split(),
  videos: [
    {
      id: 'influencer',
      title: 'Se og shop',
      media: { mediaId: 1, provider: 'url', playbackUrl: 'https://v.test/a.mp4', dashUrl: null, posterUrl: 'https://v.test/a.jpg', durationSeconds: 12, width: 1080, height: 1920 },
      products: [
        { productId: 416052, imageOverrideUrl: null, focal: null },
        { productId: 416053, imageOverrideUrl: null, focal: null },
      ],
      cues: [],
    },
    {
      id: 'spray',
      title: null,
      media: { mediaId: 2, provider: 'url', playbackUrl: 'https://v.test/b.mp4', dashUrl: null, posterUrl: null, durationSeconds: 6, width: null, height: null },
      products: [{ productId: 416056, imageOverrideUrl: null, focal: null }],
      cues: [],
    },
  ],
  ...over,
})

const products = [
  { id: 416052, brand: 'Faves', title: 'Dr. Michael Zangani Skin Restore', price: { amount: 524, currency_code: 'NOK' }, images: [{ url: 'https://cdn.test/52.jpg' }], variants: [], options: [] },
  { id: 416053, brand: 'Faves', title: 'Hair spray', price: { amount: 299, currency_code: 'NOK' }, images: [{ url: 'https://cdn.test/53.jpg' }], variants: [], options: [] },
  { id: 416056, brand: 'Faves', title: 'Texture spray', price: { amount: 199, currency_code: 'NOK' }, images: [], variants: [], options: [] },
]

const events: Array<Record<string, any>> = []
const onAnalytics = (e: Event) => events.push((e as CustomEvent).detail)
let fetchMock: ReturnType<typeof vi.fn>
let storage: Storage

const apiKey = 'test-surface-key'

function answer(body: unknown, init: { status?: number; etag?: string } = {}) {
  return (url: unknown) =>
    Promise.resolve(
      String(url).includes('/v2/experiences/')
        ? new Response(init.status === 304 ? null : JSON.stringify(body), {
            status: init.status ?? 200,
            headers: { 'Content-Type': 'application/json', ...(init.etag ? { ETag: init.etag } : {}) },
          })
        : new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    )
}

beforeEach(() => {
  events.length = 0
  storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  resetExperiments()
  FakeIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn().mockResolvedValue(undefined) })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  fetchMock = vi.fn().mockImplementation(answer(experience(), { etag: 'W/"exp-7-r3"' }))
  vi.stubGlobal('fetch', fetchMock)
  Vio.init({ apiKey, eventsBase: 'https://events.test' })
  vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds: vi.fn().mockResolvedValue(products) } } } as any)
  window.addEventListener('vio:analytics', onAnalytics)
  // The auto listeners (`select_item` from a card, `cta_click` from a tap) live in the started manager.
  Vio.analytics.start({ host: 'replit' })
})

afterEach(() => {
  Vio.analytics.stop()
  Vio.configureDetail({ layout: null })
  window.removeEventListener('vio:analytics', onAnalytics)
  resetCommerceShell()
  unmountAll()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mountReel(props: Record<string, unknown> = {}) {
  const el = await mount<HTMLElement>('vio-reel', { experienceId: 7, ...props } as any)
  for (let i = 0; i < 5; i++) await settle(el)
  return el
}

const root = (el: HTMLElement) => (el as unknown as { renderRoot: ShadowRoot }).renderRoot
const stage = (el: HTMLElement) => (root(el) as ShadowRoot).host as HTMLElement
const cards = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.card')) as HTMLElement[]
const open = (el: HTMLElement) => (el as any).expanded === true && stage(el).parentNode === document.body
const show = (el: HTMLElement, ratio: number) => FakeIntersectionObserver.instances.filter((o) => !o.disconnected && o.observed.includes(el)).forEach((o) => o.show(ratio))
const wait = async (el: HTMLElement, ms: number) => {
  await new Promise((r) => setTimeout(r, ms))
  for (let i = 0; i < 3; i++) await settle(el)
}
/**
 * A page that knows its campaigns before the reel is there (the bootstrap is
 * in): `campaigns` are the active ones, each with the brand of the reel in
 * it; the first is the surface's default.
 */
async function pageWith(doc: unknown, campaigns: number[]) {
  const boot = {
    campaign: { id: campaigns[0], name: `Campaign ${campaigns[0]}` },
    campaigns: campaigns.map((id) => ({ id, name: `Campaign ${id}`, status: 'active', primarySponsor: { id: 1338, name: 'Faves' } })),
  }
  const experiences = answer(doc, { etag: 'W/"exp-7-r3"' })
  fetchMock.mockImplementation((url: unknown) =>
    String(url).includes('/v2/mobile/config')
      ? Promise.resolve(new Response(JSON.stringify(boot), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      : experiences(url),
  )
  await Vio.bootstrap()
}
/** The draw: below 0.5 half A, from it on half B. */
const draw = (roll: number) => vi.spyOn(Math, 'random').mockReturnValue(roll)
/** The player the reel on screen runs with, and the test it says. */
const playerOf = (el: HTMLElement) => (el as any).doc.player
const named = (name: string) => events.filter((e) => e.name === name)
const exposures = () => named('experiment_exposure').map((e) => [e.context.experiment_id, e.context.variant_id, e.context.experience_revision])
const kept = () => storage.getItem('vio.ab.fullscreen-2026-12')
/** Every half this browser stored. */
const halves = () => Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k) => k?.startsWith('vio.ab.'))
/** Half on screen for a second: the reel's impression. (One per session and slot: each test names its own.) */
const seen = (el: HTMLElement) => {
  vi.useFakeTimers()
  for (const io of FakeIntersectionObserver.instances.filter((o) => !o.disconnected)) io.cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }])
  vi.advanceTimersByTime(1_000)
  vi.useRealTimers()
}
/** What a new page of the same browser starts with: what was stored, nothing in memory. */
const nextPage = () => {
  unmountAll()
  resetExperiments()
  events.length = 0
}
/**
 * What every event of a reader in the test says. The revision too: the
 * numbers of a half are read from events that name the revision (> 0) next
 * to the test — one without it would not be counted.
 */
const IN_A = { experiment_id: 'fullscreen-2026-12', variant_id: 'a', experience_id: 7, experience_revision: 3 }
const IN_B = { experiment_id: 'fullscreen-2026-12', variant_id: 'b', experience_id: 7, experience_revision: 3 }

describe('vio-reel — the split: every reader gets one half’s player, chosen before the reel is drawn', () => {
  it('half A: full screen as the page loads — never the document’s own «when reached»', async () => {
    draw(0.2)
    const heard: boolean[] = []
    const hear = (e: Event) => heard.push((e as CustomEvent).detail.expanded)
    document.addEventListener('vio:reel-expanded', hear)
    const el = await mountReel()
    document.removeEventListener('vio:reel-expanded', hear)
    // Nothing said it is on screen: it did not wait for the reader to get to it.
    expect(open(el)).toBe(true)
    expect(heard).toEqual([true])
    expect(playerOf(el)).toEqual(ON_LOAD)
    expect((el as any).test).toEqual({ experimentId: 'fullscreen-2026-12', variantId: 'a' })
    expect(kept()).toBe('a')
  })

  it('half B: the reel stays in the article, its videos one below the other — it never takes the screen, not even for a moment', async () => {
    draw(0.8)
    const heard: boolean[] = []
    const hear = (e: Event) => heard.push((e as CustomEvent).detail.expanded)
    document.addEventListener('vio:reel-expanded', hear)
    const el = await mountReel()
    expect(open(el)).toBe(false)
    expect(playerOf(el)).toEqual(OFF)
    // On screen and the page at rest: the document's own «when reached» would open it now.
    show(el, 1)
    await wait(el, 450)
    document.removeEventListener('vio:reel-expanded', hear)
    expect(open(el)).toBe(false)
    expect(heard).toEqual([])
    expect(root(el).querySelector('.ctrl.expand')).toBeNull()
    expect(root(el).querySelectorAll('.surface')).toHaveLength(2)
    expect(kept()).toBe('b')
  })

  it('the document this browser keeps is the published one: the half is the reader’s, not the document’s', async () => {
    draw(0.8)
    const el = await mountReel()
    expect(playerOf(el)).toEqual(OFF)
    const stored = readCachedExperience(experienceCacheKey(apiKey, 7))!.experience
    expect(stored.player).toEqual(WHEN_REACHED)
    expect(stored.experiment).toEqual(split())
  })

  it('a reel without a test has one fixed player: the document’s, nothing drawn, nothing kept', async () => {
    fetchMock.mockImplementation(answer(experience({ experiment: null })))
    const random = draw(0.2)
    const el = await mountReel()
    expect(playerOf(el)).toEqual(WHEN_REACHED)
    expect((el as any).test).toBeNull()
    expect(open(el)).toBe(false)
    expect(halves()).toEqual([])
    expect(random).not.toHaveBeenCalled()
  })

  it('a test that is not whole is no test: the document’s own player for everyone', async () => {
    fetchMock.mockImplementation(answer(experience({ experiment: { id: 'fullscreen-2026-12', variants: [split().variants[0]] } })))
    const el = await mountReel()
    expect(playerOf(el)).toEqual(WHEN_REACHED)
    expect((el as any).test).toBeNull()
    expect(named('experiment_exposure')).toEqual([])
  })

  it('an editor’s preview is no reader: it shows the document’s own player, draws nothing, keeps nothing, reports nothing', async () => {
    const random = draw(0.8)
    // The page's own preview flag, and the draft's own document.
    const flagged = await mountReel({ preview: true })
    expect(playerOf(flagged)).toEqual(WHEN_REACHED)
    expect((flagged as any).test).toBeNull()
    unmountAll()
    const draft = await mountReel({ experienceId: 0, experience: { ...experience(), revision: null, preview: true } })
    expect(playerOf(draft)).toEqual(WHEN_REACHED)
    expect((draft as any).test).toBeNull()
    cards(draft)[0]!.click()
    await settle(draft)
    expect(random).not.toHaveBeenCalled()
    expect(halves()).toEqual([])
    expect(named('experiment_exposure')).toEqual([])
    expect(events.filter((e) => e.context?.experiment_id !== undefined || e.context?.variant_id !== undefined)).toEqual([])
  })

  it('the first-time hints turned off for the reel (`player.hints: false`) are off for the reader of either half', async () => {
    fetchMock.mockImplementation(answer(experience({ player: { ...WHEN_REACHED, hints: false } })))
    draw(0.2)
    expect(playerOf(await mountReel())).toEqual({ ...ON_LOAD, hints: false })
    nextPage()
    storage.clear()
    draw(0.8)
    expect(playerOf(await mountReel())).toEqual({ ...OFF, hints: false })
    // With them on, a half's player says nothing of them.
    nextPage()
    storage.clear()
    fetchMock.mockImplementation(answer(experience()))
    expect(playerOf(await mountReel())).toEqual(OFF)
  })

  it('the page’s own document (the `experience` property) is split like one from the service', async () => {
    draw(0.8)
    const el = await mountReel({ experienceId: 0, experience: experience() })
    expect(playerOf(el)).toEqual(OFF)
    expect(exposures()).toEqual([['fullscreen-2026-12', 'b', 3]])
  })
})

describe('vio-reel — the half is kept: once per browser and test', () => {
  it('the same half on the next page and the next visit, whatever the draw would say now', async () => {
    draw(0.8)
    expect(playerOf(await mountReel())).toEqual(OFF)
    nextPage()
    const again = draw(0.2)
    const el = await mountReel()
    expect(playerOf(el)).toEqual(OFF)
    expect(open(el)).toBe(false)
    expect(again).not.toHaveBeenCalled()
    expect(exposures()).toEqual([['fullscreen-2026-12', 'b', 3]])
  })

  it('a new test (another id) is a new draw, kept apart from the one before', async () => {
    draw(0.8)
    await mountReel()
    nextPage()
    draw(0.2)
    fetchMock.mockImplementation(answer(experience({ revision: 4, experiment: split({ id: 'fullscreen-2027-01' }) })))
    const el = await mountReel()
    expect(playerOf(el)).toEqual(ON_LOAD)
    expect((el as any).test).toEqual({ experimentId: 'fullscreen-2027-01', variantId: 'a' })
    // What this browser had from before (revision 3, the test of then, its half of it) was on screen first, and said so.
    expect(exposures()).toEqual([
      ['fullscreen-2026-12', 'b', 3],
      ['fullscreen-2027-01', 'a', 4],
    ])
    expect(kept()).toBe('b')
    expect(storage.getItem('vio.ab.fullscreen-2027-01')).toBe('a')
  })

  it('a browser that keeps nothing: the half holds for the page view, and the next page draws again', async () => {
    vi.stubGlobal('localStorage', {
      ...storage,
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    })
    draw(0.8)
    expect(playerOf(await mountReel())).toEqual(OFF)
    // The reel mounted again on the same page.
    unmountAll()
    draw(0.2)
    expect(playerOf(await mountReel())).toEqual(OFF)
    nextPage()
    expect(playerOf(await mountReel())).toEqual(ON_LOAD)
  })

  it('a host that asked for consent and has none yet: the reader is split and counted, and nothing is written to the device', async () => {
    Vio.analytics.stop()
    Vio.analytics.start({ host: 'replit', requireConsent: true })
    draw(0.8)
    const el = await mountReel()
    expect(playerOf(el)).toEqual(OFF)
    expect(exposures()).toEqual([['fullscreen-2026-12', 'b', 3]])
    expect(halves()).toEqual([])
  })
})

describe('vio-reel — everything the reel reports for a reader in the split says the test and the half', () => {
  /** A split whose half A behaves like the reel of the other tests (in the article until the reader gets to it), so its video plays where it is. */
  const inArticle = () => experience({ experiment: split({ variants: [{ id: 'a', weight: 50, player: WHEN_REACHED }, { id: 'b', weight: 50, player: OFF }] }) })

  /** The reel seen, its first video played for a while, a card and a button tapped. `noAutoplay`: nothing here starts or opens by itself. */
  async function playing(slot: string) {
    const el = await mountReel({ vioSlot: slot, noAutoplay: true })
    seen(el)
    for (let i = 0; i < 3; i++) await settle(el)
    const video = root(el).querySelectorAll('video')[0]!
    const at = (t: number, duration = 12) => {
      Object.defineProperty(video, 'currentTime', { configurable: true, value: t })
      Object.defineProperty(video, 'duration', { configurable: true, value: duration })
      video.dispatchEvent(new Event('timeupdate'))
    }
    video.dispatchEvent(new Event('play'))
    video.dispatchEvent(new Event('playing'))
    video.dispatchEvent(new Event('loadeddata'))
    for (let t = 0; t <= 3.5; t += 0.5) at(t)
    video.dispatchEvent(new Event('pause'))
    // A card: the product page opens (`select_item`) and the tap is reported (`cta_click`).
    cards(el)[1]!.click()
    for (let i = 0; i < 3; i++) await settle(el)
    ;(root(el).querySelector('.ctrl.sound') as HTMLElement).click()
    await settle(el)
    return el
  }
  /** The events of the reel: the ones that name its experience. */
  const ofTheReel = () => events.filter((e) => e.context?.experience_id === 7)

  it('the exposure, the impression, the videos, the list, the product click and every tap — `experiment_id` and `variant_id`', async () => {
    await pageWith(inArticle(), [12])
    draw(0.2)
    await playing('reel-ab-a')
    const names = new Set(ofTheReel().map((e) => e.name))
    for (const name of ['experiment_exposure', 'component_impression', 'video_start', 'video_progress', 'video_watch', 'view_item_list', 'select_item', 'cta_click']) {
      expect(names.has(name), name).toBe(true)
    }
    for (const e of ofTheReel()) expect(e.context, e.name).toMatchObject(IN_A)
    // The exposure names the campaign and the brand every other event of the reel names: a read by campaign, or
    // filtered by brand, that counted the reader's plays and taps but not their assignment would have no base.
    const exposure = named('experiment_exposure')[0]!.context
    expect([exposure.campaign_id, exposure.sponsor_id]).toEqual([12, 1338])
    for (const e of ofTheReel()) {
      expect([e.name, e.context.campaign_id, e.context.sponsor_id]).toEqual([e.name, exposure.campaign_id, exposure.sponsor_id])
    }
    // Both kinds of tap, each from the reel.
    const taps = named('cta_click').map((e) => e.context)
    expect(taps.map((c) => [c.cta, c.cta_location])).toEqual([
      ['reel_product', 'reel'],
      ['reel_sound_on', 'reel'],
    ])
    // With the player the half got next to it.
    expect(named('component_impression')[0]!.props).toMatchObject({ fullscreen: true, fullscreen_opens: 'view' })
  })

  it('the other half says its own', async () => {
    fetchMock.mockImplementation(answer(inArticle()))
    draw(0.8)
    await playing('reel-ab-b')
    expect(ofTheReel().length).toBeGreaterThan(5)
    for (const e of ofTheReel()) expect(e.context, e.name).toMatchObject(IN_B)
    const impression = named('component_impression')[0]!.props
    expect(impression).toMatchObject({ fullscreen: false })
    expect('fullscreen_opens' in impression).toBe(false)
  })

  it('a reel without a test says neither, and sends no exposure', async () => {
    fetchMock.mockImplementation(answer(experience({ experiment: null })))
    await playing('reel-ab-none')
    expect(ofTheReel().length).toBeGreaterThan(5)
    for (const e of ofTheReel()) {
      expect(e.context, e.name).not.toHaveProperty('experiment_id')
      expect(e.context, e.name).not.toHaveProperty('variant_id')
    }
    expect(named('experiment_exposure')).toEqual([])
  })

  it('the page hears the half too: the tap and the product click say `experimentId` and `experimentVariantId`', async () => {
    fetchMock.mockImplementation(answer(inArticle()))
    draw(0.8)
    const el = await mountReel()
    const heard: Array<Record<string, unknown>> = []
    el.addEventListener('vio:cta-click', (e) => heard.push((e as CustomEvent).detail))
    el.addEventListener('vio:product-click', (e) => heard.push((e as CustomEvent).detail))
    cards(el)[0]!.click()
    await settle(el)
    expect(heard).toHaveLength(2)
    for (const detail of heard) {
      expect(detail).toMatchObject({ experienceId: 7, experimentId: 'fullscreen-2026-12', experimentVariantId: 'b' })
      // `variantId` in these details is the product's variant: the reel says none.
      expect(detail).not.toHaveProperty('variantId')
    }
  })
})

describe('vio-reel — `experiment_exposure`: once per page view, when the half is chosen', () => {
  it('sent as soon as the reel has its document — before it is on screen, before its impression — with the reel, the revision and who gets the credit', async () => {
    await pageWith(experience(), [12])
    draw(0.8)
    const el = await mountReel({ vioSlot: 'reel-ab-exposure' })
    // Nobody has seen the reel: half B keeps it down in the article, and the reader may never scroll to it.
    expect(named('component_impression')).toEqual([])
    const sent = named('experiment_exposure')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.context).toMatchObject({
      ...IN_B,
      experience_id: 7,
      experience_revision: 3,
      campaign_id: 12,
      sponsor_id: 1338,
      component_template_id: 'reel',
      location_id: 'reel-ab-exposure',
    })
    // The impression comes after, when it is seen.
    seen(el)
    const order = events.map((e) => e.name).filter((n) => n === 'experiment_exposure' || n === 'component_impression')
    expect(order).toEqual(['experiment_exposure', 'component_impression'])
    // And it credits who the exposure credited: same reel, revision, campaign, brand and place.
    const credit = (c: Record<string, unknown>) => [c.experience_id, c.experience_revision, c.campaign_id, c.sponsor_id, c.location_id, c.component_template_id]
    expect(credit(named('component_impression')[0]!.context)).toEqual(credit(sent[0]!.context))
    expect(credit(sent[0]!.context)).toEqual([7, 3, 12, 1338, 'reel-ab-exposure', 'reel'])
  })

  it('the campaign it names is the one the reel’s other events name: what the page resolves, not blindly the document’s own', async () => {
    // The experience belongs to campaign 12, which this page no longer runs: the brand's active campaign here is 31,
    // and that is where the reel's impression and plays are credited. An exposure under 12 would leave the campaign
    // that has the plays with no reader assigned.
    await pageWith(experience(), [31])
    draw(0.2)
    const el = await mountReel({ vioSlot: 'reel-ab-campaign', noAutoplay: true })
    seen(el)
    for (let i = 0; i < 3; i++) await settle(el)
    ;(root(el).querySelector('.ctrl.sound') as HTMLElement).click()
    await settle(el)
    const ofTheReel = events.filter((e) => e.context?.experience_id === 7)
    expect(ofTheReel.map((e) => e.name)).toEqual(expect.arrayContaining(['experiment_exposure', 'component_impression', 'cta_click']))
    for (const e of ofTheReel) expect([e.name, e.context.campaign_id, e.context.sponsor_id]).toEqual([e.name, 31, 1338])
  })

  it('before the page’s campaigns are known it names the experience’s own campaign, as the reel’s taps do', async () => {
    // No bootstrap yet (a returning reader's stored reel is adopted at once): nothing to resolve against.
    draw(0.2)
    const el = await mountReel({ vioSlot: 'reel-ab-early', noAutoplay: true })
    ;(root(el).querySelector('.ctrl.sound') as HTMLElement).click()
    await settle(el)
    const exposure = named('experiment_exposure')[0]!.context
    const tap = named('cta_click')[0]!.context
    expect([exposure.campaign_id, exposure.sponsor_id]).toEqual([12, 1338])
    expect([tap.campaign_id, tap.sponsor_id]).toEqual([12, 1338])
  })

  it('not twice in a page view: the reel mounted again, or a newer revision of the same test taking its place', async () => {
    draw(0.8)
    await mountReel()
    unmountAll()
    await mountReel()
    expect(exposures()).toEqual([['fullscreen-2026-12', 'b', 3]])

    // A reader who has revision 3 from before, and revision 4 — the same test — published since.
    nextPage()
    let arrive: (body: unknown, init?: { status?: number; etag?: string }) => void = () => {}
    fetchMock.mockImplementation((url: unknown) =>
      String(url).includes('/v2/experiences/')
        ? new Promise((resolve) => {
            arrive = (body, init = {}) => resolve(answer(body, init)(url))
          })
        : Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })),
    )
    const el = await mountReel()
    expect((el as any).doc.revision).toBe(3)
    expect(exposures()).toEqual([['fullscreen-2026-12', 'b', 3]])
    arrive(experience({ revision: 4 }), { etag: 'W/"exp-7-r4"' })
    for (let i = 0; i < 6; i++) await settle(el)
    expect((el as any).doc.revision).toBe(4)
    // The same half, the same exposure.
    expect(playerOf(el)).toEqual(OFF)
    expect((el as any).test).toEqual({ experimentId: 'fullscreen-2026-12', variantId: 'b' })
    expect(exposures()).toEqual([['fullscreen-2026-12', 'b', 3]])
  })

  it('a different test in the same page view is a new exposure', async () => {
    draw(0.8)
    await mountReel()
    unmountAll()
    fetchMock.mockImplementation(answer(experience({ revision: 4, experiment: split({ id: 'fullscreen-2027-01' }) })))
    await mountReel()
    expect(exposures()).toEqual([
      ['fullscreen-2026-12', 'b', 3],
      ['fullscreen-2027-01', 'b', 4],
    ])
  })
})

describe('vio-reel — a product page opened from the reel keeps its own test, and the reel’s stays the reel’s', () => {
  it('the product page’s layout says its own `experiment_id` / `variant_id`; the click that opened it and the taps of the reel say the reel’s', async () => {
    Vio.configureDetail({
      layout: { id: 'pdp-short', revision: '2', sections: ['title', 'price', 'options', 'purchase'], experimentId: 'pdp-2026-12', variantId: 'short' },
    })
    draw(0.8)
    const el = await mountReel()
    cards(el)[0]!.click()
    const page = document.querySelector('vio-product-detail') as HTMLElement
    for (let i = 0; i < 5; i++) await settle(page)
    expect(page.hasAttribute('open')).toBe(true)
    // A button of the product page.
    const button = (page as unknown as { renderRoot: ShadowRoot }).renderRoot.querySelector('[data-vio-cta]') as HTMLElement
    button.click()
    for (let i = 0; i < 3; i++) await settle(page)
    // And one of the reel, after the product page was open.
    ;(root(el).querySelector('.ctrl.sound') as HTMLElement).click()
    await settle(el)

    const ofThePage = events.filter((e) => e.context?.layout_id === 'pdp-short')
    expect(ofThePage.map((e) => e.name)).toContain('view_item')
    expect(ofThePage.some((e) => e.name === 'cta_click' && e.context.cta_location === 'detail')).toBe(true)
    for (const e of ofThePage) expect(e.context, e.name).toMatchObject({ experiment_id: 'pdp-2026-12', variant_id: 'short' })

    const ofTheReel = events.filter((e) => e.context?.experience_id === 7)
    expect(ofTheReel.map((e) => e.name)).toEqual(expect.arrayContaining(['experiment_exposure', 'select_item', 'cta_click']))
    for (const e of ofTheReel) {
      expect(e.context, e.name).toMatchObject(IN_B)
      expect(e.context, e.name).not.toHaveProperty('layout_id')
    }
    // Nothing says both, and nothing of the product page says the reel's.
    expect(events.filter((e) => e.context?.experiment_id === 'fullscreen-2026-12' && e.context?.layout_id !== undefined)).toEqual([])
    expect(events.filter((e) => e.context?.experiment_id === 'pdp-2026-12' && e.context?.experience_id !== undefined)).toEqual([])
  })
})
