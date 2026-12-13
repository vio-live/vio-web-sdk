// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { experienceCacheKey, readCachedExperience } from '../../core/experience.js'
import { SHELL_ATTR, resetCommerceShell } from '../commerce-shell.js'
import { pageScrollLocks } from '../page-scroll-lock.js'
import { connectionHeld, resetConnection } from '../../core/connection.js'
import { resetHlsPrefetch } from '../hls.js'
import { REEL_COVER_WATCH_MS, REEL_HINT_MS, REEL_HINT_REST_MS, REEL_HINT_SEEN_MS, REEL_HINT_TRIES, REEL_SOUND_OFFER_MS } from './vio-reel.js'
import { reelHintKey, resetReelHints } from './reel-hints.js'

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

/**
 * `<vio-reel>` against a fake API and a fake commerce client (ADR-0042):
 * what it renders, what it refuses, what it caches and what it reports.
 */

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
  /** Recorded only: the tests that fire every observer by hand still reach this one. */
  disconnected = false
  disconnect(): void {
    this.disconnected = true
  }
  /** What it observes is on screen (ratio) — or not. */
  show(ratio = 1): void {
    for (const target of this.observed) this.cb([{ target, isIntersecting: ratio > 0, intersectionRatio: ratio }])
  }
}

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
  theme: { '--vio-color-accent': '#ff0066' },
  // The reel of these tests starts in the article: it opens when the reader gets to it. A reel that
  // opens when the page loads — what a document that does not say reads as — has its own tests.
  player: { fullscreen: true, opens: 'view' },
  videos: [
    {
      id: 'influencer',
      title: 'Se og shop',
      media: { mediaId: 1, provider: 'url', playbackUrl: 'https://v.test/a.mp4', dashUrl: null, posterUrl: 'https://v.test/a.jpg', durationSeconds: 12, width: 1080, height: 1920 },
      products: [
        { productId: 416052, imageOverrideUrl: 'https://cdn.test/override.jpg', focal: { x: 0.5, y: 0.2 } },
        { productId: 416053, imageOverrideUrl: null, focal: null },
      ],
      cues: [
        { productId: 416052, at: 2 },
        { productId: 416053, at: 8 },
      ],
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

// `options` too: a card's click now opens the product page the reel brings, which draws the product.
const products = [
  { id: 416052, brand: 'Faves', title: 'Dr. Michael Zangani Skin Restore', price: { amount: 524, currency_code: 'NOK' }, images: [{ url: 'https://cdn.test/52.jpg' }], variants: [], options: [] },
  { id: 416053, brand: 'Faves', title: 'Hair spray', price: { amount: 299, currency_code: 'NOK' }, images: [{ url: 'https://cdn.test/53.jpg' }], variants: [], options: [] },
  { id: 416056, brand: 'Faves', title: 'Texture spray', price: { amount: 199, currency_code: 'NOK' }, images: [], variants: [], options: [] },
]

const events: Array<Record<string, any>> = []
const onAnalytics = (e: Event) => events.push((e as CustomEvent).detail)
let fetchMock: ReturnType<typeof vi.fn>
let getByIds: ReturnType<typeof vi.fn>
let play: ReturnType<typeof vi.fn>
/**
 * Every video asked to play, in order, and whether it was the one on screen
 * when it was asked. One that was not is a neighbour the reel starts in
 * silence to have it ready (`prime`): never a play for the reader.
 */
let plays: Array<{ index: string | undefined; onScreen: boolean }>

const apiKey = 'test-surface-key'

/** The experience endpoint answers `body`; every other fetch (slot declaration, analytics) gets an empty 200. A fresh Response per call: a body reads once. */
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
const failing = () => (url: unknown) =>
  String(url).includes('/v2/experiences/') ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response('{}', { status: 200 }))

beforeEach(() => {
  events.length = 0
  vi.stubGlobal('localStorage', memoryStorage())
  FakeIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  play = vi.fn().mockResolvedValue(undefined)
  plays = []
  Object.defineProperty(HTMLMediaElement.prototype, 'play', {
    configurable: true,
    value: function (this: HTMLVideoElement) {
      plays.push({ index: this.dataset.index, onScreen: this.dataset.slot === 'active' })
      return play.apply(this)
    },
  })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  fetchMock = vi.fn().mockImplementation(answer(experience(), { etag: 'W/"exp-7-r3"' }))
  vi.stubGlobal('fetch', fetchMock)
  Vio.init({ apiKey, eventsBase: 'https://events.test' })
  getByIds = vi.fn().mockResolvedValue(products)
  vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds } } } as any)
  window.addEventListener('vio:analytics', onAnalytics)
})

afterEach(() => {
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

/** Where the reel draws: its own view, inside the element — or on document.body while it covers the screen. */
const root = (el: HTMLElement) => (el as unknown as { renderRoot: ShadowRoot }).renderRoot
const stage = (el: HTMLElement) => (root(el) as ShadowRoot).host as HTMLElement
/** The cards of the video on screen. */
const cards = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.card')) as HTMLElement[]
/** What the experience on screen is called (the reel's own label; over the video the reader sees the video's title). */
const titled = (el: HTMLElement) => root(el).querySelector('.surface')?.getAttribute('aria-label') ?? ''
/** «1/2»: which video is on screen, of how many. */
const position = (el: HTMLElement) => (root(el).querySelector('.pos')?.textContent ?? '').replace('Video ', '').trim()
const apiCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).includes('/v2/experiences/'))

describe('vio-reel — what it shows', () => {
  it('fetches the experience with the surface key, the products with the sponsor and campaign, and renders videos and cards', async () => {
    const el = await mountReel()
    expect(apiCalls()).toHaveLength(1)
    const [url, init] = apiCalls()[0]!
    expect(String(url)).toBe('https://api-staging.vio.live/v2/experiences/7')
    expect((init as RequestInit).headers).toMatchObject({ 'X-API-Key': apiKey })
    expect(Vio.commerceFor).toHaveBeenCalledWith(1338, { campaignId: 12 })
    expect(getByIds).toHaveBeenCalledWith({ product_ids: [416052, 416053, 416056], currency: 'NOK', image_size: 'large' })

    // In the article one video is drawn — the one on screen — of the two the experience has.
    const videos = root(el).querySelectorAll('video')
    expect(videos).toHaveLength(1)
    expect(position(el)).toBe('1/2')
    expect(videos[0]!.getAttribute('poster')).toBe('https://v.test/a.jpg')
    expect(videos[0]!.getAttribute('preload')).toBe('auto')
    expect(videos[0]!.hasAttribute('loop')).toBe(true)
    expect(videos[0]!.hasAttribute('playsinline')).toBe(true)
    // The brand's name is not known here (no bootstrap); the video's title is over it.
    expect(root(el).querySelector('.title')!.textContent).toBe('Se og shop')
    expect(root(el).querySelector('.label')!.textContent).toBe('Direkte kjøp')
    expect(root(el).querySelector('.how-many')!.textContent).toBe('2 produkter')

    const first = cards(el)
    expect(first).toHaveLength(2)
    expect(first[0]!.textContent).toContain('Dr. Michael Zangani Skin Restore')
    expect(first[0]!.textContent).toContain('524')
    // The editor's image wins over the catalogue's, with its focal point.
    const img = first[0]!.querySelector('img')!
    expect(img.getAttribute('src')).toBe('https://cdn.test/override.jpg')
    expect(img.getAttribute('style')).toContain('object-position:50% 20%')
    expect(first[1]!.querySelector('img')!.getAttribute('src')).toBe('https://cdn.test/53.jpg')
    // Theme tokens land on the element, nothing else.
    expect(el.style.getPropertyValue('--vio-color-accent')).toBe('#ff0066')
  })

  it('plays the video on screen (muted) and wires only it; away from the screen it pauses', async () => {
    const el = await mountReel()
    // The playback observer watches the reel itself (is it on the page's screen?). The analytics impression
    // observer watches the reel too, so every observer of the element is told.
    const ios = FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el))
    expect(ios.length).toBeGreaterThanOrEqual(1)
    const io = { show: (ratio = 1) => ios.forEach((o) => o.show(ratio)) }
    io.show(1)
    for (let i = 0; i < 3; i++) await settle(el)
    const videos = root(el).querySelectorAll('video')
    expect(videos).toHaveLength(1)
    expect(videos[0]!.getAttribute('src')).toBe('https://v.test/a.mp4')
    expect(videos[0]!.muted).toBe(true)
    expect(play).toHaveBeenCalled()
    // view_item_list for the video that became active, with its products and the experience ids.
    const lists = events.filter((e) => e.name === 'view_item_list')
    expect(lists).toHaveLength(1)
    expect(lists[0]!.props).toMatchObject({ experience_id: 7, video_id: 'influencer', revision: 3 })
    expect(lists[0]!.commerce.items.map((i: any) => i.product_id)).toEqual(['416052', '416053'])
    expect(lists[0]!.context).toMatchObject({ sponsor_id: 1338, component_template_id: 'reel' })

    // The reader goes on to the second video: it takes the first one's place, and the first holds no stream open.
    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/2')
    const now = root(el).querySelectorAll('video')
    expect(now).toHaveLength(1)
    expect(now[0]!.getAttribute('src')).toBe('https://v.test/b.mp4')
    expect(cards(el).map((c) => c.dataset.product)).toEqual(['416056'])
    expect(events.filter((e) => e.name === 'view_item_list')).toHaveLength(2)
    // The last video is not an end: the arrow goes on to the first (see «the videos are a ring»).
    expect((root(el).querySelector('.ctrl.next') as HTMLButtonElement).disabled).toBe(false)

    // Scrolled away from the reel: everything pauses; back: it plays again.
    const pause = HTMLMediaElement.prototype.pause as ReturnType<typeof vi.fn>
    pause.mockClear()
    io.show(0)
    expect(pause).toHaveBeenCalled()
  })

  it('draws the videos before the products are in; the cards fill when they arrive, and the list is reported then', async () => {
    let arrive!: (list: unknown) => void
    getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const el = await mountReel()
    expect(root(el).querySelectorAll('video')).toHaveLength(1)
    expect(cards(el).map((c) => c.classList.contains('loading'))).toEqual([true, true])
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    // The video does not wait for them.
    expect(root(el).querySelector('video')!.getAttribute('src')).toBe('https://v.test/a.mp4')
    expect(play).toHaveBeenCalled()
    expect(events.filter((e) => e.name === 'view_item_list')).toHaveLength(0)

    arrive(products)
    for (let i = 0; i < 3; i++) await settle(el)
    expect(cards(el).map((c) => c.classList.contains('loading'))).toEqual([false, false])
    expect(cards(el)[1]!.textContent).toContain('Hair spray')
    const lists = events.filter((e) => e.name === 'view_item_list')
    expect(lists).toHaveLength(1)
    expect(lists[0]!.commerce.items.map((i: any) => i.name)).toEqual(['Dr. Michael Zangani Skin Restore', 'Hair spray'])
  })

  it('a reel far from the screen downloads no video; near it the first one is wired, and only on screen it plays', async () => {
    const el = await mountReel()
    const ios = FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el))
    const near = ios.find((o) => o.options.rootMargin)!
    expect(near).toBeTruthy()
    ios.forEach((o) => o.show(0))
    await new Promise((r) => setTimeout(r, 500))
    await settle(el)
    const first = root(el).querySelector('video')!
    expect(first.getAttribute('src')).toBeNull()
    expect(play).not.toHaveBeenCalled()

    near.show(1)
    await settle(el)
    expect(first.getAttribute('src')).toBe('https://v.test/a.mp4')
    expect(play).not.toHaveBeenCalled()

    ios.forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(play).toHaveBeenCalled()
  })

  it('without any observer callback the first video still starts after a moment', async () => {
    const el = await mountReel()
    expect(root(el).querySelector('video')!.getAttribute('src')).toBeNull()
    await new Promise((r) => setTimeout(r, 500))
    await settle(el)
    expect(root(el).querySelector('video')!.getAttribute('src')).toBe('https://v.test/a.mp4')
  })

  it('«I videoen nå» follows the second of the video — from the start on the video\'s first product', async () => {
    const el = await mountReel()
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    const video = root(el).querySelector('video')!
    const at = (t: number) => {
      Object.defineProperty(video, 'currentTime', { configurable: true, value: t })
      Object.defineProperty(video, 'duration', { configurable: true, value: 12 })
      video.dispatchEvent(new Event('timeupdate'))
    }
    // Before the first cue the reader already has a product to start from.
    expect(cards(el).map((c) => c.classList.contains('current'))).toEqual([true, false])
    at(2.5)
    await settle(el)
    expect(cards(el)[0]!.classList.contains('current')).toBe(true)
    expect(cards(el)[0]!.querySelector('.now')!.textContent!.trim()).toBe('I videoen nå')
    expect(cards(el)[0]!.getAttribute('aria-current')).toBe('true')
    at(9)
    await settle(el)
    expect(cards(el)[1]!.classList.contains('current')).toBe(true)
    expect(cards(el)[0]!.classList.contains('current')).toBe(false)
    expect(root(el).querySelectorAll('.now')).toHaveLength(1)
  })

  it('a card click emits vio:product-click like a <vio-product> — sponsor, campaign, experience — and does not pause the video', async () => {
    const el = await mountReel({ vioSlot: 'reel-a' })
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    const seen: any[] = []
    document.addEventListener('vio:product-click', (e) => seen.push((e as CustomEvent).detail))
    const pause = HTMLMediaElement.prototype.pause as ReturnType<typeof vi.fn>
    pause.mockClear()
    cards(el)[0]!.click()
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({
      productId: '416052',
      sponsorId: '1338',
      campaignId: 12,
      experienceId: 7,
      videoId: 'influencer',
      revision: 3,
      slot: 'reel-a',
      componentTemplateId: 'reel',
      name: 'Dr. Michael Zangani Skin Restore',
      imageUrl: 'https://cdn.test/override.jpg',
    })
    expect(pause).not.toHaveBeenCalled()
  })

  it('a finger on a card asks for what its product page shows first, once — and the tap says which file the card drew', async () => {
    const methods = vi.spyOn(Vio.checkout, 'getAvailablePaymentMethods').mockResolvedValue([])
    const el = await mountReel()
    const card = cards(el)[0]!
    // Nothing is asked for a card nobody touches.
    expect(methods).not.toHaveBeenCalled()
    card.dispatchEvent(new Event('pointerenter'))
    card.dispatchEvent(new Event('pointerdown'))
    expect(methods).toHaveBeenCalledTimes(1)
    expect(methods).toHaveBeenCalledWith(1338)
    const seen: any[] = []
    document.addEventListener('vio:product-click', (e) => seen.push((e as CustomEvent).detail), { once: true })
    card.click()
    expect(seen[0].imageSrc).toBe(card.querySelector('img')!.getAttribute('src'))
  })

  it('the impression carries the products shown and the experience ids', async () => {
    const el = await mountReel({ vioSlot: 'reel-imp' })
    // The impression observer is the one created after the products loaded (the playback one came first on setup).
    vi.useFakeTimers()
    for (const io of FakeIntersectionObserver.instances) io.cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }])
    vi.advanceTimersByTime(1_000)
    vi.useRealTimers()
    const imp = events.filter((e) => e.name === 'component_impression')
    expect(imp).toHaveLength(1)
    expect(imp[0]!.context).toMatchObject({ location_id: 'reel-imp', component_template_id: 'reel', sponsor_id: 1338 })
    // With the configuration the reader got: full screen on, as nobody turned it off.
    expect(imp[0]!.props).toMatchObject({ experience_id: 7, revision: 3, videos: 2, fullscreen: true, fullscreen_opens: 'view' })
    expect(imp[0]!.commerce.items.map((i: any) => i.product_id)).toEqual(['416052', '416053', '416056'])
  })

  it('the impression says the reader got the reel without full screen when Vio published it so (ADR-0054)', async () => {
    fetchMock.mockImplementation(answer(experience({ player: { fullscreen: false } })))
    const el = await mountReel({ vioSlot: 'reel-imp-off' })
    vi.useFakeTimers()
    for (const io of FakeIntersectionObserver.instances) io.cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }])
    vi.advanceTimersByTime(1_000)
    vi.useRealTimers()
    const imp = events.filter((e) => e.name === 'component_impression')
    expect(imp).toHaveLength(1)
    expect(imp[0]!.props).toMatchObject({ experience_id: 7, revision: 3, fullscreen: false })
    // How it opens is not a thing a reel without full screen has.
    expect('fullscreen_opens' in imp[0]!.props).toBe(false)
  })

  it('renders from the `experience` property without fetching (the editor preview)', async () => {
    const el = await mountReel({ experienceId: 0, experience: experience({ revision: null, preview: true }) })
    expect(apiCalls()).toHaveLength(0)
    expect(position(el)).toBe('1/2')
  })
})

describe('vio-reel — covering the screen', () => {
  const onScreen = async (el: HTMLElement) => {
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
  }
  const expand = (el: HTMLElement) => root(el).querySelector('.ctrl.expand') as HTMLButtonElement

  it('the expand button lays the reel over the page — its view on document.body, the element where it was — and the same button brings it back', async () => {
    // Counted from what other sheets may still hold.
    const held = pageScrollLocks()
    const el = await mountReel()
    await onScreen(el)
    const heard: boolean[] = []
    el.addEventListener('vio:reel-expanded', (e) => heard.push((e as CustomEvent).detail.expanded))
    expect(stage(el).parentNode).toBe(el.shadowRoot)
    expect(expand(el).getAttribute('aria-label')).toBe('Åpne i fullskjerm')

    expand(el).click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect((el as any).expanded).toBe(true)
    expect(el.hasAttribute('expanded')).toBe(true)
    expect(el.parentNode).toBe(document.body)
    expect(stage(el).parentNode).toBe(document.body)
    expect(stage(el).hasAttribute('data-expanded')).toBe(true)
    expect(stage(el).getAttribute('role')).toBe('dialog')
    // The experience's look goes with the view, away from the element that carried it.
    expect(stage(el).style.getPropertyValue('--vio-color-surface')).toBe('')
    // The page under it does not scroll meanwhile (the lock the sheets share).
    expect(pageScrollLocks()).toBe(held + 1)
    expect(expand(el).getAttribute('aria-label')).toBe('Lukk fullskjerm')
    expect(heard).toEqual([true])

    expand(el).click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(stage(el).parentNode).toBe(el.shadowRoot)
    expect(stage(el).hasAttribute('data-expanded')).toBe(false)
    expect(pageScrollLocks()).toBe(held)
    expect(heard).toEqual([true, false])
  })

  it('Vio turned full screen off for the experience: no expand button, and the reel stays in the article whatever the page sets (ADR-0054)', async () => {
    fetchMock.mockImplementation(answer(experience({ player: { fullscreen: false } })))
    const el = await mountReel({ expanded: true })
    await onScreen(el)
    const heard: boolean[] = []
    el.addEventListener('vio:reel-expanded', (e) => heard.push((e as CustomEvent).detail.expanded))
    // The page asked for it open: it is not.
    expect(expand(el)).toBeNull()
    expect((el as any).expanded).toBe(false)
    expect(el.hasAttribute('expanded')).toBe(false)
    expect(stage(el).parentNode).toBe(el.shadowRoot)
    expect(stage(el).hasAttribute('data-expanded')).toBe(false)
    // The rest of the reel is there: the video, its cards, the sound button.
    expect(root(el).querySelector('video')).not.toBeNull()
    expect(cards(el).length).toBeGreaterThan(0)

    // Asked again later, by the page: still in the article, and nobody is told it opened.
    ;(el as any).expanded = true
    for (let i = 0; i < 3; i++) await settle(el)
    expect((el as any).expanded).toBe(false)
    expect(stage(el).parentNode).toBe(el.shadowRoot)
    expect(heard).toEqual([])
  })

  it('a reel that is open when a revision without full screen takes its place goes back to the article', async () => {
    const el = await mountReel({ experience: { ...experience(), revision: null, preview: true }, expanded: true })
    for (let i = 0; i < 3; i++) await settle(el)
    expect(stage(el).parentNode).toBe(document.body)
    ;(el as any).experience = { ...experience({ player: { fullscreen: false } }), revision: null, preview: true }
    for (let i = 0; i < 5; i++) await settle(el)
    expect((el as any).expanded).toBe(false)
    expect(stage(el).parentNode).toBe(el.shadowRoot)
    expect(expand(el)).toBeNull()
  })

  it('there the videos are a feed: the neighbours are drawn, only the next one is downloaded ahead, and only one plays', async () => {
    const three = experience() as { videos: Array<Record<string, any>> }
    three.videos.push({ ...three.videos[1]!, id: 'third', media: { ...three.videos[1]!.media, playbackUrl: 'https://v.test/c.mp4' } })
    fetchMock.mockImplementation(answer(three))
    const el = await mountReel({ expanded: true })
    for (let i = 0; i < 3; i++) await settle(el)
    // Opened covering the screen: it plays without waiting for the page to say it is on screen.
    expect(stage(el).parentNode).toBe(document.body)
    const drawn = () => Array.from(root(el).querySelectorAll('video')).map((v) => [v.dataset.index, v.dataset.slot, v.getAttribute('src')])
    // The last video is the one before the first (the videos are a ring): drawn above it, not downloaded.
    expect(drawn()).toEqual([
      ['0', 'active', 'https://v.test/a.mp4'],
      ['1', 'next', 'https://v.test/b.mp4'],
      ['2', 'prev', null],
    ])
    // One is played for the reader. The next one is started in silence to have it ready (its own tests are below).
    expect(plays).toEqual([
      { index: '0', onScreen: true },
      { index: '1', onScreen: false },
    ])
    const first = root(el).querySelector('video')!
    // It played: it has something to keep when the reader goes on (here a video never loads by itself).
    Object.defineProperty(first, 'readyState', { configurable: true, get: () => 4 })

    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    // The strip slides, then the next video takes over — the same element that was waiting below.
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/3')
    expect(drawn()).toEqual([
      ['0', 'prev', 'https://v.test/a.mp4'],
      ['1', 'active', 'https://v.test/b.mp4'],
      ['2', 'next', 'https://v.test/c.mp4'],
    ])
    expect(root(el).querySelector('video')).toBe(first)
    expect(first.muted).toBe(true)
  })

  it('the finger moves from one video to the next: past a fifth of the screen it changes, less than that it stays', async () => {
    const el = await mountReel({ expanded: true })
    for (let i = 0; i < 3; i++) await settle(el)
    const surface = root(el).querySelector('.surface') as HTMLElement
    const track = root(el).querySelector('.track') as HTMLElement
    surface.getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    const pointer = (type: string, y: number, target: Element = surface) => {
      const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: 100, clientY: y, button: 0 }) as MouseEvent & { pointerId: number; isPrimary: boolean }
      Object.defineProperty(ev, 'pointerId', { value: 1 })
      Object.defineProperty(ev, 'isPrimary', { value: true })
      target.dispatchEvent(ev)
    }
    // A short drag: the video follows the finger and goes back.
    pointer('pointerdown', 600)
    await new Promise((r) => setTimeout(r, 100))
    pointer('pointermove', 560)
    expect(track.style.transform).toBe('translate3d(0,-40px,0)')
    pointer('pointerup', 560)
    await new Promise((r) => setTimeout(r, 400))
    expect(position(el)).toBe('1/2')
    expect(track.style.transform).toBe('')

    // A long one: the next video.
    pointer('pointerdown', 600)
    pointer('pointermove', 590)
    pointer('pointermove', 380)
    pointer('pointerup', 380)
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/2')
    expect(track.style.transform).toBe('')

  })

  describe('the swipe works on the product cards too (Angelo, 2026-12-10: «tengo que ir demasiado específico para cambiar de vídeo»)', () => {
    const feedOf = async () => {
      const el = await mountReel({ expanded: true })
      for (let i = 0; i < 3; i++) await settle(el)
      const surface = root(el).querySelector('.surface') as HTMLElement
      surface.getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
      // As a browser does it: the gesture starts on what is under the finger and its moves go where they are sent.
      const pointer = (type: string, x: number, y: number, target: Element = surface) => {
        const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: x, clientY: y, button: 0 }) as MouseEvent & { pointerId: number; isPrimary: boolean }
        Object.defineProperty(ev, 'pointerId', { value: 1 })
        Object.defineProperty(ev, 'isPrimary', { value: true })
        target.dispatchEvent(ev)
      }
      const card = () => root(el).querySelector('.surface[data-index] .card') as HTMLElement
      const rest = async () => {
        await new Promise((r) => setTimeout(r, 400))
        for (let i = 0; i < 3; i++) await settle(el)
      }
      return { el, surface, pointer, card, rest }
    }

    it('up from a card: the next video; down from a card: back', async () => {
      const { el, pointer, card, rest } = await feedOf()
      pointer('pointerdown', 100, 700, card())
      pointer('pointermove', 100, 690, card())
      pointer('pointermove', 100, 420, card())
      pointer('pointerup', 100, 420, card())
      await rest()
      expect(position(el)).toBe('2/2')
      pointer('pointerdown', 100, 400, card())
      pointer('pointermove', 100, 410, card())
      pointer('pointermove', 100, 700, card())
      pointer('pointerup', 100, 700, card())
      await rest()
      expect(position(el)).toBe('1/2')
    })

    it('from the heading over the cards too', async () => {
      const { el, pointer, rest } = await feedOf()
      const head = root(el).querySelector('.carousel-head, .carousel') as HTMLElement
      pointer('pointerdown', 100, 650, head)
      pointer('pointermove', 100, 640, head)
      pointer('pointermove', 100, 380, head)
      pointer('pointerup', 100, 380, head)
      await rest()
      expect(position(el)).toBe('2/2')
    })

    it('sideways on a card is still the row\'s: no video changes and nothing follows the finger', async () => {
      const { el, pointer, card, rest } = await feedOf()
      const track = root(el).querySelector('.track') as HTMLElement
      pointer('pointerdown', 300, 700, card())
      pointer('pointermove', 280, 702, card())
      pointer('pointermove', 80, 760, card())
      expect(track.style.transform).toBe('')
      pointer('pointerup', 80, 760, card())
      await rest()
      expect(position(el)).toBe('1/2')
    })

    it('nothing in the cards keeps the gesture from the reel: only the bar and the buttons do', async () => {
      const { el } = await feedOf()
      expect(root(el).querySelector('.carousel')!.closest('[data-no-swipe]')).toBeNull()
      expect(root(el).querySelector('.card')!.closest('[data-no-swipe]')).toBeNull()
      expect(root(el).querySelector('.seek')?.hasAttribute('data-no-swipe') ?? true).toBe(true)
    })

    it('in the feed the row leaves the vertical gesture to the reel; in the article it stays the page\'s', () => {
      const css = String((customElements.get('vio-reel') as unknown as { styles: { cssText?: string } | Array<{ cssText?: string }> }).styles instanceof Array
        ? ((customElements.get('vio-reel') as unknown as { styles: Array<{ cssText?: string }> }).styles.map((x) => x.cssText ?? '').join('\n'))
        : ((customElements.get('vio-reel') as unknown as { styles: { cssText?: string } }).styles.cssText ?? ''))
      expect(css).toMatch(/:host\(\[data-expanded\]\) \.surface\.many \.rail \{ touch-action: pan-x; \}/)
      expect(css).toMatch(/\.rail \{[^}]*touch-action: pan-x pan-y;/)
    })

    it('the click that ends a swipe from a card does not open its product; a tap still does', async () => {
      const { el, pointer, card, rest } = await feedOf()
      const opened: unknown[] = []
      el.addEventListener('vio:product-click', (e) => opened.push((e as CustomEvent).detail))
      const first = card()
      pointer('pointerdown', 100, 700, first)
      pointer('pointermove', 100, 690, first)
      pointer('pointermove', 100, 420, first)
      pointer('pointerup', 100, 420, first)
      // Some browsers send the click to the card the gesture started on.
      first.click()
      expect(opened).toHaveLength(0)
      await rest()
      expect(position(el)).toBe('2/2')
      await new Promise((r) => setTimeout(r, 400))
      pointer('pointerdown', 100, 700, card())
      pointer('pointerup', 100, 700, card())
      card().click()
      expect(opened).toHaveLength(1)
    })

    it('a finger that barely moved on a card was tapping: the product opens', async () => {
      const { el, pointer, card } = await feedOf()
      const opened: unknown[] = []
      el.addEventListener('vio:product-click', (e) => opened.push((e as CustomEvent).detail))
      pointer('pointerdown', 100, 700, card())
      pointer('pointermove', 100, 690, card())
      pointer('pointerup', 100, 690, card())
      card().click()
      expect(opened).toHaveLength(1)
      await new Promise((r) => setTimeout(r, 400))
      expect(position(el)).toBe('1/2')
    })
  })

  it('in the article a drag from a card changes nothing either', async () => {
    const el = await mountReel()
    await onScreen(el)
    const card = root(el).querySelector('.card') as HTMLElement
    for (const [type, y] of [['pointerdown', 600], ['pointermove', 590], ['pointermove', 200], ['pointerup', 200]] as const) {
      const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: 100, clientY: y, button: 0 })
      Object.defineProperty(ev, 'pointerId', { value: 1 })
      card.dispatchEvent(ev)
    }
    await new Promise((r) => setTimeout(r, 400))
    expect(position(el)).toBe('1/2')
  })

  it('in the article the finger is the page\'s: no drag changes the video', async () => {
    const el = await mountReel()
    await onScreen(el)
    const surface = root(el).querySelector('.surface') as HTMLElement
    for (const [type, y] of [['pointerdown', 600], ['pointermove', 590], ['pointermove', 200], ['pointerup', 200]] as const) {
      const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: 100, clientY: y, button: 0 })
      Object.defineProperty(ev, 'pointerId', { value: 1 })
      surface.dispatchEvent(ev)
    }
    await new Promise((r) => setTimeout(r, 400))
    expect(position(el)).toBe('1/2')
  })

  it('a product opens over the reel that covers the screen, which stays as it is', async () => {
    const el = await mountReel({ expanded: true })
    for (let i = 0; i < 3; i++) await settle(el)
    const pause = HTMLMediaElement.prototype.pause as ReturnType<typeof vi.fn>
    pause.mockClear()
    cards(el)[0]!.click()
    expect(document.querySelector(`vio-product-detail[${SHELL_ATTR}]`)).not.toBeNull()
    expect((el as any).expanded).toBe(true)
    expect(stage(el).parentNode).toBe(document.body)
    expect(pause).not.toHaveBeenCalled()
    // The page stays held by both; each lets go of its own.
    el.remove()
    expect(document.querySelector('[data-vio-reel-stage]')).toBeNull()
  })

  it('Escape closes it, and taking the element off the page takes its view with it', async () => {
    const held = pageScrollLocks()
    const el = await mountReel({ expanded: true })
    for (let i = 0; i < 3; i++) await settle(el)
    root(el).querySelector('.surface')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    for (let i = 0; i < 3; i++) await settle(el)
    expect((el as any).expanded).toBe(false)
    expect(stage(el).parentNode).toBe(el.shadowRoot)

    ;(el as any).expanded = true
    for (let i = 0; i < 3; i++) await settle(el)
    expect(stage(el).parentNode).toBe(document.body)
    expect(pageScrollLocks()).toBe(held + 1)
    el.remove()
    expect(document.querySelector('[data-vio-reel-stage]')).toBeNull()
    expect(pageScrollLocks()).toBe(held)
  })
})

describe('vio-reel — it opens by itself, when Vio says: as the page loads, or when the reader gets to it (Angelo, 2026-12-09)', () => {
  /** How much of the reel is on screen. */
  const show = (el: HTMLElement, ratio: number) => FakeIntersectionObserver.instances.filter((o) => !o.disconnected && o.observed.includes(el)).forEach((o) => o.show(ratio))
  const wait = async (el: HTMLElement, ms: number) => {
    await new Promise((r) => setTimeout(r, ms))
    for (let i = 0; i < 3; i++) await settle(el)
  }
  const open = (el: HTMLElement) => (el as any).expanded === true && stage(el).parentNode === document.body
  const button = (el: HTMLElement) => root(el).querySelector('.ctrl.expand') as HTMLButtonElement

  it('on screen and the page at rest for a moment: the reel covers the screen, and the page hears it', async () => {
    const el = await mountReel()
    const heard: boolean[] = []
    el.addEventListener('vio:reel-expanded', (e) => heard.push((e as CustomEvent).detail.expanded))
    // Not before the reader gets to it.
    await wait(el, 400)
    expect(open(el)).toBe(false)

    show(el, 1)
    await wait(el, 200)
    expect(open(el)).toBe(false)
    await wait(el, 250)
    expect(open(el)).toBe(true)
    expect(heard).toEqual([true])
    // The feed, as the button opens it: the next video is drawn below.
    expect(Array.from(root(el).querySelectorAll('video')).map((v) => v.dataset.slot)).toEqual(['active', 'next'])
  })

  it('a page that is still moving does not open it — every scroll starts the wait again; nor one that has moved on', async () => {
    const el = await mountReel()
    show(el, 1)
    for (let i = 0; i < 4; i++) {
      await wait(el, 150)
      window.dispatchEvent(new Event('scroll'))
    }
    // 600 ms on screen, never at rest for long enough.
    expect(open(el)).toBe(false)
    // The reader scrolled past it.
    show(el, 0.2)
    await wait(el, 450)
    expect(open(el)).toBe(false)
    // Back on it, and still: now it opens.
    show(el, 1)
    await wait(el, 450)
    expect(open(el)).toBe(true)
  })

  it('once: closed by the reader it stays in the article, whatever the page does after', async () => {
    const el = await mountReel()
    show(el, 1)
    await wait(el, 450)
    expect(open(el)).toBe(true)
    button(el).click()
    await wait(el, 0)
    expect(open(el)).toBe(false)
    expect(stage(el).parentNode).toBe(el.shadowRoot)

    show(el, 0)
    show(el, 1)
    window.dispatchEvent(new Event('scroll'))
    await wait(el, 450)
    expect(open(el)).toBe(false)
    // Its button still opens it.
    button(el).click()
    await wait(el, 0)
    expect(open(el)).toBe(true)
  })

  it('a reader who opened and closed it before it did is not shown it again either', async () => {
    const el = await mountReel()
    button(el).click()
    await wait(el, 0)
    expect(open(el)).toBe(true)
    button(el).click()
    await wait(el, 0)
    show(el, 1)
    await wait(el, 450)
    expect(open(el)).toBe(false)
  })

  it('not while the reader is in a product: the page is theirs', async () => {
    const el = await mountReel()
    cards(el)[0]!.click()
    const page = document.querySelector('vio-product-detail') as HTMLElement
    for (let i = 0; i < 3; i++) await settle(page)
    expect(page.hasAttribute('open')).toBe(true)
    show(el, 1)
    await wait(el, 450)
    expect(open(el)).toBe(false)
  })

  it('`opens: load` — what a document that does not say reads as: the reel takes the screen as soon as it has its experience, wherever it is on the page', async () => {
    fetchMock.mockImplementation(answer(experience({ player: undefined })))
    const heard: boolean[] = []
    const hear = (e: Event) => heard.push((e as CustomEvent).detail.expanded)
    document.addEventListener('vio:reel-expanded', hear)
    const el = await mountReel({ vioSlot: 'reel-load' })
    document.removeEventListener('vio:reel-expanded', hear)
    // Nothing said it is on screen: it did not wait for that.
    expect(open(el)).toBe(true)
    expect(heard).toEqual([true])
    // The feed, playing: the first video wired and asked to play, the next one drawn below.
    expect(Array.from(root(el).querySelectorAll('video')).map((v) => [v.dataset.slot, v.getAttribute('src')])).toEqual([
      ['active', 'https://v.test/a.mp4'],
      ['next', 'https://v.test/b.mp4'],
    ])
    expect(play).toHaveBeenCalled()
    // Its numbers say which configuration the reader got.
    vi.useFakeTimers()
    for (const io of FakeIntersectionObserver.instances) io.cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }])
    vi.advanceTimersByTime(1_000)
    vi.useRealTimers()
    expect(events.filter((e) => e.name === 'component_impression')[0]!.props).toMatchObject({ fullscreen: true, fullscreen_opens: 'load' })
  })

  it('`opens: load`, once: closed by the reader it stays in the article, and being on screen does not open it again', async () => {
    fetchMock.mockImplementation(answer(experience({ player: { fullscreen: true, opens: 'load' } })))
    const el = await mountReel()
    expect(open(el)).toBe(true)
    button(el).click()
    await wait(el, 0)
    expect(open(el)).toBe(false)
    expect(stage(el).parentNode).toBe(el.shadowRoot)
    show(el, 1)
    await wait(el, 450)
    expect(open(el)).toBe(false)
    // In the article it is the player it has always been: one video, its arrows, its button.
    expect(position(el)).toBe('1/2')
    button(el).click()
    await wait(el, 0)
    expect(open(el)).toBe(true)
  })

  it('`opens: load` is not for an editor’s preview, a page that asked for no autoplay or a reader who asked for less motion — and one reel at a time', async () => {
    fetchMock.mockImplementation(answer(experience({ player: { fullscreen: true, opens: 'load' } })))
    expect(open(await mountReel({ preview: true }))).toBe(false)
    unmountAll()
    expect(open(await mountReel({ noAutoplay: true }))).toBe(false)
    unmountAll()

    const first = await mountReel()
    expect(open(first)).toBe(true)
    // A second reel on the page does not cover the one that is open.
    const second = await mountReel()
    expect(open(second)).toBe(false)
    expect(open(first)).toBe(true)
    unmountAll()

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    expect(open(await mountReel())).toBe(false)
  })

  it('never by itself: full screen off in Vio, an editor’s preview, a page that asked for no autoplay, a reader who asked for less motion', async () => {
    const still = async (el: HTMLElement) => {
      show(el, 1)
      await wait(el, 450)
      return open(el)
    }
    const one = experience({ player: { fullscreen: false } }) as { videos: unknown[] }
    one.videos.length = 1
    fetchMock.mockImplementation(answer(one))
    expect(await still(await mountReel())).toBe(false)
    unmountAll()

    fetchMock.mockImplementation(answer(experience()))
    expect(await still(await mountReel({ preview: true }))).toBe(false)
    unmountAll()
    expect(await still(await mountReel({ experienceId: 0, experience: experience({ revision: null, preview: true }) }))).toBe(false)
    unmountAll()
    expect(await still(await mountReel({ noAutoplay: true }))).toBe(false)
    unmountAll()

    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    const calm = await mountReel()
    expect(await still(calm)).toBe(false)
    // The button is still theirs.
    button(calm).click()
    await wait(calm, 0)
    expect(open(calm)).toBe(true)
  })
})

describe('vio-reel — all the videos as one (Angelo, 2026-12-09)', () => {
  const three = (over: Record<string, unknown> = {}) => {
    const doc = experience(over) as { videos: Array<Record<string, any>> }
    doc.videos.push({ ...doc.videos[1]!, id: 'third', title: 'Third', media: { ...doc.videos[1]!.media, playbackUrl: 'https://v.test/c.mp4' } })
    return doc
  }
  const blocks = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.surface')) as HTMLElement[]
  /** The observer that watches every video's block (the last one set up: a new document sets it up again). */
  const stackObserver = (el: HTMLElement) => FakeIntersectionObserver.instances.filter((o) => !o.disconnected && o.observed.includes(blocks(el)[1]!)).pop()!
  /** How much of each block is on screen, by position. */
  const scrolled = async (el: HTMLElement, ratios: number[]) => {
    const all = blocks(el)
    stackObserver(el).cb(ratios.map((ratio, i) => ({ target: all[i]!, isIntersecting: ratio > 0, intersectionRatio: ratio })))
    for (let i = 0; i < 5; i++) await settle(el)
  }
  const playingBlock = (el: HTMLElement) => blocks(el).filter((b) => b.dataset.status !== 'idle').map((b) => b.dataset.index)
  const sources = (el: HTMLElement) => Array.from(root(el).querySelectorAll('video')).map((v) => v.getAttribute('src'))
  const pauses = () => (HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>).mock.calls.length
  /** The videos asked to play for the reader, in order (here a video never reports that it is playing, so one may be asked again). */
  const asked = () => plays.filter((p) => p.onScreen).map((p) => p.index)

  it('full screen off: every video is its own player in the article, one below the other, with its own products and no ↑ ↓', async () => {
    fetchMock.mockImplementation(answer(three({ player: { fullscreen: false } })))
    const el = await mountReel()
    expect(root(el).querySelector('.stack')).not.toBeNull()
    const all = blocks(el)
    expect(all.map((b) => b.dataset.index)).toEqual(['0', '1', '2'])
    expect(all.map((b) => b.getAttribute('aria-label'))).toEqual(['Se og shop', 'Slik styler du Careless', 'Third'])
    // One video in each, in its place (none a screen above or below another, as in the feed).
    expect(all.map((b) => Array.from(b.querySelectorAll('video')).map((v) => [v.dataset.index, v.style.top]))).toEqual([[['0', '0%']], [['1', '0%']], [['2', '0%']]])
    expect(all.map((b) => b.querySelectorAll('.card').length)).toEqual([2, 1, 1])
    expect(all.map((b) => b.querySelector('.ctrl.sound') !== null)).toEqual([true, true, true])
    // Nothing to move between them but the page: no arrows, no «1/3», no expand button.
    expect(root(el).querySelector('.nav')).toBeNull()
    expect(root(el).querySelector('.ctrl.expand')).toBeNull()
    // In the article a video repeats.
    expect(Array.from(root(el).querySelectorAll('video')).every((v) => v.hasAttribute('loop'))).toBe(true)
    // The ones that are not playing say so: a play mark over their poster.
    expect(all.map((b) => b.querySelector('.play-hint') !== null)).toEqual([true, true, true])
  })

  it('full screen on, or one video only: one player, as before', async () => {
    const el = await mountReel()
    expect(root(el).querySelector('.stack')).toBeNull()
    expect(blocks(el)).toHaveLength(1)
    expect(position(el)).toBe('1/2')
    unmountAll()

    const one = experience({ player: { fullscreen: false } }) as { videos: unknown[] }
    one.videos.length = 1
    fetchMock.mockImplementation(answer(one))
    const single = await mountReel()
    expect(root(single).querySelector('.stack')).toBeNull()
    expect(blocks(single)).toHaveLength(1)
  })

  it('one below the other, the video the reader sees most of plays — one at a time, and none when the reel is out of the screen', async () => {
    fetchMock.mockImplementation(answer(three({ player: { fullscreen: false } })))
    const el = await mountReel()
    await scrolled(el, [1, 0.1, 0])
    expect(playingBlock(el)).toEqual(['0'])
    expect(asked()).toEqual(['0'])
    // The next one down is downloaded ahead; the one after it is not.
    expect(sources(el)).toEqual(['https://v.test/a.mp4', 'https://v.test/b.mp4', null])

    // Two in view, about the same of each: the one playing keeps its place.
    await scrolled(el, [0.55, 0.58, 0])
    expect(playingBlock(el)).toEqual(['0'])
    expect(new Set(asked())).toEqual(new Set(['0']))

    // The second one shows clearly more: it takes over, with its own products named in the analytics.
    // (The first one played: it has something to keep — here a video never loads by itself.)
    Object.defineProperty(root(el).querySelector('video')!, 'readyState', { configurable: true, get: () => 4 })
    await scrolled(el, [0.2, 0.9, 0])
    expect(playingBlock(el)).toEqual(['1'])
    expect(asked().at(-1)).toBe('1')
    expect(sources(el)).toEqual(['https://v.test/a.mp4', 'https://v.test/b.mp4', 'https://v.test/c.mp4'])
    const lists = events.filter((e) => e.name === 'view_item_list').map((e) => [e.context.video_id, e.context.video_index])
    expect(lists).toEqual([
      ['influencer', 0],
      ['spray', 1],
    ])

    // Two blocks further down, the first one lets its stream go (the second played too: it keeps what it has).
    Object.defineProperty(root(el).querySelectorAll('video')[1]!, 'readyState', { configurable: true, get: () => 4 })
    await scrolled(el, [0, 0.1, 1])
    expect(playingBlock(el)).toEqual(['2'])
    expect(asked().at(-1)).toBe('2')
    expect(sources(el)).toEqual([null, 'https://v.test/b.mp4', 'https://v.test/c.mp4'])

    // Past the reel: nothing plays.
    const before = pauses()
    const played = asked().length
    await scrolled(el, [0, 0, 0.2])
    expect(pauses()).toBeGreaterThan(before)
    expect(asked()).toHaveLength(played)
  })

  it('one below the other, a tap on a video that is not the one playing makes it the one', async () => {
    fetchMock.mockImplementation(answer(three({ player: { fullscreen: false } })))
    const el = await mountReel()
    await scrolled(el, [0.7, 0.6, 0])
    expect(playingBlock(el)).toEqual(['0'])
    ;(blocks(el)[1]!.querySelector('.tap') as HTMLButtonElement).click()
    for (let i = 0; i < 5; i++) await settle(el)
    expect(playingBlock(el)).toEqual(['1'])
    expect(asked().at(-1)).toBe('1')
    // A card of a video that is not playing still opens its product, and says which video it was in.
    const heard: Array<Record<string, unknown>> = []
    document.addEventListener('vio:product-click', (e) => heard.push((e as CustomEvent).detail), { once: true })
    ;(blocks(el)[0]!.querySelector('.card') as HTMLElement).click()
    expect(heard[0]).toMatchObject({ productId: '416052', videoIndex: 0 })
  })

  it('one below the other, the reel has been seen when its first video has (as a whole it is taller than the screen)', async () => {
    fetchMock.mockImplementation(answer(three({ player: { fullscreen: false } })))
    const el = await mountReel({ vioSlot: 'reel-stack' })
    const first = blocks(el)[0]!
    const impression = FakeIntersectionObserver.instances.filter((o) => o.observed.length === 1 && o.observed[0] === first)
    expect(impression).toHaveLength(1)
    vi.useFakeTimers()
    impression[0]!.show(1)
    vi.advanceTimersByTime(1_000)
    vi.useRealTimers()
    const imp = events.filter((e) => e.name === 'component_impression')
    expect(imp).toHaveLength(1)
    expect(imp[0]!.props).toMatchObject({ experience_id: 7, videos: 3, fullscreen: false })
  })

  it('in the feed a video that ends hands over to the next one, and the last one to the first', async () => {
    const el = await mountReel({ expanded: true })
    for (let i = 0; i < 3; i++) await settle(el)
    const active = () => root(el).querySelector('video[data-slot="active"]') as HTMLVideoElement
    // There it does not repeat: its end is the next one's start.
    expect(active().hasAttribute('loop')).toBe(false)
    expect(position(el)).toBe('1/2')

    active().dispatchEvent(new Event('ended'))
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/2')
    expect(asked().at(-1)).toBe('1')

    // After the last one the first comes in as any other does: the strip slides to it.
    active().dispatchEvent(new Event('ended'))
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('1/2')
    expect(asked().at(-1)).toBe('0')

    // A neighbour that is not the video on screen does not move the feed.
    ;(root(el).querySelector('video[data-slot="next"]') as HTMLVideoElement).dispatchEvent(new Event('ended'))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('1/2')
  })

  it('in the feed a video that ends while the reader is in a product plays again; it goes on once the product is closed', async () => {
    const el = await mountReel({ expanded: true })
    for (let i = 0; i < 3; i++) await settle(el)
    const active = () => root(el).querySelector('video[data-slot="active"]') as HTMLVideoElement
    cards(el)[0]!.click()
    const page = document.querySelector('vio-product-detail') as HTMLElement & { close(): void }
    for (let i = 0; i < 3; i++) await settle(page)
    expect(page.hasAttribute('open')).toBe(true)

    const played = asked().length
    active().dispatchEvent(new Event('ended'))
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('1/2')
    // The same video, from its start — and no other one.
    expect(asked().length).toBeGreaterThan(played)
    expect(new Set(asked().slice(played))).toEqual(new Set(['0']))

    page.close()
    for (let i = 0; i < 3; i++) await settle(page)
    expect(page.hasAttribute('open')).toBe(false)
    active().dispatchEvent(new Event('ended'))
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/2')
  })

  it('in the article a video repeats, as before: it has `loop`, and an end that still arrives starts it again', async () => {
    const el = await mountReel()
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    const video = root(el).querySelector('video') as HTMLVideoElement
    expect(video.hasAttribute('loop')).toBe(true)
    const played = play.mock.calls.length
    video.dispatchEvent(new Event('ended'))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('1/2')
    expect(play.mock.calls.length).toBe(played + 1)
  })
})

describe('vio-reel — the videos are a ring: after the last one the first (Angelo, 2026-12-09)', () => {
  /** The index of every video that was asked to play for the reader, in order. */
  const asked = () => plays.filter((p) => p.onScreen).map((p) => p.index)
  const onScreen = async (el: HTMLElement) => {
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
  }
  /** Three videos: with two, the other one is both the next and the previous. */
  const three = () => {
    const doc = experience() as { videos: Array<Record<string, any>> }
    doc.videos.push({ ...doc.videos[1]!, id: 'third', media: { ...doc.videos[1]!.media, playbackUrl: 'https://v.test/c.mp4' } })
    return doc
  }
  const feed = async (doc?: Record<string, any>) => {
    if (doc) fetchMock.mockImplementation(answer(doc))
    const el = await mountReel({ expanded: true })
    for (let i = 0; i < 3; i++) await settle(el)
    const surface = root(el).querySelector('.surface') as HTMLElement
    surface.getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    const pointer = (type: string, y: number) => {
      const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: 100, clientY: y, button: 0 }) as MouseEvent & { pointerId: number; isPrimary: boolean }
      Object.defineProperty(ev, 'pointerId', { value: 1 })
      Object.defineProperty(ev, 'isPrimary', { value: true })
      surface.dispatchEvent(ev)
    }
    /** A finger that goes from `from` to `to` and lets go, and the strip coming to rest. */
    const swipe = async (from: number, to: number) => {
      pointer('pointerdown', from)
      pointer('pointermove', from + Math.sign(to - from) * 10)
      pointer('pointermove', to)
      pointer('pointerup', to)
      await new Promise((r) => setTimeout(r, 400))
      for (let i = 0; i < 3; i++) await settle(el)
    }
    const drawn = () => Array.from(root(el).querySelectorAll('video')).map((v) => [v.dataset.index, v.dataset.slot, v.style.top])
    return { el, surface, pointer, swipe, drawn }
  }

  it('the finger goes on past the last video to the first, and back from the first to the last', async () => {
    const { el, swipe, drawn } = await feed(three())
    await swipe(600, 380)
    await swipe(600, 380)
    expect(position(el)).toBe('3/3')
    // On the last one the first waits below, the second above. Drawn in the reel's order: none was moved.
    expect(drawn()).toEqual([
      ['0', 'next', '100%'],
      ['1', 'prev', '-100%'],
      ['2', 'active', '0%'],
    ])

    // The reader keeps going: the first again.
    await swipe(600, 380)
    expect(position(el)).toBe('1/3')
    expect(drawn()).toEqual([
      ['0', 'active', '0%'],
      ['1', 'next', '100%'],
      ['2', 'prev', '-100%'],
    ])
    expect(asked().at(-1)).toBe('0')

    // And back: before the first is the last.
    await swipe(300, 520)
    expect(position(el)).toBe('3/3')
    expect(asked().at(-1)).toBe('2')
  })

  it('at an end the strip follows the finger as anywhere else: nothing resists', async () => {
    const { el, pointer } = await feed(three())
    const track = root(el).querySelector('.track') as HTMLElement
    // On the first video, a finger that pulls down: the last one comes with it, the whole way.
    pointer('pointerdown', 300)
    pointer('pointermove', 310)
    pointer('pointermove', 400)
    expect(track.style.transform).toBe('translate3d(0,100px,0)')
    // Let go, after a pause, short of a fifth of the screen: it stays on the first.
    await new Promise((r) => setTimeout(r, 100))
    pointer('pointerup', 400)
    await new Promise((r) => setTimeout(r, 400))
    expect(position(el)).toBe('1/3')
  })

  it('the arrows never run out, in the article and in the feed', async () => {
    const el = await mountReel()
    await onScreen(el)
    const next = () => root(el).querySelector('.ctrl.next') as HTMLButtonElement
    const prev = () => root(el).querySelector('.ctrl.prev') as HTMLButtonElement
    expect(prev().disabled).toBe(false)
    next().click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/2')
    expect(next().disabled).toBe(false)
    next().click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('1/2')
    prev().click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/2')
  })

  it('the keys go round too', async () => {
    const { el, surface } = await feed(three())
    const key = async (k: string) => {
      surface.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true }))
      await new Promise((r) => setTimeout(r, 400))
      for (let i = 0; i < 3; i++) await settle(el)
    }
    await key('ArrowUp')
    expect(position(el)).toBe('3/3')
    await key('ArrowDown')
    expect(position(el)).toBe('1/3')
    await key('PageUp')
    expect(position(el)).toBe('3/3')
  })

  it('with two videos the other one is the next and the previous: it is put on the side the gesture goes to', async () => {
    const { el, pointer, swipe } = await feed()
    const other = () => root(el).querySelector('video:not([data-slot="active"])') as HTMLVideoElement
    expect(root(el).querySelectorAll('video')).toHaveLength(2)
    expect(other().style.top).toBe('100%')
    // A finger that pulls down asks for the one before: it is drawn above before the strip moves.
    pointer('pointerdown', 300)
    pointer('pointermove', 310)
    expect(other().style.top).toBe('-100%')
    pointer('pointermove', 520)
    pointer('pointerup', 520)
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/2')
    // At rest it waits below again, and going on from the last brings the first.
    expect(other().style.top).toBe('100%')
    await swipe(600, 380)
    expect(position(el)).toBe('1/2')
    // A gesture that was taken back leaves it where the next one needs it.
    pointer('pointerdown', 300)
    pointer('pointermove', 310)
    pointer('pointermove', 340)
    expect(other().style.top).toBe('-100%')
    await new Promise((r) => setTimeout(r, 100))
    pointer('pointerup', 340)
    await new Promise((r) => setTimeout(r, 400))
    expect(position(el)).toBe('1/2')
    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    expect(other().style.top).toBe('100%')
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('2/2')
  })
})

describe('vio-reel — the video on screen', () => {
  const onScreen = async (el: HTMLElement) => {
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
  }

  it('another experience given to a reel that was playing plays too', async () => {
    const el = await mountReel({ experience: experience() })
    await onScreen(el)
    expect(play).toHaveBeenCalledTimes(1)
    play.mockClear()
    const other = experience({ title: 'En annen' }) as { videos: Array<Record<string, any>> }
    other.videos[0] = { ...other.videos[0]!, id: 'other-first', media: { ...other.videos[0]!.media, playbackUrl: 'https://v.test/z.mp4' } }
    ;(el as any).experience = other
    for (let i = 0; i < 4; i++) await settle(el)
    await onScreen(el)
    expect(root(el).querySelector('video')!.getAttribute('src')).toBe('https://v.test/z.mp4')
    expect(play).toHaveBeenCalled()
    expect(play.mock.contexts.every((v) => (v as HTMLVideoElement).getAttribute('src') === 'https://v.test/z.mp4')).toBe(true)
  })

  it('a start the browser cut short — another document took the video\'s place before it began — is not a refusal: the one on screen is asked again and plays', async () => {
    // As on a real connection: the first request is still waiting when the document changes.
    let cut!: (err: unknown) => void
    play.mockImplementationOnce(() => new Promise((_, reject) => (cut = reject)))
    const el = await mountReel({ experience: experience() })
    await onScreen(el)
    expect(play).toHaveBeenCalledTimes(1)
    const other = experience({ title: 'En annen' }) as { videos: Array<Record<string, any>> }
    other.videos[0] = { ...other.videos[0]!, id: 'other-first', media: { ...other.videos[0]!.media, playbackUrl: 'https://v.test/z.mp4' } }
    ;(el as any).experience = other
    for (let i = 0; i < 4; i++) await settle(el)
    await onScreen(el)
    // The browser gives up on the request it had: the source under it changed.
    cut(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }))
    await new Promise((r) => setTimeout(r, 20))
    for (let i = 0; i < 3; i++) await settle(el)
    expect((el as any).autoplayBlocked).toBe(false)
    const last = play.mock.contexts.at(-1) as HTMLVideoElement
    expect(last.getAttribute('src')).toBe('https://v.test/z.mp4')
    expect(play.mock.calls.length).toBeGreaterThan(1)
    expect((el as any).playing).toBe(true)
    expect(root(el).querySelector('.play-hint')).toBeNull()
  })

  it('a start that keeps being cut short is asked again a few times, not forever', async () => {
    play.mockImplementation(() => Promise.reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })))
    const el = await mountReel()
    await onScreen(el)
    await new Promise((r) => setTimeout(r, 60))
    for (let i = 0; i < 3; i++) await settle(el)
    // The first request and three more.
    expect(play).toHaveBeenCalledTimes(4)
    expect((el as any).autoplayBlocked).toBe(false)
    expect((el as any).playing).toBe(false)
  })

  it('a browser that refuses to start a video by itself: the play mark stays and nothing is asked again until the reader taps', async () => {
    play.mockImplementation(() => Promise.reject(Object.assign(new Error('The request is not allowed by the user agent.'), { name: 'NotAllowedError' })))
    const el = await mountReel()
    await onScreen(el)
    await new Promise((r) => setTimeout(r, 30))
    for (let i = 0; i < 3; i++) await settle(el)
    expect((el as any).autoplayBlocked).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)
    expect(root(el).querySelector('.play-hint')).not.toBeNull()
  })

  it('a reader\'s pause stays: coming back to the reel does not start the video again; their tap does', async () => {
    const el = await mountReel()
    await onScreen(el)
    const video = root(el).querySelector('video')!
    Object.defineProperty(video, 'paused', { configurable: true, get: () => false })
    ;(root(el).querySelector('.tap') as HTMLButtonElement).click()
    Object.defineProperty(video, 'paused', { configurable: true, get: () => true })
    play.mockClear()
    const ios = FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el))
    ios.forEach((o) => o.show(0))
    ios.forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(play).not.toHaveBeenCalled()
    ;(root(el).querySelector('.tap') as HTMLButtonElement).click()
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('a reader who asked for less motion starts the video themselves', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduced-motion/.test(q), addEventListener() {}, removeEventListener() {} }))
    const el = await mountReel()
    await onScreen(el)
    expect(root(el).querySelector('video')!.getAttribute('src')).toBe('https://v.test/a.mp4')
    expect(play).not.toHaveBeenCalled()
    expect(root(el).querySelector('.play-hint')).not.toBeNull()
    ;(root(el).querySelector('.tap') as HTMLButtonElement).click()
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('the bar shows where the video is and moves it, and the marked card with it', async () => {
    const el = await mountReel()
    await onScreen(el)
    const video = root(el).querySelector('video')!
    Object.defineProperty(video, 'duration', { configurable: true, value: 12 })
    let at = 0
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at, set: (v: number) => (at = v) })
    video.dispatchEvent(new Event('loadeddata'))
    await settle(el)
    const bar = root(el).querySelector('.seek input') as HTMLInputElement
    expect(bar.max).toBe('12')
    expect(root(el).querySelector('.seek')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('0:00 0:12')
    bar.value = '9'
    bar.dispatchEvent(new Event('input'))
    await settle(el)
    expect(at).toBe(9)
    expect(cards(el).map((c) => c.classList.contains('current'))).toEqual([false, true])
    expect(root(el).querySelector('.seek')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('0:09 0:12')
  })

  it('a video that cannot be loaded says so, and «Prøv igjen» wires it again', async () => {
    const el = await mountReel()
    await onScreen(el)
    const video = root(el).querySelector('video')!
    Object.defineProperty(video, 'error', { configurable: true, value: { code: 4 } })
    video.dispatchEvent(new Event('error'))
    await settle(el)
    expect(root(el).querySelector('.failed')!.textContent).toContain('Videoen kunne ikke lastes.')
    expect(root(el).querySelector('.tap')).toBeNull()
    Object.defineProperty(video, 'error', { configurable: true, value: null })
    play.mockClear()
    ;(root(el).querySelector('.retry') as HTMLButtonElement).click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(root(el).querySelector('.failed')).toBeNull()
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('a product on offer shows the price before, struck, and «Salg» on a ribbon', async () => {
    getByIds.mockResolvedValue([{ ...products[0], price: { amount: 400, currency_code: 'NOK', compare_at: 524 } }, products[1], products[2]])
    const el = await mountReel()
    const [first, second] = cards(el)
    expect(first!.querySelector('.p')!.classList.contains('reduced')).toBe(true)
    expect(first!.querySelector('.was')!.textContent).toContain('524')
    expect(first!.querySelector('.ribbon')!.textContent).toBe('Salg')
    expect(first!.querySelector('.sale')).toBeNull()
    expect(second!.querySelector('.was')).toBeNull()
    expect(second!.querySelector('.ribbon, .sale')).toBeNull()
  })
})

describe('vio-reel — what it refuses and what it keeps', () => {
  it('an experience of another campaign than the page renders nothing and reports reel_incompatible', async () => {
    document.body.setAttribute('data-vio-campaign', '5')
    try {
      const el = await mountReel()
      expect(root(el).querySelector('video')).toBeNull()
      expect(root(el).querySelector('.surface')).toBeNull()
      expect(getByIds).not.toHaveBeenCalled()
      const err = events.find((e) => e.name === 'sdk_error')!
      expect(err.context).toMatchObject({ error_code: 'reel_incompatible' })
      expect(err.props).toMatchObject({ experience_id: 7, page_campaigns: [5] })
      expect(console.warn).toHaveBeenCalled()
    } finally {
      document.body.removeAttribute('data-vio-campaign')
    }
  })

  it('a page of the same campaign shows it', async () => {
    document.body.setAttribute('data-vio-campaign', '12')
    try {
      const el = await mountReel()
      expect(position(el)).toBe('1/2')
    } finally {
      document.body.removeAttribute('data-vio-campaign')
    }
  })

  /** A reader who was here before (revision 3 stored), and an API that answers only when the test says so. */
  async function returning() {
    fetchMock.mockImplementation(answer(experience(), { etag: 'W/"exp-7-r3"' }))
    await mountReel()
    unmountAll()
    let arrive: (body: unknown, init?: { status?: number; etag?: string }) => void = () => {}
    fetchMock.mockImplementation((url: unknown) =>
      String(url).includes('/v2/experiences/')
        ? new Promise((resolve) => {
            arrive = (body, init = {}) => resolve(answer(body, init)(url))
          })
        : Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })),
    )
    const el = await mountReel()
    const settled = async () => {
      for (let i = 0; i < 6; i++) await settle(el)
    }
    return { el, settled, publish: (over: Record<string, unknown> = {}) => arrive(experience({ revision: 4, title: 'Versjon fire', ...over }), { etag: 'W/"exp-7-r4"' }), answer: (body: unknown, init?: { status?: number; etag?: string }) => arrive(body, init) }
  }
  const key7 = () => experienceCacheKey(apiKey, 7)

  it('a reader who was here before sees the revision they have at once, and the one published since takes its place — asked for once', async () => {
    await mountReel()
    expect(readCachedExperience(key7())?.etag).toBe('W/"exp-7-r3"')
    // A first visit is an ordinary request: the browser's cache may answer it.
    expect((apiCalls().at(-1)![1] as RequestInit).cache).toBeUndefined()
    unmountAll()
    const { el, settled, publish } = await returning()
    const [, init] = apiCalls().at(-1)!
    expect((init as RequestInit).headers).toMatchObject({ 'If-None-Match': 'W/"exp-7-r3"' })
    // …and the service is the one asked, not the browser's cache (a page elsewhere cannot read the ETag to send).
    expect((init as RequestInit).cache).toBe('no-cache')
    // The API has not answered: what they had is on screen already.
    expect(titled(el)).toBe('Slik styler du Careless')
    const asked = apiCalls().length
    publish()
    await settled()
    expect(titled(el)).toBe('Versjon fire')
    expect(readCachedExperience(key7())?.experience.revision).toBe(4)
    expect(apiCalls()).toHaveLength(asked) // the answer itself is shown: nothing is asked again
    expect(cards(el)).toHaveLength(2)
  })

  it('a revision published since is not put under a reader who touched the reel: it waits for the next open', async () => {
    const { el, settled, publish } = await returning()
    ;(root(el).querySelector('.ctrl.sound') as HTMLButtonElement).click()
    publish()
    await settled()
    expect(titled(el)).toBe('Slik styler du Careless')
    expect(readCachedExperience(key7())?.experience.revision).toBe(4)
    unmountAll()
    fetchMock.mockImplementation(answer(null, { status: 304, etag: 'W/"exp-7-r4"' }))
    expect(titled(await mountReel())).toBe('Versjon fire')
  })

  it('nor once the video has played three seconds, nor while the reel covers the screen', async () => {
    const watching = await returning()
    const video = root(watching.el).querySelector('video')!
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 3.2, set: () => {} })
    video.dispatchEvent(new Event('timeupdate'))
    watching.publish()
    await watching.settled()
    expect(titled(watching.el)).toBe('Slik styler du Careless')
    expect(readCachedExperience(key7())?.experience.revision).toBe(4)
    unmountAll()
    localStorage.clear()

    const covering = await returning()
    ;(covering.el as unknown as { expanded: boolean }).expanded = true
    await covering.settled()
    covering.publish()
    await covering.settled()
    expect(titled(covering.el)).toBe('Slik styler du Careless')
    expect(readCachedExperience(key7())?.experience.revision).toBe(4)
  })

  it('the impression after a newer revision took over is of the revision on screen', async () => {
    const { el, settled, publish } = await returning()
    publish()
    await settled()
    vi.useFakeTimers()
    // The observers still watching: the one of the revision that left was disconnected.
    for (const io of FakeIntersectionObserver.instances.filter((o) => !o.disconnected)) io.cb([{ target: el, isIntersecting: true, intersectionRatio: 1 }])
    vi.advanceTimersByTime(1_000)
    vi.useRealTimers()
    const imp = events.filter((e) => e.name === 'component_impression')
    expect(imp).toHaveLength(1)
    expect(imp[0]!.props).toMatchObject({ experience_id: 7, revision: 4 })
  })

  it('an experience the service no longer has is forgotten: taken down at once, and not shown on the next visit', async () => {
    const { el, settled, answer: reply } = await returning()
    expect(root(el).querySelector('.surface')).not.toBeNull()
    reply({ message: 'Experience not found' }, { status: 404 })
    await settled()
    expect(root(el).querySelector('.surface')).toBeNull()
    expect(readCachedExperience(key7())).toBeNull()
    unmountAll()
    fetchMock.mockImplementation(answer({ message: 'Experience not found' }, { status: 404 }))
    expect(root(await mountReel()).querySelector('.surface')).toBeNull()
  })

  it('…but not from under a reader who touched it; and a failing service is not «gone»', async () => {
    const touched = await returning()
    ;(root(touched.el).querySelector('.ctrl.sound') as HTMLButtonElement).click()
    touched.answer({ message: 'Experience not found' }, { status: 404 })
    await touched.settled()
    expect(root(touched.el).querySelector('.surface')).not.toBeNull()
    expect(readCachedExperience(key7())).toBeNull() // the next visit does not show it
    unmountAll()

    const failing500 = await returning()
    failing500.answer({ message: 'boom' }, { status: 500 })
    await failing500.settled()
    expect(root(failing500.el).querySelector('.surface')).not.toBeNull()
    expect(readCachedExperience(key7())?.experience.revision).toBe(3)
  })

  it('a 304 keeps the cached revision; a network failure with a cached copy still renders', async () => {
    await mountReel()
    unmountAll()
    fetchMock.mockImplementation(answer(null, { status: 304, etag: 'W/"exp-7-r3"' }))
    const el = await mountReel()
    expect(position(el)).toBe('1/2')
    unmountAll()
    fetchMock.mockImplementation(failing())
    const offline = await mountReel()
    expect(position(offline)).toBe('1/2')
  })

  it('without a cached copy, a 404 or a network failure renders nothing', async () => {
    fetchMock.mockImplementation(answer({ message: 'Experience not found' }, { status: 404 }))
    const el = await mountReel()
    expect(root(el).querySelector('.surface')).toBeNull()
    expect(readCachedExperience(experienceCacheKey(apiKey, 7))).toBeNull()
    unmountAll()
    fetchMock.mockImplementation(failing())
    const el2 = await mountReel()
    expect(root(el2).querySelector('.surface')).toBeNull()
  })

  it('a preview (revision null) is never written to the cache', async () => {
    fetchMock.mockImplementation(answer(experience({ revision: null, preview: true })))
    await mountReel()
    expect(readCachedExperience(experienceCacheKey(apiKey, 7))).toBeNull()
  })

  it('the products failing to load leaves the videos playing, without cards', async () => {
    getByIds.mockRejectedValue(new Error('GraphQL down'))
    const el = await mountReel()
    expect(position(el)).toBe('1/2')
    expect(cards(el)).toHaveLength(0)
    expect(root(el).querySelector('.carousel')).toBeNull()
    expect(root(el).querySelector('video')).not.toBeNull()
  })
})

describe('vio-reel — video analytics (ADR-0043)', () => {
  // The auto listeners (select_item from vio:product-click) and the hide flush live in the started manager.
  beforeEach(() => Vio.analytics.start({ host: 'replit' }))
  afterEach(() => Vio.analytics.stop())

  async function playing(props: Record<string, unknown> = {}) {
    const el = await mountReel(props)
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    const video = root(el).querySelectorAll('video')[0]!
    const at = (t: number, duration = 12) => {
      Object.defineProperty(video, 'currentTime', { configurable: true, value: t })
      Object.defineProperty(video, 'duration', { configurable: true, value: duration })
      video.dispatchEvent(new Event('timeupdate'))
    }
    return { el, video, at }
  }
  const named = (name: string) => events.filter((e) => e.name === name)

  it('start (autoplay), 25 %, and the seconds watched on pause — with the experience, revision, video and position', async () => {
    const { video, at } = await playing({ vioSlot: 'reel-v' })
    video.dispatchEvent(new Event('play'))
    for (let t = 0; t <= 3.5; t += 0.5) at(t)
    video.dispatchEvent(new Event('pause'))
    const start = named('video_start')
    expect(start).toHaveLength(1)
    expect(start[0]!.context).toMatchObject({
      experience_id: 7,
      experience_revision: 3,
      video_id: 'influencer',
      video_index: 0,
      sponsor_id: 1338,
      location_id: 'reel-v',
      component_template_id: 'reel',
    })
    expect(start[0]!.props).toEqual({ autoplay: true })
    expect(named('video_progress').map((e) => e.context.video_percent)).toEqual([25])
    expect(named('video_watch').map((e) => e.context.watch_seconds)).toEqual([3.5])
  })

  it('a tap on a paused video starts it as not autoplay; sound on is a video_unmute of the video on screen', async () => {
    const { el, video } = await playing({ noAutoplay: true })
    ;(root(el).querySelector('.tap') as HTMLButtonElement).click()
    video.dispatchEvent(new Event('play'))
    video.dispatchEvent(new Event('playing'))
    expect(named('video_start')[0]!.props).toMatchObject({ autoplay: false })
    ;(root(el).querySelector('.ctrl.sound') as HTMLButtonElement).click()
    expect(named('video_unmute').map((e) => e.context.video_id)).toEqual(['influencer'])
  })

  it('video_start waits for the first frame and says how long the reader waited for it, and in which height', async () => {
    const { video } = await playing()
    video.dispatchEvent(new Event('play'))
    expect(named('video_start')).toHaveLength(0)
    Object.defineProperty(video, 'videoHeight', { configurable: true, value: 426 })
    video.dispatchEvent(new Event('playing'))
    const start = named('video_start')
    expect(start).toHaveLength(1)
    expect(start[0]!.props).toMatchObject({ autoplay: true, height: 426 })
    expect(start[0]!.props.startup_ms).toBeGreaterThanOrEqual(0)
    // Frames again after a stall: nothing more to say.
    video.dispatchEvent(new Event('playing'))
    expect(named('video_start')).toHaveLength(1)
  })

  it('a start whose frame never came is still sent — before anything else of its video, or when the page hides', async () => {
    const { video, at } = await playing()
    video.dispatchEvent(new Event('play'))
    at(0)
    at(0.4)
    expect(named('video_start')).toHaveLength(0)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    const start = named('video_start')
    expect(start).toHaveLength(1)
    expect(start[0]!.props).toEqual({ autoplay: true })
  })

  it('an editor\'s preview declares no slot and reports nothing', async () => {
    const el = await mountReel({ experienceId: 0, experience: experience({ revision: null, preview: true }), preview: true, vioSlot: 'vio-studio-preview' })
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    const video = root(el).querySelectorAll('video')[0]!
    video.dispatchEvent(new Event('play'))
    video.dispatchEvent(new Event('playing'))
    video.dispatchEvent(new Event('pause'))
    cards(el)[0]!.click()
    expect((el as any).effectiveSlot).toBe('')
    expect(events.filter((e) => /^video_|view_item_list|impression|sdk_error/.test(e.name))).toEqual([])
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/components/manifest'))).toHaveLength(0)
  })

  it('the list, the impression and the product click carry the experience (and the click, the video)', async () => {
    const { el } = await playing()
    expect(named('view_item_list')[0]!.context).toMatchObject({ experience_id: 7, experience_revision: 3, video_id: 'influencer', video_index: 0 })
    cards(el)[1]!.click()
    const click = named('select_item')
    expect(click).toHaveLength(1)
    expect(click[0]!.context).toMatchObject({ experience_id: 7, experience_revision: 3, video_id: 'influencer', video_index: 0 })
    expect(click[0]!.commerce.items.map((i: any) => i.product_id)).toEqual(['416053'])
  })

  it('swiping reports what the previous video played; the page hiding sends the rest before the analytics beacon', async () => {
    const { el, video, at } = await playing()
    video.dispatchEvent(new Event('play'))
    for (let t = 0; t <= 2; t += 0.5) at(t)
    await (el as any).activate(1)
    for (let i = 0; i < 3; i++) await settle(el)
    expect(named('video_watch').map((e) => [e.context.video_id, e.context.watch_seconds])).toEqual([['influencer', 2]])

    const second = root(el).querySelector('video')!
    expect(second.dataset.index).toBe('1')
    second.dispatchEvent(new Event('play'))
    for (let t = 0; t <= 1.5; t += 0.5) {
      Object.defineProperty(second, 'currentTime', { configurable: true, value: t })
      Object.defineProperty(second, 'duration', { configurable: true, value: 6 })
      second.dispatchEvent(new Event('timeupdate'))
    }
    // What is already queued goes out first (the queue also holds what the tests before this one left, and it
    // sends by itself at twenty): the beacon then carries what hiding adds, however many events came before.
    await (Vio.analytics as unknown as { flush(): Promise<void> }).flush()
    const beacon = vi.fn(() => true)
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: beacon })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    expect(named('video_watch').map((e) => [e.context.video_id, e.context.watch_seconds])).toEqual([
      ['influencer', 2],
      ['spray', 1.5],
    ])
    // the beacon the analytics manager sent on hiding already carries it
    const sent = (beacon.mock.calls as unknown as Array<[string, Blob]>).map(([, body]) => body)
    // jsdom's Blob has no text(): a FileReader reads it
    const read = (b: Blob) =>
      new Promise<string>((resolve) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result))
        r.readAsText(b)
      })
    const texts = await Promise.all(sent.map(read))
    expect(texts.some((t) => t.includes('"watch_seconds":1.5'))).toBe(true)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  })
})

describe('vio-reel — the purchase comes with it', () => {
  const shell = () => Array.from(document.querySelectorAll(`[${SHELL_ATTR}]`)).map((el) => el.localName)

  it('a page with no product page, cart or checkout gets them at the first product card — not before', async () => {
    const el = await mountReel()
    expect(shell()).toEqual([])
    const heard: Array<Record<string, unknown>> = []
    document.addEventListener('vio:product-click', (e) => heard.push((e as CustomEvent).detail), { once: true })
    cards(el)[0]!.click()
    expect(shell()).toEqual(['vio-product-detail', 'vio-cart', 'vio-checkout'])
    // They were there before the event that opens the product page.
    expect(heard).toHaveLength(1)
    expect(heard[0]).toMatchObject({ productId: '416052', experienceId: 7 })
    // The experience's look carries over.
    expect((document.querySelector('vio-cart') as HTMLElement).style.getPropertyValue('--vio-color-accent')).toBe('#ff0066')
  })

  it('no-shell leaves the product page, the cart and the checkout to the page', async () => {
    const el = await mountReel({ noShell: true })
    cards(el)[0]!.click()
    expect(shell()).toEqual([])
  })

  it('the cart button says how many items the cart has, and opens the cart', async () => {
    let count = 0
    vi.spyOn(Vio.cart, 'itemCount', 'get').mockImplementation(() => count)
    const el = await mountReel()
    const button = () => root(el).querySelector('.ctrl.cart') as HTMLButtonElement | null
    expect(button()).not.toBeNull()
    expect(button()!.querySelector('.count')).toBeNull()

    count = 2
    Vio.cart.dispatchEvent(new CustomEvent('change'))
    await settle(el)
    expect(button()!.getAttribute('aria-label')).toBe('Åpne handlekurven (2 varer)')
    expect(button()!.querySelector('.count')!.textContent).toBe('2')

    const show = vi.fn()
    const own = document.createElement('vio-cart') as HTMLElement & { show: () => void }
    own.show = show
    document.body.appendChild(own)
    try {
      button()!.click()
      await settle(el)
      expect(show).toHaveBeenCalledTimes(1)
    } finally {
      own.remove()
    }
  })

  it('with no-shell there is no cart button either', async () => {
    vi.spyOn(Vio.cart, 'itemCount', 'get').mockImplementation(() => 3)
    const el = await mountReel({ noShell: true })
    expect(root(el).querySelector('.ctrl.cart')).toBeNull()
  })

  it('an editor\'s preview can be bought from too: the product page, the cart and the cart button, and still nothing reported', async () => {
    vi.spyOn(Vio.cart, 'itemCount', 'get').mockImplementation(() => 1)
    const el = await mountReel({ experienceId: 0, experience: experience({ revision: null, preview: true }), preview: true, vioSlot: 'vio-dashboard-preview' })
    expect(shell()).toEqual([])
    const heard: Array<Record<string, unknown>> = []
    document.addEventListener('vio:product-click', (e) => heard.push((e as CustomEvent).detail), { once: true })
    cards(el)[0]!.click()
    expect(shell()).toEqual(['vio-product-detail', 'vio-cart', 'vio-checkout'])
    expect(heard).toHaveLength(1)
    expect(root(el).querySelector('.ctrl.cart .count')!.textContent).toBe('1')
    expect((el as any).effectiveSlot).toBe('')
    expect(events.filter((e) => /^video_|view_item_list|impression|sdk_error/.test(e.name))).toEqual([])
  })

  it('a preview with no-shell opens nothing (the studio\'s own dialog)', async () => {
    vi.spyOn(Vio.cart, 'itemCount', 'get').mockImplementation(() => 1)
    const el = await mountReel({ experienceId: 0, experience: experience({ revision: null, preview: true }), preview: true, noShell: true })
    cards(el)[0]!.click()
    expect(shell()).toEqual([])
    expect(root(el).querySelector('.ctrl.cart')).toBeNull()
  })
})

describe('vio-reel — the slot decides what plays (ADR-0042 point 4)', () => {
  /** A bootstrap whose campaign 12 holds `slots`, and one experience per id; an id not listed is a 404. */
  function site(slots: Array<Record<string, unknown>>, byId: Record<number, unknown>) {
    const boot = { campaign: { id: 12, name: 'Careless Aller' }, campaigns: [{ id: 12, name: 'Careless Aller', status: 'active', slots }] }
    fetchMock.mockImplementation((url: unknown) => {
      const u = String(url)
      const exp = u.match(/\/v2\/experiences\/(\d+)/)
      if (exp) {
        const body = byId[Number(exp[1])]
        return Promise.resolve(
          body
            ? new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
            : new Response('{"message":"Experience not found"}', { status: 404, headers: { 'Content-Type': 'application/json' } }),
        )
      }
      return Promise.resolve(new Response(u.includes('/v2/mobile/config') ? JSON.stringify(boot) : '{}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
    })
  }
  const asked = () => apiCalls().map(([url]) => Number(String(url).match(/experiences\/(\d+)/)![1]))
  const other = () => experience({ id: 9, title: 'Høstens favoritter', videos: [experience().videos[1]] })

  it('an experience Vio put in the reel\'s slot is shown in place of the one the page names', async () => {
    site([{ name: 'article-12-reel', experienceId: 9 }], { 7: experience(), 9: other() })
    const el = await mountReel({ vioSlot: 'article-12-reel' })
    expect(root(el).querySelectorAll('video')).toHaveLength(1)
    expect(titled(el)).toBe('Høstens favoritter')
    expect(asked()).toContain(9)
  })

  it('a reel with only a slot shows what the slot holds', async () => {
    site([{ name: 'article-12-reel', experienceId: 9 }], { 9: other() })
    const el = await mountReel({ experienceId: 0, vioSlot: 'article-12-reel' })
    expect(root(el).querySelectorAll('video')).toHaveLength(1)
    expect(asked()).toEqual([9])
  })

  it('a slot with nothing in it leaves the page\'s own experience; with no experience either, nothing is asked or shown', async () => {
    site([{ name: 'article-12-reel' }], { 7: experience() })
    const own = await mountReel({ vioSlot: 'article-12-reel' })
    expect(position(own)).toBe('1/2')
    expect(asked()).toEqual([7])

    fetchMock.mockClear()
    const empty = await mountReel({ experienceId: 0, vioSlot: 'article-12-reel' })
    expect(root(empty).querySelector('.surface')).toBeNull()
    expect(apiCalls()).toHaveLength(0)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('the placed experience not loading falls back to the page\'s own rather than to nothing', async () => {
    site([{ name: 'article-12-reel', experienceId: 9 }], { 7: experience() })
    const el = await mountReel({ vioSlot: 'article-12-reel' })
    expect(position(el)).toBe('1/2')
    expect(titled(el)).toBe('Slik styler du Careless')
  })

  it('the bootstrap failing leaves the page\'s own experience playing', async () => {
    vi.spyOn(Vio, 'bootstrap').mockRejectedValue(new Error('[Vio] bootstrap recently failed — backing off'))
    const el = await mountReel({ vioSlot: 'article-12-reel' })
    expect(position(el)).toBe('1/2')
    expect(apiCalls()).toHaveLength(1)
  })
})

describe('vio-reel — «Gratis frakt» on the cards', () => {
  const observers = (el: HTMLElement) => FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el))
  const onScreen = async (el: HTMLElement) => {
    observers(el).forEach((o) => o.show(1))
    for (let i = 0; i < 4; i++) await settle(el)
  }
  const rate = (price: number, over: Record<string, unknown> = {}) => ({ id: `r${price}`, name: 'Posten', price, currency: 'NOK', default: true, description: '', logoUrl: '', ...over })
  /** What each card of the video on screen says about its delivery. */
  const free = (el: HTMLElement) => cards(el).map((c) => c.querySelector('.free')?.textContent?.trim() ?? null)
  let ratesByIds: ReturnType<typeof vi.fn>

  beforeEach(() => {
    resetConnection()
    // 416052 has a free delivery, 416053 costs, 416056's rates could not be read.
    ratesByIds = vi.fn().mockResolvedValue(new Map<number, unknown>([[416052, [rate(0), rate(79)]], [416053, [rate(59)]], [416056, null]]))
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds, getShippingRatesByIds: ratesByIds } } } as any)
  })
  afterEach(() => resetConnection())

  it('a product with a free delivery says so on its card; one that costs does not — asked in one request for all of them', async () => {
    const el = await mountReel({ noAutoplay: true })
    await onScreen(el)
    expect(ratesByIds).toHaveBeenCalledTimes(1)
    expect(ratesByIds).toHaveBeenCalledWith([416052, 416053, 416056], { currency: 'NOK' })
    expect(free(el)).toEqual(['Gratis frakt', null])
    // Beside «Salg», in the same row.
    expect(cards(el)[0]!.querySelector('.tags .free')).not.toBeNull()
  })

  it('waits for the first frame: until then the connection is the video’s', async () => {
    const el = await mountReel()
    await onScreen(el)
    expect(connectionHeld()).toBe(true)
    expect(ratesByIds).not.toHaveBeenCalled()
    expect(free(el)).toEqual([null, null])
    root(el).querySelector('video')!.dispatchEvent(new Event('loadeddata'))
    for (let i = 0; i < 4; i++) await settle(el)
    expect(ratesByIds).toHaveBeenCalledTimes(1)
    expect(free(el)).toEqual(['Gratis frakt', null])
  })

  it('a reel the reader is not near asks for nothing; it asks when they get there', async () => {
    const el = await mountReel({ noAutoplay: true })
    observers(el).forEach((o) => o.show(0))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(ratesByIds).not.toHaveBeenCalled()
    await onScreen(el)
    expect(ratesByIds).toHaveBeenCalledTimes(1)
  })

  it('the campaign’s free shipping makes its method free — for the page’s country only', async () => {
    const campaign = vi.spyOn(Vio, 'campaignFreeShipping').mockReturnValue({ shippingId: 'r59', name: '', countries: ['NO'] })
    const el = await mountReel({ noAutoplay: true })
    await onScreen(el)
    expect(campaign).toHaveBeenCalledWith(1338, { campaignId: 12 })
    expect(free(el)).toEqual(['Gratis frakt', 'Gratis frakt'])
    unmountAll()
    campaign.mockReturnValue({ shippingId: 'r59', name: '', countries: ['SE'] })
    const other = await mountReel({ noAutoplay: true })
    await onScreen(other)
    expect(free(other)).toEqual(['Gratis frakt', null])
  })

  it('a pick-up at 0 is not a free delivery', async () => {
    ratesByIds.mockResolvedValue(new Map<number, unknown>([[416052, [rate(0, { name: 'Hent selv' }), rate(79)]], [416053, [rate(0)]]]))
    const el = await mountReel({ noAutoplay: true })
    await onScreen(el)
    expect(free(el)).toEqual([null, 'Gratis frakt'])
  })

  it('a brand whose checkout picks the delivery says nothing and asks for nothing', async () => {
    vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({ commerce: { paymentMethods: ['kustom'] } } as any)
    const el = await mountReel({ noAutoplay: true })
    await onScreen(el)
    expect(ratesByIds).not.toHaveBeenCalled()
    expect(free(el)).toEqual([null, null])
  })

  it('`free-shipping-label`: another text is shown; empty shows none and asks for nothing', async () => {
    const el = await mountReel({ noAutoplay: true, freeShippingLabel: 'Gratis frakt' })
    await onScreen(el)
    expect(free(el)).toEqual(['Gratis frakt', null])
    unmountAll()
    ratesByIds.mockClear()
    const none = await mountReel({ noAutoplay: true, freeShippingLabel: '' })
    await onScreen(none)
    expect(ratesByIds).not.toHaveBeenCalled()
    expect(free(none)).toEqual([null, null])
    // Set later: asked then.
    ;(none as unknown as { freeShippingLabel: string }).freeShippingLabel = 'Gratis frakt'
    for (let i = 0; i < 4; i++) await settle(none)
    expect(ratesByIds).toHaveBeenCalledTimes(1)
    expect(free(none)).toEqual(['Gratis frakt', null])
  })

  it('rates that cannot be read leave the cards as they are', async () => {
    ratesByIds.mockRejectedValue(new Error('GraphQL down'))
    const el = await mountReel({ noAutoplay: true })
    await onScreen(el)
    expect(cards(el)).toHaveLength(2)
    expect(free(el)).toEqual([null, null])
  })

  it('a catalogue without the lookup (a host’s stand-in) is not asked', async () => {
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds } } } as any)
    const el = await mountReel({ noAutoplay: true })
    await onScreen(el)
    expect(free(el)).toEqual([null, null])
  })
})

describe('vio-reel — the products on the bar, and the reader going to another card (Angelo, 2026-12-09)', () => {
  const onScreen = async (el: HTMLElement) => {
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
  }
  /** The video on screen, loaded: a clock the test reads and moves, and how long the file really is. */
  const loaded = async (el: HTMLElement, duration = 12) => {
    await onScreen(el)
    const video = root(el).querySelector('video')!
    const clock = { at: 0 }
    Object.defineProperty(video, 'duration', { configurable: true, value: duration })
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => clock.at, set: (v: number) => (clock.at = v) })
    video.dispatchEvent(new Event('loadeddata'))
    await settle(el)
    return {
      clock,
      /** The video plays on to second `at`. */
      playsTo: async (at: number) => {
        clock.at = at
        video.dispatchEvent(new Event('timeupdate'))
        await settle(el)
      },
    }
  }
  /** Three products: the first shown from the start, the other two brought up by a cue. */
  const threeProducts = (cues: Array<{ productId: number; at: number }> = [{ productId: 416053, at: 4 }, { productId: 416056, at: 8 }]) => {
    const doc = experience() as { videos: Array<Record<string, any>> }
    doc.videos[0]!.products = [416052, 416053, 416056].map((productId) => ({ productId, imageOverrideUrl: null, focal: null }))
    doc.videos[0]!.cues = cues
    return doc
  }
  /**
   * jsdom lays nothing out: the row gets the measures of a phone — a row 390
   * wide, its cards 345 wide and 9 apart, 14 in from each end. Three cards
   * leave 691 to scroll; the second is at the start of the row at 354.
   */
  const row = (el: HTMLElement) => {
    const rail = root(el).querySelector('.rail') as HTMLElement
    const list = cards(el)
    list.forEach((card, i) => {
      Object.defineProperty(card, 'offsetLeft', { configurable: true, value: 14 + i * 354 })
      card.getBoundingClientRect = () => ({ width: 345 }) as DOMRect
    })
    let left = 0
    Object.defineProperty(rail, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => (left = v) })
    Object.defineProperty(rail, 'clientWidth', { configurable: true, value: 390 })
    Object.defineProperty(rail, 'scrollWidth', { configurable: true, value: 14 + list.length * 354 - 9 + 14 })
    // What the browser does when the reel or the arrows move the row: it gets there, and says it scrolled.
    const scrollTo = vi.fn((to: { left: number }) => {
      left = to.left
      rail.dispatchEvent(new Event('scroll'))
    })
    const scrollBy = vi.fn((by: { left: number }) => {
      left += by.left
      rail.dispatchEvent(new Event('scroll'))
    })
    Object.assign(rail, { scrollTo, scrollBy })
    return {
      rail,
      scrollTo,
      /** The reader's finger or wheel leaves the row at `to`. */
      readerScrolls: (to: number) => {
        rail.dispatchEvent(new Event('wheel'))
        left = to
        rail.dispatchEvent(new Event('scroll'))
      },
    }
  }
  /** Long enough for a row to count as at rest. */
  const rest = async (el: HTMLElement) => {
    await new Promise((r) => setTimeout(r, 260))
    await settle(el)
  }
  const marked = (el: HTMLElement) => cards(el).map((c) => c.classList.contains('current'))
  const marks = (el: HTMLElement) => Array.from(root(el).querySelectorAll<HTMLElement>('.seek .marks i'))

  it('the reader going to another card is reported, with the product they went to', async () => {
    Vio.analytics.start({ host: 'replit' })
    try {
      fetchMock.mockImplementation(answer(threeProducts()))
      const el = await mountReel()
      await loaded(el)
      const { readerScrolls } = row(el)
      readerScrolls(354)
      await rest(el)
      const taps = events.filter((e) => e.name === 'cta_click').map((e) => e.context)
      expect(taps).toHaveLength(1)
      expect(taps[0]).toMatchObject({ cta: 'reel_product_scroll', cta_location: 'reel', product_id: '416053', experience_id: 7, video_id: 'influencer', video_index: 0 })
    } finally {
      Vio.analytics.stop()
    }
  })

  it('the bar is marked where a cue brings a product up', async () => {
    const el = await mountReel()
    await loaded(el)
    // Cues at 0:02 and 0:08 of 0:12.
    expect(marks(el).map((m) => m.dataset.at)).toEqual(['2', '8'])
    expect(marks(el).map((m) => m.getAttribute('style'))).toEqual(['--_m:0.1667', '--_m:0.6667'])
    // Drawn for the eye only: the bar is still one control, the one that was there.
    expect(root(el).querySelector('.seek .marks')!.getAttribute('aria-hidden')).toBe('true')
    expect(root(el).querySelectorAll('.seek input[type="range"]')).toHaveLength(1)
    // …and what has played is told to the line.
    const bar = root(el).querySelector('.seek .bar') as HTMLElement
    expect(bar.getAttribute('style')).toBe('--_at:0.0000')
    const input = root(el).querySelector('.seek input') as HTMLInputElement
    input.value = '9'
    input.dispatchEvent(new Event('input'))
    await settle(el)
    expect(bar.getAttribute('style')).toBe('--_at:0.7500')
  })

  it('no mark at the very start, past the end of the file, or for a product without a card', async () => {
    const doc = experience() as { videos: Array<Record<string, any>> }
    doc.videos[0]!.products.push({ productId: 999999, imageOverrideUrl: null, focal: null })
    doc.videos[0]!.cues = [
      { productId: 416052, at: 0 },
      { productId: 416053, at: 3 },
      // The catalogue does not know this one: it has no card.
      { productId: 999999, at: 5 },
      { productId: 416053, at: 6 },
      // The document says 12 seconds; the file is 9 long.
      { productId: 416052, at: 10 },
    ]
    fetchMock.mockImplementation(answer(doc))
    const el = await mountReel()
    await loaded(el, 9)
    expect(cards(el).map((c) => c.dataset.product)).toEqual(['416052', '416053'])
    expect(marks(el).map((m) => m.dataset.at)).toEqual(['3', '6'])
  })

  it('a video without cues has its bar, with nothing marked on it', async () => {
    const bare = experience() as { videos: Array<Record<string, any>> }
    bare.videos[0]!.cues = []
    fetchMock.mockImplementation(answer(bare))
    const el = await mountReel()
    await loaded(el)
    expect(root(el).querySelector('.seek input')).not.toBeNull()
    expect(marks(el)).toHaveLength(0)
  })

  it('the reader takes the row to another card: the video goes to the second that product comes up, and goes on playing', async () => {
    fetchMock.mockImplementation(answer(threeProducts()))
    const el = await mountReel()
    const { clock } = await loaded(el)
    const { readerScrolls } = row(el)
    const pause = HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>
    pause.mockClear()
    expect(marked(el)).toEqual([true, false, false])

    // The second card at the start of the row.
    readerScrolls(354)
    // Not while it moves: only where it stops.
    expect(clock.at).toBe(0)
    await rest(el)
    expect(clock.at).toBe(4)
    expect(marked(el)).toEqual([false, true, false])

    // The far end of the row: the last card cannot get to the start, and it is the one the row stopped on.
    readerScrolls(691)
    await rest(el)
    expect(clock.at).toBe(8)
    expect(marked(el)).toEqual([false, false, true])

    // Back on the first card — no cue names it: it is the product of the start.
    readerScrolls(0)
    await rest(el)
    expect(clock.at).toBe(0)
    expect(marked(el)).toEqual([true, false, false])
    expect(pause).not.toHaveBeenCalled()
  })

  it('a row that stops between two cards is on the nearer one, and several moves in a row count once', async () => {
    fetchMock.mockImplementation(answer(threeProducts()))
    const el = await mountReel()
    const { clock } = await loaded(el)
    const { readerScrolls } = row(el)
    let seeks = 0
    const video = root(el).querySelector('video')!
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => clock.at, set: (v: number) => ((clock.at = v), seeks++) })
    readerScrolls(60)
    readerScrolls(140)
    readerScrolls(230)
    await rest(el)
    // 230 is nearer the second card (354) than the first (0).
    expect(clock.at).toBe(4)
    expect(seeks).toBe(1)
    // Stopping again on the card the video is on asks nothing of the video.
    readerScrolls(300)
    await rest(el)
    expect(seeks).toBe(1)
  })

  it('a card whose product the video never marks moves nothing', async () => {
    fetchMock.mockImplementation(answer(threeProducts([{ productId: 416056, at: 8 }])))
    const el = await mountReel()
    const { clock, playsTo } = await loaded(el)
    const { readerScrolls } = row(el)
    await playsTo(2.5)
    readerScrolls(354)
    await rest(el)
    expect(clock.at).toBe(2.5)
    expect(marked(el)).toEqual([true, false, false])
  })

  it('with a finger on the row nothing moves — not the video, and not the row under the finger; it does when the finger lets go', async () => {
    fetchMock.mockImplementation(answer(threeProducts()))
    const el = await mountReel()
    const { clock, playsTo } = await loaded(el)
    const { rail, scrollTo, readerScrolls } = row(el)
    rail.dispatchEvent(new Event('touchstart'))
    readerScrolls(691)
    await rest(el)
    expect(clock.at).toBe(0)
    // Meanwhile the video gets to the second product: its card is marked, and the row stays where the finger has it.
    await playsTo(4.5)
    expect(marked(el)).toEqual([false, true, false])
    expect(scrollTo).not.toHaveBeenCalled()
    expect(rail.scrollLeft).toBe(691)
    await rest(el)
    expect(clock.at).toBe(4.5)

    rail.dispatchEvent(new Event('touchend'))
    await rest(el)
    expect(clock.at).toBe(8)
    expect(marked(el)).toEqual([false, false, true])
  })

  it('the row the video moves by itself is not the reader: the video is not sent back', async () => {
    fetchMock.mockImplementation(answer(threeProducts()))
    const el = await mountReel()
    const { clock, playsTo } = await loaded(el)
    const { rail, scrollTo } = row(el)
    // A row that glides: it says it scrolled while it is still on the first card.
    scrollTo.mockImplementation(() => rail.dispatchEvent(new Event('scroll')))
    await playsTo(4.5)
    expect(marked(el)).toEqual([false, true, false])
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(scrollTo.mock.calls[0]![0]).toMatchObject({ left: 354 })
    await rest(el)
    expect(clock.at).toBe(4.5)
    expect(marked(el)).toEqual([false, true, false])
  })

  it('the arrows over the cards are the reader too', async () => {
    fetchMock.mockImplementation(answer(threeProducts()))
    const el = await mountReel()
    const { clock } = await loaded(el)
    row(el)
    ;(root(el).querySelector('.arrow[aria-label="Neste produkt"]') as HTMLButtonElement).click()
    await rest(el)
    expect(clock.at).toBe(4)
    expect(marked(el)).toEqual([false, true, false])
    ;(root(el).querySelector('.arrow[aria-label="Forrige produkt"]') as HTMLButtonElement).click()
    await rest(el)
    expect(clock.at).toBe(0)
    expect(marked(el)).toEqual([true, false, false])
  })

  it('a row moved just before the video changes asks nothing of the next video', async () => {
    const doc = threeProducts()
    doc.videos[1] = { ...doc.videos[0]!, id: 'second', media: { ...doc.videos[0]!.media, mediaId: 2, playbackUrl: 'https://v.test/b.mp4' } }
    fetchMock.mockImplementation(answer(doc))
    const el = await mountReel({ expanded: true })
    const { clock } = await loaded(el)
    const { readerScrolls } = row(el)
    readerScrolls(354)
    // Before the row is at rest, the reader is on the next video.
    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    await new Promise((r) => setTimeout(r, 500))
    await settle(el)
    expect(position(el)).toBe('2/2')
    // The video that left was not moved, and the one on screen starts at its start.
    expect(clock.at).toBe(0)
    const now = root(el).querySelector('video.media[data-slot="active"]') as HTMLVideoElement
    expect(now.dataset.index).toBe('1')
    expect(now.currentTime).toBe(0)
  })

  it('one below the other, only the video that plays answers to its row', async () => {
    const doc = threeProducts()
    doc.videos[1] = { ...doc.videos[0]!, id: 'second', media: { ...doc.videos[0]!.media, mediaId: 2, playbackUrl: 'https://v.test/b.mp4' } }
    fetchMock.mockImplementation(answer({ ...doc, player: { fullscreen: false } }))
    const el = await mountReel()
    const { clock } = await loaded(el)
    const blocks = Array.from(root(el).querySelectorAll<HTMLElement>('.surface'))
    expect(blocks.map((b) => b.dataset.index)).toEqual(['0', '1'])
    // The row of the block below, which is not the one playing.
    const below = blocks[1]!.querySelector('.rail') as HTMLElement
    const belowCards = Array.from(below.querySelectorAll<HTMLElement>('.card'))
    expect(belowCards).toHaveLength(3)
    belowCards.forEach((card, i) => Object.defineProperty(card, 'offsetLeft', { configurable: true, value: 14 + i * 354 }))
    Object.defineProperty(below, 'scrollLeft', { configurable: true, value: 354 })
    Object.defineProperty(below, 'clientWidth', { configurable: true, value: 390 })
    Object.defineProperty(below, 'scrollWidth', { configurable: true, value: 1081 })
    below.dispatchEvent(new Event('scroll'))
    await rest(el)
    expect(clock.at).toBe(0)
    // Its own row does.
    const { readerScrolls } = row(el)
    readerScrolls(354)
    await rest(el)
    expect(clock.at).toBe(4)
  })
})

describe('vio-reel — whose reel it is, what its texts say and what its tags show are decided in Vio (Angelo, 2026-12-10)', () => {
  const identity = (over: Record<string, unknown> = {}) =>
    vi.spyOn(Vio, 'sponsorIdentity').mockReturnValue({ id: 1338, name: 'Faves', logoUrl: null, avatarUrl: null, ...over } as any)
  /** What each video says over itself: the name, the avatar's image (or the letters in its place) and whether the image fills the mark. */
  const heads = (el: HTMLElement) =>
    Array.from(root(el).querySelectorAll('.head')).map((head) => ({
      name: head.querySelector('.brand-name')?.textContent ?? null,
      image: head.querySelector('.logo img')?.getAttribute('src') ?? null,
      letters: head.querySelector('.logo.initials')?.textContent ?? null,
      fills: !!head.querySelector('.logo.avatar'),
    }))
  /** Both videos drawn, one below the other: each one says whose it is. */
  const stackedPlayer = { fullscreen: false, opens: 'load' }
  const onOffer = () => getByIds.mockResolvedValue([{ ...products[0], price: { amount: 400, currency_code: 'NOK', compare_at: 524 } }, products[1], products[2]])
  /** The reel is on screen: the card of the product the video shows is marked. */
  const seen = async (el: HTMLElement) => {
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    return el
  }

  it('the avatar is the brand’s own in Vio: its avatar fills the mark', async () => {
    identity({ logoUrl: 'https://cdn.test/faves-logo.png', avatarUrl: 'https://cdn.test/faves-avatar.png' })
    const el = await mountReel()
    expect(heads(el)).toEqual([{ name: 'Faves', image: 'https://cdn.test/faves-avatar.png', letters: null, fills: true }])
    expect(root(el).querySelector('.logo img')!.getAttribute('alt')).toBe('Faves')
  })

  it('a brand with a logo and no avatar: the logo, shown whole', async () => {
    identity({ logoUrl: 'https://cdn.test/faves-logo.png' })
    const el = await mountReel()
    expect(heads(el)).toEqual([{ name: 'Faves', image: 'https://cdn.test/faves-logo.png', letters: null, fills: false }])
  })

  it('a brand with neither: the first letters of its name', async () => {
    identity()
    const el = await mountReel()
    expect(heads(el)).toEqual([{ name: 'Faves', image: null, letters: 'Fa', fills: false }])
  })

  it('an avatar that does not load gives way to the letters', async () => {
    identity({ avatarUrl: 'https://cdn.test/gone.png' })
    const el = await mountReel()
    root(el).querySelector('.logo img')!.dispatchEvent(new Event('error'))
    await settle(el)
    expect(heads(el)).toEqual([{ name: 'Faves', image: null, letters: 'Fa', fills: false }])
  })

  it('the reel says who it is of in Vio: that name and avatar take the brand’s place', async () => {
    identity({ avatarUrl: 'https://cdn.test/faves-avatar.png' })
    fetchMock.mockImplementation(answer(experience({ brand: { name: 'Vendela Kirsebom', logoUrl: 'https://cdn.test/vk.png' } })))
    const el = await mountReel()
    expect(heads(el)).toEqual([{ name: 'Vendela Kirsebom', image: 'https://cdn.test/vk.png', letters: null, fills: true }])
  })

  it('the card of a product without a brand of its own is of the reel’s', async () => {
    identity()
    getByIds.mockResolvedValue(products.map((p) => ({ ...p, brand: '' })))
    fetchMock.mockImplementation(answer(experience({ brand: { name: 'Vendela Kirsebom', logoUrl: null } })))
    const el = await mountReel()
    expect(cards(el)[0]!.querySelector('.b')!.textContent).toBe('Vendela Kirsebom')
  })

  it('a card does not say the brand twice: the name under the brand line starts at what the product is', async () => {
    identity()
    getByIds.mockResolvedValue(
      products.map((p, i) => ({ ...p, brand: 'NUDE BEAUTY', title: i === 0 ? 'Nude Beauty Shaping Brow Gel' : 'Kiss Lip Oil 07 Angel' })),
    )
    const el = await mountReel()
    const said = cards(el).map((card) => [card.querySelector('.b')!.textContent, card.querySelector('.n')!.textContent, card.getAttribute('aria-label')])
    // Starts with the brand: it comes off, and the card is read out with the brand once.
    expect(said[0]).toEqual(['NUDE BEAUTY', 'Shaping Brow Gel', 'NUDE BEAUTY Shaping Brow Gel'])
    // Does not: untouched.
    expect(said[1]).toEqual(['NUDE BEAUTY', 'Kiss Lip Oil 07 Angel', 'NUDE BEAUTY Kiss Lip Oil 07 Angel'])
  })

  it('only an avatar said in Vio: the brand keeps its name', async () => {
    identity({ avatarUrl: 'https://cdn.test/faves-avatar.png' })
    fetchMock.mockImplementation(answer(experience({ brand: { name: null, logoUrl: 'https://cdn.test/december.png' } })))
    const el = await mountReel()
    expect(heads(el)).toEqual([{ name: 'Faves', image: 'https://cdn.test/december.png', letters: null, fills: true }])
  })

  it('a video of another brand says its own; a name without an image is not put beside someone else’s avatar', async () => {
    identity({ avatarUrl: 'https://cdn.test/faves-avatar.png' })
    const doc = experience({ player: stackedPlayer, brand: { name: 'Vendela Kirsebom', logoUrl: 'https://cdn.test/vk.png' } })
    doc.videos[1] = { ...doc.videos[1]!, brand: { name: 'NUDE Beauty', logoUrl: null } } as any
    fetchMock.mockImplementation(answer(doc))
    const el = await mountReel()
    expect(heads(el)).toEqual([
      { name: 'Vendela Kirsebom', image: 'https://cdn.test/vk.png', letters: null, fills: true },
      { name: 'NUDE Beauty', image: null, letters: 'NB', fills: false },
    ])
  })

  it('a video that says only its avatar keeps the reel’s name', async () => {
    identity()
    const doc = experience({ player: stackedPlayer, brand: { name: 'Vendela Kirsebom', logoUrl: null } })
    doc.videos[1] = { ...doc.videos[1]!, brand: { name: null, logoUrl: 'https://cdn.test/vk-2.png' } } as any
    fetchMock.mockImplementation(answer(doc))
    const el = await mountReel()
    expect(heads(el)).toEqual([
      { name: 'Vendela Kirsebom', image: null, letters: 'VK', fills: false },
      { name: 'Vendela Kirsebom', image: 'https://cdn.test/vk-2.png', letters: null, fills: true },
    ])
  })

  it('an image that is not https is no avatar', async () => {
    identity()
    fetchMock.mockImplementation(answer(experience({ brand: { name: 'Vendela Kirsebom', logoUrl: 'javascript:alert(1)' } })))
    const el = await mountReel()
    expect(heads(el)).toEqual([{ name: 'Vendela Kirsebom', image: null, letters: 'VK', fills: false }])
  })

  it('the texts Vio says win over the page’s own; the sale text is the ribbon’s, without its `{percent}` — the discount is said over the video', async () => {
    onOffer()
    fetchMock.mockImplementation(answer(experience({ labels: { products: 'Shop the look', cue: 'Vises nå', sale: 'Kupp −{percent} %', freeShipping: null } })))
    const el = await seen(await mountReel({ productsLabel: 'Kjøp', cueLabel: 'Nå', saleLabel: 'Tilbud' }))
    expect(root(el).querySelector('.label')!.textContent).toBe('Shop the look')
    expect(cards(el)[0]!.querySelector('.now')!.textContent!.trim()).toBe('Vises nå')
    expect(cards(el)[0]!.querySelector('.ribbon')!.textContent).toBe('Kupp')
    expect(cards(el)[0]!.querySelector('.sale')).toBeNull()
    expect(cards(el)[1]!.querySelector('.ribbon, .sale')).toBeNull()
    // 524 → 400 is 23.7 % off.
    expect(root(el).querySelector('.offers .offer-badge.percent')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Rabatt −24%')
  })

  it('a sale text that is only the discount leaves «Salg» on the ribbon', async () => {
    onOffer()
    fetchMock.mockImplementation(answer(experience({ labels: { products: null, cue: null, sale: '−{percent} %', freeShipping: null } })))
    const el = await seen(await mountReel())
    expect(cards(el)[0]!.querySelector('.ribbon')!.textContent).toBe('Salg')
    expect(cards(el)[0]!.querySelector('.sale')).toBeNull()
  })

  it('a sale text too long for a ribbon stays a tag under the price, whole', async () => {
    onOffer()
    fetchMock.mockImplementation(answer(experience({ labels: { products: null, cue: null, sale: 'Spar {percent} % i dag', freeShipping: null } })))
    const el = await seen(await mountReel())
    expect(cards(el)[0]!.querySelector('.ribbon')).toBeNull()
    // 524 → 400 is 23.7 % off.
    expect(cards(el)[0]!.querySelector('.tags .sale')!.textContent).toBe('Spar 24 % i dag')
  })

  it('what Vio does not say is the page’s: `sale-label` and the others, else Norwegian', async () => {
    onOffer()
    const el = await seen(await mountReel({ productsLabel: 'Kjøp', cueLabel: 'Nå', saleLabel: 'Tilbud' }))
    expect(root(el).querySelector('.label')!.textContent).toBe('Kjøp')
    expect(cards(el)[0]!.querySelector('.now')!.textContent!.trim()).toBe('Nå')
    expect(cards(el)[0]!.querySelector('.ribbon')!.textContent).toBe('Tilbud')
  })

  it('a text Vio leaves empty is not shown', async () => {
    onOffer()
    fetchMock.mockImplementation(answer(experience({ labels: { products: '', cue: '', sale: '', freeShipping: '' } })))
    const el = await seen(await mountReel())
    // Two products: the arrows stay, without a heading.
    expect(root(el).querySelector('.label')!.textContent).toBe('')
    expect(root(el).querySelector('.how-many')!.textContent).toBe('2 produkter')
    expect(root(el).querySelector('.now')).toBeNull()
    // The card of the product on screen is still marked.
    expect(cards(el)[0]!.classList.contains('current')).toBe(true)
    expect(root(el).querySelector('.ribbon, .sale')).toBeNull()
    // The price before is still struck.
    expect(cards(el)[0]!.querySelector('.was')!.textContent).toContain('524')
  })

  it('no heading and one product: nothing over the card', async () => {
    const doc = experience({ labels: { products: '' } })
    doc.videos = [doc.videos[1]!]
    fetchMock.mockImplementation(answer(doc))
    const el = await mountReel()
    expect(cards(el)).toHaveLength(1)
    expect(root(el).querySelector('.carousel-head')).toBeNull()
  })

  it('free delivery: the text Vio says; empty in Vio asks for no rates, whatever the page says', async () => {
    resetConnection()
    const rates = vi.fn().mockResolvedValue(new Map<number, unknown>([[416052, [{ id: 'r0', name: 'Posten', price: 0, currency: 'NOK', default: true, description: '', logoUrl: '' }]]]))
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds, getShippingRatesByIds: rates } } } as any)
    const shown = async (el: HTMLElement) => {
      FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
      for (let i = 0; i < 4; i++) await settle(el)
      return cards(el).map((c) => c.querySelector('.free')?.textContent?.trim() ?? null)
    }
    fetchMock.mockImplementation(answer(experience({ labels: { freeShipping: 'Gratis levering' } })))
    const el = await mountReel({ noAutoplay: true, freeShippingLabel: 'Gratis frakt' })
    expect(await shown(el)).toEqual(['Gratis levering', null])
    expect(rates).toHaveBeenCalledTimes(1)
    resetConnection()
  })

  it('free delivery left empty in Vio: no card says it and no rates are asked', async () => {
    resetConnection()
    const rates = vi.fn().mockResolvedValue(new Map<number, unknown>())
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds, getShippingRatesByIds: rates } } } as any)
    fetchMock.mockImplementation(answer(experience({ labels: { freeShipping: '' } })))
    const el = await mountReel({ noAutoplay: true, freeShippingLabel: 'Gratis frakt' })
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 4; i++) await settle(el)
    expect(root(el).querySelector('.free')).toBeNull()
    expect(rates).not.toHaveBeenCalled()
    resetConnection()
  })
})

describe('vio-reel — the brand’s promotion in Vio is the tag and the price of its cards (ADR-0044; Angelo, 2026-12-10)', () => {
  const NOW = Date.parse('2026-12-10T12:00:00Z')
  const BLACK = {
    id: 'promo-1',
    title: 'Julesalg −25 %',
    percentage: 25,
    startsAt: '2026-12-01T00:00:00Z',
    endsAt: '2026-12-10T12:00:30Z',
    markets: null,
    productIds: [416052],
  }
  const withPromotions = (promotions: unknown[]) =>
    vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({ id: 1338, name: 'Faves', commerce: { apiKey: 'k', promotions } } as any)
  const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? null

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    vi.setSystemTime(NOW)
  })

  it('a product in a live promotion: its title is the tag, its price the price, the list price struck — the others as always', async () => {
    withPromotions([BLACK])
    const el = await mountReel()
    const [first, second] = cards(el)
    expect(text(first!.querySelector('.sale.promo'))).toBe('Kampanje Julesalg −25 %')
    expect(text(first!.querySelector('.p'))).toBe('Kampanjepris 393 Kr')
    expect(first!.querySelector('.p')!.classList.contains('reduced')).toBe(true)
    expect(text(first!.querySelector('.was'))).toBe('Ordinær pris 524 Kr')
    expect(second!.querySelector('.sale')).toBeNull()
    expect(text(second!.querySelector('.p'))).toContain('299')
  })

  it('the tag in the brand’s colours when it has them', async () => {
    withPromotions([{ ...BLACK, badge: { background: '#ff3366', text: '#ffffff' } }])
    const el = await mountReel()
    expect(cards(el)[0]!.querySelector('.sale.promo')!.getAttribute('style')).toBe('background:#ff3366;color:#ffffff')
  })

  it('the promotion takes the place of the sale tag, and its price before is the shop’s own', async () => {
    withPromotions([BLACK])
    getByIds.mockResolvedValue([{ ...products[0], price: { amount: 524, currency_code: 'NOK', compare_at: 600 } }, products[1], products[2]])
    const el = await mountReel()
    const first = cards(el)[0]!
    expect(first.querySelectorAll('.sale')).toHaveLength(1)
    expect(text(first.querySelector('.sale'))).toBe('Kampanje Julesalg −25 %')
    expect(text(first.querySelector('.was'))).toBe('Ordinær pris 600 Kr')
  })

  it('when the promotion ends the card goes back to its price, on a page left open', async () => {
    withPromotions([BLACK])
    const el = await mountReel()
    expect(cards(el)[0]!.querySelector('.sale.promo')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(31_000)
    await settle(el)
    expect(cards(el)[0]!.querySelector('.sale')).toBeNull()
    expect(text(cards(el)[0]!.querySelector('.p'))).toContain('524')
    expect(cards(el)[0]!.querySelector('.was')).toBeNull()
  })

  it('a promotion that has not started shows nothing, and starts by itself', async () => {
    withPromotions([{ ...BLACK, startsAt: '2026-12-10T12:00:20Z', endsAt: '2026-12-20T00:00:00Z' }])
    const el = await mountReel()
    expect(cards(el)[0]!.querySelector('.sale')).toBeNull()
    await vi.advanceTimersByTimeAsync(21_000)
    await settle(el)
    expect(text(cards(el)[0]!.querySelector('.sale.promo'))).toBe('Kampanje Julesalg −25 %')
  })

  it('free shipping for the cart is no tag on a product', async () => {
    withPromotions([{ ...BLACK, kind: 'free_shipping', percentage: 0 }])
    const el = await mountReel()
    expect(root(el).querySelector('.sale')).toBeNull()
  })
})

describe('vio-reel — every tap is reported: which button, in which reel and video (Angelo, 2026-12-10)', () => {
  beforeEach(() => Vio.analytics.start({ host: 'replit' }))
  afterEach(() => Vio.analytics.stop())

  const taps = () => events.filter((e) => e.name === 'cta_click').map((e) => e.context as Record<string, unknown>)
  const ids = () => taps().map((c) => c.cta)
  const onScreen = async (el: HTMLElement) => {
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    return el
  }
  const press = async (el: HTMLElement, selector: string) => {
    ;(root(el).querySelector(selector) as HTMLElement).click()
    for (let i = 0; i < 2; i++) await settle(el)
  }

  it('each button of the reel says what it is, in which reel, revision and video, and who gets the credit', async () => {
    const el = await onScreen(await mountReel({ noAutoplay: true }))
    const hostEvents: Array<Record<string, unknown>> = []
    el.addEventListener('vio:cta-click', (e) => hostEvents.push((e as CustomEvent).detail))

    await press(el, '.tap')
    expect(taps()).toHaveLength(1)
    expect(taps()[0]).toMatchObject({
      cta: 'reel_play',
      cta_location: 'reel',
      cta_label: 'Spill av video',
      experience_id: 7,
      experience_revision: 3,
      video_id: 'influencer',
      video_index: 0,
      sponsor_id: 1338,
      campaign_id: 12,
      component_template_id: 'reel',
    })
    // The page hears it too, to mirror it to its own analytics.
    expect(hostEvents[0]).toMatchObject({ cta: 'reel_play', location: 'reel', experienceId: 7, videoId: 'influencer', videoIndex: 0 })

    // Playing: the same place on the video now pauses.
    const video = root(el).querySelector('video')!
    video.dispatchEvent(new Event('play'))
    video.dispatchEvent(new Event('playing'))
    await settle(el)
    await press(el, '.tap')
    await press(el, '.ctrl.sound')
    await press(el, '.ctrl.sound')
    expect(ids()).toEqual(['reel_play', 'reel_pause', 'reel_sound_on', 'reel_sound_off'])
    expect(taps()[2]!.cta_label).toBe('Slå på lyd')
  })

  it('a tap says the page it happened on, as the video events of the reel do (2026-12-13)', async () => {
    // A host that keeps only the events of its articles dropped every tap that came without the page.
    const page = { contentId: '/skjonnhet/desemberfavorittene', contentTitle: 'Desemberfavorittene' }
    const attribution = vi
      .spyOn(Vio, 'attribution')
      .mockImplementation((slot) => ({ ...(slot ? { slot: String(slot) } : {}), campaignId: 12, sponsorId: 1338, ...page }))
    try {
      const el = await onScreen(await mountReel({ noAutoplay: true }))
      await press(el, '.ctrl.next')
      await press(el, '.ctrl.sound')
      expect(taps().map((c) => [c.cta, c.content_id, c.content_title])).toEqual([
        ['reel_next', page.contentId, page.contentTitle],
        ['reel_sound_on', page.contentId, page.contentTitle],
      ])
      const video = events.find((e) => e.name === 'video_start' || e.name === 'component_impression')
      if (video) expect((video.context as Record<string, unknown>).content_id).toBe(page.contentId)
    } finally {
      attribution.mockRestore()
    }
  })

  it("the tag's own vio-content-id / vio-content-title still win over the page's", async () => {
    const attribution = vi
      .spyOn(Vio, 'attribution')
      .mockImplementation(() => ({ campaignId: 12, sponsorId: 1338, contentId: '/the-page', contentTitle: 'The page' }))
    try {
      const el = await onScreen(await mountReel({ noAutoplay: true, vioContentId: 'art-7', vioContentTitle: 'Artikkel sju' }))
      await press(el, '.ctrl.next')
      expect(taps()[0]).toMatchObject({ cta: 'reel_next', content_id: 'art-7', content_title: 'Artikkel sju' })
    } finally {
      attribution.mockRestore()
    }
  })

  it('the cart, the full screen button and the arrows between videos; after ↓ the taps are of the next video', async () => {
    const el = await onScreen(await mountReel({ noAutoplay: true }))
    await press(el, '.ctrl.cart')
    await press(el, '.ctrl.next')
    await press(el, '.ctrl.sound')
    await press(el, '.ctrl.prev')
    await press(el, '.ctrl.expand')
    await press(el, '.ctrl.expand')
    expect(taps().map((c) => [c.cta, c.video_id, c.video_index])).toEqual([
      ['reel_cart', 'influencer', 0],
      ['reel_next', 'influencer', 0],
      ['reel_sound_on', 'spray', 1],
      ['reel_prev', 'spray', 1],
      ['reel_expand', 'influencer', 0],
      ['reel_close', 'influencer', 0],
    ])
    // How many are in the cart is not part of the button's name.
    expect(taps()[0]!.cta_label).toBe('Åpne handlekurven')
  })

  it('a product card and the arrows of the row: the card says which product, and no name of it', async () => {
    const el = await onScreen(await mountReel({ noAutoplay: true }))
    Object.assign(root(el).querySelector('.rail') as HTMLElement, { scrollBy: vi.fn(), scrollTo: vi.fn() })
    const arrows = root(el).querySelectorAll<HTMLElement>('.arrow')
    arrows[1]!.click()
    arrows[0]!.click()
    cards(el)[1]!.click()
    for (let i = 0; i < 2; i++) await settle(el)
    expect(taps().map((c) => [c.cta, c.product_id ?? null])).toEqual([
      ['reel_products_next', null],
      ['reel_products_prev', null],
      ['reel_product', '416053'],
    ])
    expect(taps()[2]).not.toHaveProperty('cta_label')
    // The product page opening is still its own event.
    expect(events.filter((e) => e.name === 'select_item')).toHaveLength(1)
  })

  it('what is no click on a button is reported like one: a swipe, the keys, and the bar let go — once, with the second', async () => {
    const el = await onScreen(await mountReel({ noAutoplay: true, expanded: true }))
    for (let i = 0; i < 3; i++) await settle(el)
    const surface = root(el).querySelector('.surface') as HTMLElement
    surface.getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    const pointer = (type: string, y: number) => {
      const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: 100, clientY: y, button: 0 }) as MouseEvent & { pointerId: number; isPrimary: boolean }
      Object.defineProperty(ev, 'pointerId', { value: 1 })
      Object.defineProperty(ev, 'isPrimary', { value: true })
      surface.dispatchEvent(ev)
    }
    const atRest = async () => {
      await new Promise((r) => setTimeout(r, 400))
      for (let i = 0; i < 3; i++) await settle(el)
    }
    // A finger up the screen: the next video.
    pointer('pointerdown', 600)
    pointer('pointermove', 590)
    pointer('pointermove', 200)
    pointer('pointerup', 200)
    await atRest()
    // A short drag goes back: nothing happened, nothing is reported.
    pointer('pointerdown', 600)
    pointer('pointermove', 590)
    pointer('pointermove', 570)
    await new Promise((r) => setTimeout(r, 120))
    pointer('pointerup', 570)
    await atRest()
    expect(taps().map((c) => [c.cta, c.video_id])).toEqual([['reel_swipe_next', 'influencer']])

    const key = (name: string) => (root(el).querySelector('.surface') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true }))
    key('ArrowUp')
    await atRest()
    key('Escape')
    await atRest()
    expect(taps().slice(1).map((c) => [c.cta, c.cta_label, c.video_id])).toEqual([
      ['reel_prev', 'ArrowUp', 'spray'],
      ['reel_close', 'Escape', 'influencer'],
    ])

    // The bar: every step of the finger moves the video; letting go is one report.
    const video = root(el).querySelector('video')!
    Object.defineProperty(video, 'duration', { configurable: true, value: 12 })
    Object.defineProperty(video, 'currentTime', { configurable: true, writable: true, value: 0 })
    video.dispatchEvent(new Event('loadeddata'))
    await settle(el)
    const bar = root(el).querySelector('.seek input') as HTMLInputElement
    for (const value of ['3', '5.5', '7.4']) {
      bar.value = value
      bar.dispatchEvent(new Event('input', { bubbles: true }))
    }
    bar.dispatchEvent(new Event('change', { bubbles: true }))
    expect(taps().slice(3).map((c) => [c.cta, c.option_value])).toEqual([['reel_seek', '7']])
  })

  it('one below the other: a button says the video it belongs to, not the one playing', async () => {
    fetchMock.mockImplementation(answer(experience({ player: { fullscreen: false, opens: 'load' } })))
    const el = await onScreen(await mountReel({ noAutoplay: true }))
    const second = root(el).querySelectorAll('.surface')[1] as HTMLElement
    ;(second.querySelector('.card') as HTMLElement).click()
    await settle(el)
    expect(taps().map((c) => [c.cta, c.video_id, c.video_index, c.product_id])).toEqual([['reel_product', 'spray', 1, '416056']])
  })

  it('a preview reports nothing', async () => {
    const el = await onScreen(await mountReel({ experienceId: 0, experience: experience({ revision: null, preview: true }), preview: true, noAutoplay: true }))
    const heard = vi.fn()
    el.addEventListener('vio:cta-click', heard)
    await press(el, '.tap')
    await press(el, '.ctrl.sound')
    expect(taps()).toEqual([])
    expect(heard).not.toHaveBeenCalled()
  })
})

describe('vio-reel — the next video is ready before the reader gets to it (Angelo, 2026-12-10)', () => {
  const three = (over: Record<string, unknown> = {}, urls = ['https://v.test/a.mp4', 'https://v.test/b.mp4', 'https://v.test/c.mp4']) => {
    const doc = experience(over) as { videos: Array<Record<string, any>> }
    doc.videos.push({ ...doc.videos[1]!, id: 'third', title: 'Third' })
    doc.videos.forEach((v, i) => (v.media = { ...v.media, playbackUrl: urls[i] }))
    return doc
  }
  const video = (el: HTMLElement, index: number) => root(el).querySelector(`video[data-index="${index}"]`) as HTMLVideoElement
  const src = (el: HTMLElement, index: number) => video(el, index).getAttribute('src')
  /** The neighbours the reel started in silence, in order. */
  const readied = () => plays.filter((p) => !p.onScreen).map((p) => p.index)
  const pausesOf = (v: HTMLVideoElement) => (HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>).mock.contexts.filter((c) => c === v).length
  const starts = () => events.filter((e) => e.name === 'video_start')
  /** The second a video is at: jsdom's own clock does not move. */
  const clock = (v: HTMLVideoElement, at: number) => {
    let t = at
    Object.defineProperty(v, 'currentTime', { configurable: true, get: () => t, set: (x: number) => void (t = x) })
  }
  const feed = async (props: Record<string, unknown> = {}, doc: unknown = three()) => {
    fetchMock.mockImplementation(answer(doc))
    const el = await mountReel({ expanded: true, ...props })
    for (let i = 0; i < 3; i++) await settle(el)
    return el
  }
  /** The video on screen says it plays and shows frames, as a browser's would (jsdom's says nothing by itself). */
  const plays0 = async (el: HTMLElement) => {
    video(el, 0).dispatchEvent(new Event('play'))
    video(el, 0).dispatchEvent(new Event('playing'))
    for (let i = 0; i < 3; i++) await settle(el)
    return el
  }
  const next = async (el: HTMLElement) => {
    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
  }

  it('nothing of the next one is asked for until the video on screen has frames; then it gets its source and is started in silence', async () => {
    // The video on screen has not started yet: its play is still pending.
    play.mockReturnValue(new Promise(() => {}))
    const el = await feed()
    expect(plays).toEqual([{ index: '0', onScreen: true }])
    expect([src(el, 0), src(el, 1), src(el, 2)]).toEqual(['https://v.test/a.mp4', null, null])

    video(el, 0).dispatchEvent(new Event('loadeddata'))
    for (let i = 0; i < 3; i++) await settle(el)
    // The next of the ring — never the one before, nor a second time.
    expect([src(el, 0), src(el, 1), src(el, 2)]).toEqual(['https://v.test/a.mp4', 'https://v.test/b.mp4', null])
    expect(readied()).toEqual(['1'])
    expect(video(el, 1).muted).toBe(true)
    video(el, 0).dispatchEvent(new Event('canplay'))
    video(el, 0).dispatchEvent(new Event('playing'))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(readied()).toEqual(['1'])
  })

  it('it rests the moment it can play, back at its start — and nothing of it is heard, shown as playing or counted', async () => {
    const el = await plays0(await feed())
    expect(readied()).toEqual(['1'])
    const v = video(el, 1)
    const before = pausesOf(v)
    // Its own `play`: nobody's. It goes on in silence (any other play of a neighbour is stopped at once).
    v.dispatchEvent(new Event('play'))
    expect(pausesOf(v)).toBe(before)
    clock(v, 0.08)
    v.dispatchEvent(new Event('timeupdate'))
    expect(pausesOf(v)).toBe(before + 1)
    expect(v.currentTime).toBe(0)
    v.dispatchEvent(new Event('playing'))
    v.dispatchEvent(new Event('pause'))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(v.muted).toBe(true)
    expect(position(el)).toBe('1/3')
    expect(root(el).querySelector('.surface')!.getAttribute('data-playing')).toBe('true')
    expect(starts().map((e) => e.context.video_index)).toEqual([0])
    expect(events.filter((e) => /^video_/.test(e.name) && e.context.video_index === 1)).toEqual([])
    // From here on it is a neighbour like any other: it does not play.
    v.dispatchEvent(new Event('play'))
    expect(pausesOf(v)).toBe(before + 2)
  })

  it('a neighbour that can already play is left as it is', async () => {
    play.mockReturnValue(new Promise(() => {}))
    const el = await feed()
    // It was the video on screen a moment ago, or its player filled it by itself.
    const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState')!
    Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 })
    try {
      video(el, 0).dispatchEvent(new Event('loadeddata'))
      for (let i = 0; i < 3; i++) await settle(el)
      expect(src(el, 1)).toBe('https://v.test/b.mp4')
      expect(readied()).toEqual([])
    } finally {
      Object.defineProperty(HTMLMediaElement.prototype, 'readyState', own)
    }
  })

  it('when the reader gets to it, it starts as any video does: its start is counted then, with the wait the reader had', async () => {
    const el = await plays0(await feed())
    const v = video(el, 1)
    v.dispatchEvent(new Event('play'))
    v.dispatchEvent(new Event('playing'))
    expect(starts().map((e) => e.context.video_index)).toEqual([0])

    await next(el)
    expect(position(el)).toBe('2/3')
    expect(plays.filter((p) => p.onScreen).map((p) => p.index)).toEqual(['0', '1'])
    v.dispatchEvent(new Event('play'))
    v.dispatchEvent(new Event('playing'))
    const second = starts().find((e) => e.context.video_index === 1)!
    expect(second.props.autoplay).toBe(true)
    // A frame it showed to nobody while it was a neighbour is not the reader's first frame.
    expect(typeof second.props.startup_ms).toBe('number')
    // And the one after it is readied in turn.
    for (let i = 0; i < 3; i++) await settle(el)
    expect(readied()).toEqual(['1', '2'])
  })

  it('the reader gets there while it is still being readied: it rests first, at its start, and its late `play` is not the reader\'s', async () => {
    const el = await plays0(await feed())
    const v = video(el, 1)
    clock(v, 0.05)
    const before = pausesOf(v)
    // The moment it becomes the video on screen — before anything is drawn or asked.
    void (el as unknown as { activate(index: number): Promise<void> }).activate(1)
    expect(pausesOf(v)).toBe(before + 1)
    expect(v.currentTime).toBe(0)
    // The `play` the readying had fired arrives now: it says nothing of the reader's video.
    v.dispatchEvent(new Event('play'))
    for (let i = 0; i < 5; i++) await settle(el)
    // Then it is asked to play, for the reader — and the one after it is readied in turn.
    expect(plays.slice(-2)).toEqual([
      { index: '1', onScreen: true },
      { index: '2', onScreen: false },
    ])
    v.dispatchEvent(new Event('play'))
    v.dispatchEvent(new Event('playing'))
    const second = starts().find((e) => e.context.video_index === 1)!
    // The reel started it (the reader only arrived): had the late event counted, it would read as a tap.
    expect(second.props.autoplay).toBe(true)
  })

  it('a browser that will not start it is left alone — once — and what plays there later is counted', async () => {
    const refusal = Object.assign(new Error('not allowed'), { name: 'NotAllowedError' })
    play.mockImplementation(function (this: HTMLVideoElement) {
      return this.dataset.slot === 'active' ? Promise.resolve() : Promise.reject(refusal)
    })
    const el = await plays0(await feed())
    expect(readied()).toEqual(['1'])
    // Asked again and again for the same neighbour, the reel does not insist.
    video(el, 0).dispatchEvent(new Event('loadeddata'))
    video(el, 0).dispatchEvent(new Event('playing'))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(readied()).toEqual(['1'])
    expect(src(el, 1)).toBe('https://v.test/b.mp4')

    await next(el)
    const v = video(el, 1)
    v.dispatchEvent(new Event('play'))
    v.dispatchEvent(new Event('playing'))
    expect(starts().map((e) => e.context.video_index)).toEqual([0, 1])
  })

  it('a browser that stops the video on screen when a neighbour starts: the video goes on, and no other neighbour is started on this page', async () => {
    const el = await plays0(await feed())
    expect(readied()).toEqual(['1'])
    const v = video(el, 1)
    const before = pausesOf(v)
    const forReader = () => plays.filter((p) => p.onScreen).map((p) => p.index)
    expect(forReader()).toEqual(['0'])
    // Nobody paused it — not the reader, not the reel.
    video(el, 0).dispatchEvent(new Event('pause'))
    expect(pausesOf(v)).toBe(before + 1)
    await new Promise((r) => setTimeout(r, 10))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(forReader()).toEqual(['0', '0'])

    await plays0(el)
    await next(el)
    video(el, 1).dispatchEvent(new Event('play'))
    video(el, 1).dispatchEvent(new Event('playing'))
    for (let i = 0; i < 3; i++) await settle(el)
    // The next one still gets its source; it is not started.
    expect(src(el, 2)).toBe('https://v.test/c.mp4')
    expect(readied()).toEqual(['1'])
  })

  it('the reader arrives at one still being readied: the stop the reel gives it is not taken for the browser\'s, and the one after it is readied', async () => {
    const el = await plays0(await feed())
    const v = video(el, 1)
    // It already has a frame: the moment it is on screen, the one after it is started.
    Object.defineProperty(v, 'readyState', { configurable: true, get: () => 2 })
    // As in a browser, the `pause` of its rest comes before its play for the reader has begun.
    play.mockImplementation(function (this: HTMLVideoElement) {
      return this.dataset.index === '1' && this.dataset.slot === 'active' ? new Promise(() => {}) : Promise.resolve()
    })
    await next(el)
    expect(position(el)).toBe('2/3')
    expect(readied()).toEqual(['1', '2'])
    const after = video(el, 2)
    const before = pausesOf(after)
    // The `pause` of its own rest arrives with the next one on its way.
    v.dispatchEvent(new Event('pause'))
    await new Promise((r) => setTimeout(r, 10))
    for (let i = 0; i < 3; i++) await settle(el)
    expect((el as unknown as { primingStops: boolean }).primingStops).toBe(false)
    expect(pausesOf(after)).toBe(before)
  })

  it('the reader has the sound on: the next one is readied in silence all the same, a browser refusing that says nothing about the sound, and it takes over with the sound', async () => {
    const refusal = Object.assign(new Error('not allowed'), { name: 'NotAllowedError' })
    play.mockImplementation(function (this: HTMLVideoElement) {
      return this.dataset.slot === 'active' ? Promise.resolve() : Promise.reject(refusal)
    })
    const el = await plays0(await feed())
    const sound = () => !(el as unknown as { muted: boolean }).muted
    // Covering the screen and silent by itself, the sound is offered: the first tap is the answer.
    expect(root(el).querySelector('.unmute')).not.toBeNull()
    ;(root(el).querySelector('.tap') as HTMLButtonElement).click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(sound()).toBe(true)
    expect(video(el, 0).muted).toBe(false)
    expect(video(el, 1).muted).toBe(true)

    await next(el)
    // The one that was readied takes over with the reader's sound…
    expect(video(el, 1).muted).toBe(false)
    video(el, 1).dispatchEvent(new Event('play'))
    video(el, 1).dispatchEvent(new Event('playing'))
    for (let i = 0; i < 3; i++) await settle(el)
    // …and the one after it is started in silence, which this browser refuses.
    expect(readied()).toEqual(['1', '2'])
    expect(video(el, 2).muted).toBe(true)
    // That is not the browser taking the reader's sound away: it stays on, and nothing is offered again.
    expect(sound()).toBe(true)
    expect(video(el, 1).muted).toBe(false)
    expect(root(el).querySelector('.unmute')).toBeNull()
  })

  it('a pause the reader asked for while a neighbour is being readied is theirs: the video stays paused', async () => {
    const el = await plays0(await feed())
    expect(readied()).toEqual(['1'])
    const asked = plays.length
    Object.defineProperty(video(el, 0), 'paused', { configurable: true, get: () => false })
    // Covering the screen, silent by itself, the first tap answers the sound that is offered; the next one is the pause.
    ;(root(el).querySelector('.tap') as HTMLButtonElement).click()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(root(el).querySelector('.surface')!.getAttribute('data-playing')).toBe('true')
    ;(root(el).querySelector('.tap') as HTMLButtonElement).click()
    Object.defineProperty(video(el, 0), 'paused', { configurable: true, get: () => true })
    video(el, 0).dispatchEvent(new Event('pause'))
    await new Promise((r) => setTimeout(r, 10))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(plays).toHaveLength(asked)
    expect(root(el).querySelector('.surface')!.getAttribute('data-playing')).toBe('false')
    // And it says nothing about the browser: the next one is readied as before.
    expect((el as unknown as { primingStops: boolean }).primingStops).toBe(false)
    // The same if the video says it stopped before the reel has noted that it no longer plays.
    ;(el as unknown as { playing: boolean }).playing = true
    video(el, 0).dispatchEvent(new Event('pause'))
    await new Promise((r) => setTimeout(r, 10))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(plays).toHaveLength(asked)
    expect((el as unknown as { primingStops: boolean }).primingStops).toBe(false)
  })

  it('the one being readied goes on in silence when the reel looks at its videos again (the reel opens over the page, the page comes back)', async () => {
    const el = await plays0(await feed())
    const v = video(el, 1)
    Object.defineProperty(v, 'paused', { configurable: true, get: () => true })
    const before = pausesOf(v)
    // It is playing, muted, on its way to its first frame.
    Object.defineProperty(v, 'paused', { configurable: true, get: () => false })
    await (el as unknown as { activate(index: number): Promise<void> }).activate(0)
    expect(pausesOf(v)).toBe(before)
    expect(v.muted).toBe(true)
    // Once it has rested, it is a neighbour like any other: found playing, it is stopped.
    v.dispatchEvent(new Event('canplay'))
    expect(pausesOf(v)).toBe(before + 1)
    await (el as unknown as { activate(index: number): Promise<void> }).activate(0)
    expect(pausesOf(v)).toBe(before + 2)
  })

  it('a video that ends while its neighbour is being readied is not a browser stopping it: it is not started again, and the next is still readied', async () => {
    const el = await plays0(await feed())
    expect(readied()).toEqual(['1'])
    const asked = plays.length
    Object.defineProperty(video(el, 0), 'ended', { configurable: true, get: () => true })
    video(el, 0).dispatchEvent(new Event('pause'))
    await new Promise((r) => setTimeout(r, 10))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(plays).toHaveLength(asked)
    expect((el as unknown as { primingStops: boolean }).primingStops).toBe(false)
  })

  it('no download nobody asked for: no-autoplay, a preview, less motion or less data get the source and no more', async () => {
    const ready = async (el: HTMLElement) => {
      video(el, 0).dispatchEvent(new Event('loadeddata'))
      for (let i = 0; i < 3; i++) await settle(el)
      return el
    }
    // A reader with none of them: so that what follows says something.
    let el = await ready(await feed())
    expect(readied()).toEqual(['1'])
    unmountAll()

    const cases: Array<[string, () => Promise<HTMLElement>, () => void]> = [
      ['no-autoplay', () => feed({ noAutoplay: true }), () => {}],
      ['preview', () => feed({ experienceId: 0, experience: { ...three(), revision: null, preview: true }, preview: true }), () => {}],
      [
        'less motion',
        () => {
          vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduce/.test(q), addEventListener() {}, removeEventListener() {} }))
          return feed()
        },
        () => vi.stubGlobal('matchMedia', undefined),
      ],
      [
        'less data',
        () => {
          Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
          return feed()
        },
        () => delete (navigator as unknown as Record<string, unknown>).connection,
      ],
    ]
    for (const [name, mountIt, undo] of cases) {
      plays.length = 0
      try {
        el = await ready(await mountIt())
        expect(src(el, 1), name).toBe('https://v.test/b.mp4')
        expect(readied(), name).toEqual([])
      } finally {
        undo()
        unmountAll()
      }
    }
  })

  it('one below the other, the next block down is readied the same way, and nothing after it', async () => {
    fetchMock.mockImplementation(answer(three({ player: { fullscreen: false } })))
    const el = await mountReel()
    const all = Array.from(root(el).querySelectorAll('.surface')) as HTMLElement[]
    const observer = FakeIntersectionObserver.instances.filter((o) => !o.disconnected && o.observed.includes(all[1]!)).pop()!
    observer.cb([1, 0.1, 0].map((ratio, i) => ({ target: all[i]!, isIntersecting: ratio > 0, intersectionRatio: ratio })))
    for (let i = 0; i < 5; i++) await settle(el)
    expect([src(el, 0), src(el, 1), src(el, 2)]).toEqual(['https://v.test/a.mp4', 'https://v.test/b.mp4', null])
    expect(plays).toEqual([
      { index: '0', onScreen: true },
      { index: '1', onScreen: false },
    ])
    // The last one has none after it.
    all.forEach((b) => expect(b.dataset.index).toBeDefined())
  })

  describe('where the player is ours (hls.js)', () => {
    const HLS = ['https://v.test/a/manifest/video.m3u8', 'https://v.test/b/manifest/video.m3u8', 'https://v.test/c/manifest/video.m3u8']
    let made: Array<{
      config: Record<string, unknown>
      video: HTMLVideoElement | null
      url: string
      aheadAtLoad: unknown
      stopLoad: ReturnType<typeof vi.fn>
      startLoad: ReturnType<typeof vi.fn>
      destroy: ReturnType<typeof vi.fn>
    }>
    /** A video that has loaded something, as one that played has (here a video never loads by itself). */
    const loaded = (v: HTMLVideoElement, state = 4) => Object.defineProperty(v, 'readyState', { configurable: true, get: () => state })
    const aheadOf = (index: number) => made.find((h) => h.video?.dataset.index === String(index))?.config.maxBufferLength
    const asked = (url: string) => fetchMock.mock.calls.filter(([u]) => String(u) === url).length

    beforeEach(() => {
      made = []
      resetHlsPrefetch()
      vi.stubGlobal('MediaSource', class {})
      vi.stubGlobal(
        'Hls',
        class {
          static isSupported() {
            return true
          }
          video: HTMLVideoElement | null = null
          url = ''
          /** What it was told to keep ahead at the moment its stream was asked for. */
          aheadAtLoad: unknown
          constructor(readonly config: Record<string, unknown> = {}) {
            made.push(this)
          }
          loadSource(url: string) {
            this.url = url
            this.aheadAtLoad = this.config.maxBufferLength
          }
          attachMedia(v: HTMLVideoElement) {
            this.video = v
          }
          stopLoad = vi.fn()
          startLoad = vi.fn()
          destroy = vi.fn()
        },
      )
    })

    it('the next one downloads its first piece and no more, is not started, and the roles change with the reader', async () => {
      const el = await feed({}, three({}, HLS))
      expect(made.map((h) => [h.video?.dataset.index, h.url])).toEqual([
        ['0', HLS[0]],
        ['1', HLS[1]],
      ])
      // The video on screen: what the player wants. Its neighbour: under one piece, so exactly the first.
      expect(aheadOf(0)).toBe(12)
      expect(aheadOf(1)).toBe(2)
      // From before its stream was asked for: it never had the chance to download further.
      expect(made.map((h) => h.aheadAtLoad)).toEqual([12, 2])
      // Its own player fills it: the reel starts nothing.
      expect(readied()).toEqual([])

      loaded(video(el, 0))
      await next(el)
      expect(position(el)).toBe('2/3')
      await vi.waitFor(() => expect(aheadOf(1)).toBe(12))
      // The one the reader left keeps what it has and asks for no more: the connection is the next one's.
      await vi.waitFor(() => expect(made[0]!.stopLoad).toHaveBeenCalledTimes(1))
      expect(made[0]!.destroy).not.toHaveBeenCalled()
      expect(made[1]!.stopLoad).not.toHaveBeenCalled()
      // The one after the new one is readied in turn, to its start.
      await vi.waitFor(() => expect(made.map((h) => h.url)).toEqual(HLS))
      expect(aheadOf(2)).toBe(2)
      expect(made[2]!.stopLoad).not.toHaveBeenCalled()

      // On to the third: the first is the next one of the ring again, and goes on — to its start, no further.
      loaded(video(el, 1))
      await next(el)
      expect(position(el)).toBe('3/3')
      await vi.waitFor(() => expect(made[1]!.stopLoad).toHaveBeenCalledTimes(1))
      await vi.waitFor(() => expect(made[0]!.startLoad.mock.calls).toEqual([[-1]]))
      expect(made[0]!.config.maxBufferLength).toBe(2)
      expect(made[0]!.stopLoad).toHaveBeenCalledTimes(1)
      expect(made).toHaveLength(3)
    })

    it('after a step back the one before is the one held to its first piece; the one the reader came from keeps what it has and asks for no more', async () => {
      const el = await feed({}, three({}, HLS))
      loaded(video(el, 0))
      loaded(video(el, 1), 1)
      ;(root(el).querySelector('.ctrl.prev') as HTMLButtonElement).click()
      await new Promise((r) => setTimeout(r, 400))
      for (let i = 0; i < 3; i++) await settle(el)
      expect(position(el)).toBe('3/3')
      await vi.waitFor(() => expect(made.map((h) => h.url)).toEqual(HLS))
      // The first video is the one the reader came from: it stops there, and is not asked on.
      await vi.waitFor(() => expect(made[0]!.stopLoad).toHaveBeenCalledTimes(1))
      // The second is the one before the third: once the third shows frames it goes on — to its first piece, no further.
      await vi.waitFor(() => expect(made[1]!.startLoad.mock.calls).toEqual([[-1]]))
      expect(made[1]!.config.maxBufferLength).toBe(2)
      expect(made[1]!.destroy).not.toHaveBeenCalled()
      expect(made[0]!.startLoad).not.toHaveBeenCalled()
      expect(made).toHaveLength(3)
      // Its own player fills it: the reel starts nothing.
      expect(readied()).toEqual([])
    })

    it('the video the reader leaves stops downloading as they arrive at the next — not when the next has frames', async () => {
      // The next one never gets to play here: nothing but the reader's move tells the first to stop.
      play.mockImplementation(function (this: HTMLVideoElement) {
        return this.dataset.index === '1' ? new Promise(() => {}) : Promise.resolve()
      })
      const el = await feed({}, three({}, HLS))
      loaded(video(el, 0))
      await next(el)
      expect(position(el)).toBe('2/3')
      await vi.waitFor(() => expect(made[0]!.stopLoad).toHaveBeenCalledTimes(1))
      // And nothing is asked for the one after it yet.
      expect(made).toHaveLength(2)
    })

    it('a video the reader left before it had anything is let go altogether, and asked for anew if they come back', async () => {
      const el = await feed({}, three({}, HLS))
      // Past the second one before it loaded anything.
      await next(el)
      await next(el)
      expect(position(el)).toBe('3/3')
      expect(made[1]!.url).toBe(HLS[1])
      await vi.waitFor(() => expect(made[1]!.destroy).toHaveBeenCalledTimes(1))
      expect(made[1]!.stopLoad).not.toHaveBeenCalled()
      ;(root(el).querySelector('.ctrl.prev') as HTMLButtonElement).click()
      await vi.waitFor(() => expect(position(el)).toBe('2/3'))
      await vi.waitFor(() => expect(made.filter((h) => h.url === HLS[1])).toHaveLength(2))
    })

    it('heading back, the head start is for the one two steps back — never for one the reader is moving away from', async () => {
      const five = three({}, HLS)
      const more = ['https://v.test/d/manifest/video.m3u8', 'https://v.test/e/manifest/video.m3u8']
      for (const [n, url] of more.entries()) five.videos.push({ ...five.videos[2]!, id: `more-${n}`, media: { ...five.videos[2]!.media, playbackUrl: url } })
      const el = await feed({}, five)
      loaded(video(el, 0))
      ;(root(el).querySelector('.ctrl.prev') as HTMLButtonElement).click()
      await new Promise((r) => setTimeout(r, 400))
      for (let i = 0; i < 3; i++) await settle(el)
      expect(position(el)).toBe('5/5')
      // The fourth is the one before: once it can play, the third gets its first pieces into the browser's cache.
      await vi.waitFor(() => expect(made.map((h) => h.url)).toContain(more[0]))
      expect(asked(HLS[2]!)).toBe(0)
      video(el, 3).dispatchEvent(new Event('canplay'))
      for (let i = 0; i < 3; i++) await settle(el)
      expect(asked(HLS[2]!)).toBe(1)
      // The second — two steps on — gets nothing: the reader is not going there.
      expect(asked(HLS[1]!)).toBe(0)
    })

    it('the one after the next gets a head start once the next can play — not before, and not for a reader saving data', async () => {
      let el = await feed({}, three({}, HLS))
      expect(asked(HLS[2]!)).toBe(0)
      video(el, 1).dispatchEvent(new Event('canplay'))
      for (let i = 0; i < 3; i++) await settle(el)
      expect(asked(HLS[2]!)).toBe(1)
      // Once: the browser's cache has it.
      video(el, 1).dispatchEvent(new Event('canplay'))
      for (let i = 0; i < 3; i++) await settle(el)
      expect(asked(HLS[2]!)).toBe(1)
      unmountAll()

      resetHlsPrefetch()
      fetchMock.mockClear()
      Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
      try {
        el = await feed({}, three({}, HLS))
        video(el, 0).dispatchEvent(new Event('loadeddata'))
        for (let i = 0; i < 3; i++) await settle(el)
        video(el, 1).dispatchEvent(new Event('canplay'))
        for (let i = 0; i < 3; i++) await settle(el)
        expect(made.at(-1)!.url).toBe(HLS[1])
        expect(asked(HLS[2]!)).toBe(0)
      } finally {
        delete (navigator as unknown as Record<string, unknown>).connection
      }
    })
  })
})

describe('vio-reel — the sound is offered in the middle when the reel covers the screen (Angelo, 2026-12-10)', () => {
  beforeEach(() => Vio.analytics.start({ host: 'replit' }))
  afterEach(() => Vio.analytics.stop())

  const taps = () => events.filter((e) => e.name === 'cta_click').map((e) => e.context as Record<string, unknown>)
  const onScreen = async (el: HTMLElement) => {
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    return el
  }
  const rest = async (el: HTMLElement, ms = 0) => {
    if (ms) await new Promise((r) => setTimeout(r, ms))
    for (let i = 0; i < 3; i++) await settle(el)
  }
  /** The mark in the middle. */
  const offer = (el: HTMLElement) => root(el).querySelector('.unmute') as HTMLElement | null
  /** The video under it: the button. */
  const tap = (el: HTMLElement) => root(el).querySelector('.tap') as HTMLButtonElement
  const corner = (el: HTMLElement) => root(el).querySelector('.ctrl.sound') as HTMLButtonElement
  const active = (el: HTMLElement) => (root(el).querySelector('video[data-slot="active"]') ?? root(el).querySelector('video')) as HTMLVideoElement
  const setExpanded = async (el: HTMLElement, on: boolean) => {
    ;(el as any).expanded = on
    await rest(el)
  }
  /** On screen, playing by itself, silent as a browser starts it — and covering the screen. */
  const covering = async (props: Record<string, unknown> = {}) => {
    const el = await onScreen(await mountReel(props))
    await setExpanded(el, true)
    return el
  }
  const refusal = () => Promise.reject(Object.assign(new Error('The request is not allowed by the user agent.'), { name: 'NotAllowedError' }))

  it('covering the screen, playing by itself and silent: a mark in the middle says so, and the video under it is the button — never in the article', async () => {
    const el = await onScreen(await mountReel())
    expect((el as any).playing).toBe(true)
    expect(active(el).muted).toBe(true)
    // In the article the corner button is the way, as always.
    expect(offer(el)).toBeNull()
    expect(tap(el).getAttribute('aria-label')).toBe('Pause video')

    await setExpanded(el, true)
    expect(offer(el)).not.toBeNull()
    expect(offer(el)!.textContent!.trim()).toBe('Trykk for lyd')
    // The mark is a drawing; what a keyboard or a screen reader gets is one real button with its name.
    expect(offer(el)!.getAttribute('aria-hidden')).toBe('true')
    expect(tap(el).tagName).toBe('BUTTON')
    expect(tap(el).getAttribute('aria-label')).toBe('Slå på lyd')
    expect(tap(el).tabIndex).toBe(0)
    // Not over the play mark, nor the wait.
    expect(root(el).querySelector('.play-hint')).toBeNull()
    expect(root(el).querySelector('.wait')).toBeNull()

    // Back in the article it is gone.
    await setExpanded(el, false)
    expect(offer(el)).toBeNull()
  })

  it('`unmute-label` says the text under the mark; empty, the mark stands alone', async () => {
    const el = await covering({ unmuteLabel: 'Skru på lyden' })
    expect(offer(el)!.textContent!.trim()).toBe('Skru på lyden')
    ;(el as any).unmuteLabel = ''
    await rest(el)
    expect(offer(el)).not.toBeNull()
    expect(offer(el)!.querySelector('b')).toBeNull()
    expect(offer(el)!.querySelector('svg')).not.toBeNull()
    expect(tap(el).getAttribute('aria-label')).toBe('Slå på lyd')
  })

  it('one tap gives the sound inside the tap itself — the video is not paused — and the next video has it too', async () => {
    const el = await covering()
    const pause = HTMLMediaElement.prototype.pause as unknown as ReturnType<typeof vi.fn>
    pause.mockClear()
    const first = active(el)
    tap(el).click()
    // Before anything else runs: a phone only lets the tap itself do it.
    expect(first.muted).toBe(false)
    expect(pause).not.toHaveBeenCalled()
    await rest(el)
    expect((el as any).playing).toBe(true)
    expect(offer(el)).toBeNull()
    // The same place on the video is the pause again, and the corner button says the sound is on.
    expect(tap(el).getAttribute('aria-label')).toBe('Pause video')
    expect(corner(el).getAttribute('aria-label')).toBe('Slå av lyd')

    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    await rest(el, 450)
    expect(position(el)).toBe('2/2')
    expect(active(el)).not.toBe(first)
    expect(active(el).muted).toBe(false)
    expect(offer(el)).toBeNull()
  })

  it('the tap is reported as its own button, with the reel and the video; the corner button keeps its own names', async () => {
    const el = await covering()
    const heard: Array<Record<string, unknown>> = []
    el.addEventListener('vio:cta-click', (e) => heard.push((e as CustomEvent).detail))
    tap(el).click()
    await rest(el)
    expect(taps()).toHaveLength(1)
    expect(taps()[0]).toMatchObject({
      cta: 'reel_unmute',
      cta_location: 'reel',
      cta_label: 'Slå på lyd',
      experience_id: 7,
      experience_revision: 3,
      video_id: 'influencer',
      video_index: 0,
      sponsor_id: 1338,
      campaign_id: 12,
    })
    expect(heard[0]).toMatchObject({ cta: 'reel_unmute', location: 'reel', experienceId: 7, videoId: 'influencer' })
    // Sound on counts once for the video, as from the corner button.
    expect(events.filter((e) => e.name === 'video_unmute')).toHaveLength(1)
    corner(el).click()
    await rest(el)
    expect(taps().map((c) => c.cta)).toEqual(['reel_unmute', 'reel_sound_off'])
  })

  it('the corner button is the reader\'s answer too: the offer ends, and a sound they turned off is never offered again', async () => {
    const el = await covering()
    corner(el).click()
    await rest(el)
    expect(active(el).muted).toBe(false)
    expect(offer(el)).toBeNull()
    corner(el).click()
    await rest(el)
    expect(active(el).muted).toBe(true)
    expect(offer(el)).toBeNull()
    // Not on the next video, not the next time the reel takes the screen.
    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    await rest(el, 450)
    expect(offer(el)).toBeNull()
    await setExpanded(el, false)
    await setExpanded(el, true)
    expect((el as any).playing).toBe(true)
    expect(offer(el)).toBeNull()
    expect(tap(el).getAttribute('aria-label')).toBe('Pause video')
    expect(taps().map((c) => c.cta)).not.toContain('reel_unmute')
  })

  it('it steps aside after its seconds: the tap is the pause again and the corner button stays — and it is offered anew the next time the reel takes the screen', async () => {
    const el = await onScreen(await mountReel())
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    ;(el as any).expanded = true
    for (let i = 0; i < 3; i++) await (el as any).updateComplete
    expect(offer(el)).not.toBeNull()
    vi.advanceTimersByTime(REEL_SOUND_OFFER_MS - 1)
    await (el as any).updateComplete
    expect(offer(el)).not.toBeNull()
    vi.advanceTimersByTime(1)
    await (el as any).updateComplete
    vi.useRealTimers()
    await rest(el)
    expect(offer(el)).toBeNull()
    expect(active(el).muted).toBe(true)
    expect(tap(el).getAttribute('aria-label')).toBe('Pause video')
    expect(tap(el).getAttribute('data-vio-cta')).toBe('reel_pause')
    expect(corner(el).getAttribute('aria-label')).toBe('Slå på lyd')

    // The reader never said anything about the sound: opened again, it is offered again.
    await setExpanded(el, false)
    await setExpanded(el, true)
    expect(offer(el)).not.toBeNull()
  })

  it('a browser that takes back the sound the reader had (the next video, started by the reel): silent again, and one tap brings it back', async () => {
    const el = await covering()
    tap(el).click()
    await rest(el)
    expect(offer(el)).toBeNull()
    // The next video is refused with sound and starts without it.
    play.mockImplementationOnce(refusal)
    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    await rest(el, 450)
    expect(position(el)).toBe('2/2')
    expect((el as any).playing).toBe(true)
    expect(active(el).muted).toBe(true)
    expect(offer(el)).not.toBeNull()
    tap(el).click()
    expect(active(el).muted).toBe(false)
    await rest(el)
    expect(taps().map((c) => [c.cta, c.video_id])).toEqual([
      ['reel_unmute', 'influencer'],
      ['reel_next', 'influencer'],
      ['reel_unmute', 'spray'],
    ])
  })

  it('never in an editor\'s preview: the tap pauses as always and nothing is reported', async () => {
    for (const props of [{ preview: true }, { experienceId: 0, experience: experience({ revision: null, preview: true }) }]) {
      const el = await covering(props)
      expect((el as any).expanded).toBe(true)
      expect((el as any).playing).toBe(true)
      expect(offer(el)).toBeNull()
      expect(tap(el).getAttribute('aria-label')).toBe('Pause video')
      tap(el).click()
      await rest(el)
      expect(active(el).muted).toBe(true)
      expect(taps()).toEqual([])
    }
  })

  it('never where the reel does not start by itself — `no-autoplay`, less motion, a browser that refuses: the play mark is what stands in the middle, also once the reader pressed it', async () => {
    const started = async (el: HTMLElement) => {
      expect(offer(el)).toBeNull()
      expect(root(el).querySelector('.play-hint')).not.toBeNull()
      expect(tap(el).getAttribute('aria-label')).toBe('Spill av video')
      tap(el).click()
      await rest(el, 30)
      expect((el as any).playing).toBe(true)
      expect(offer(el)).toBeNull()
      expect(tap(el).getAttribute('aria-label')).toBe('Pause video')
    }
    // Three readers, each on their own page (the reels of one page are one player: ./vio-reel.page.dom.test.ts).
    const silent = await covering({ noAutoplay: true })
    await started(silent)
    silent.remove()

    play.mockImplementationOnce(refusal)
    const refused = await onScreen(await mountReel())
    await rest(refused, 30)
    expect((refused as any).autoplayBlocked).toBe(true)
    await setExpanded(refused, true)
    await started(refused)
    refused.remove()

    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduced-motion/.test(q), addEventListener() {}, removeEventListener() {} }))
    await started(await covering())
  })

  it('never under a product, the cart or the checkout; and opening one from the reel ends the offer', async () => {
    const sheet = document.createElement('div')
    // What the reel asks the page: an open product page, cart or checkout.
    const query = vi.spyOn(document, 'querySelector')
    query.mockImplementation(((selector: string) =>
      /vio-product-detail\[open\]/.test(selector) ? sheet : Document.prototype.querySelector.call(document, selector)) as typeof document.querySelector)
    const under = await covering()
    expect((under as any).playing).toBe(true)
    expect(offer(under)).toBeNull()
    expect(tap(under).getAttribute('aria-label')).toBe('Pause video')
    query.mockRestore()

    const el = await covering()
    expect(offer(el)).not.toBeNull()
    cards(el)[0]!.click()
    await rest(el)
    expect(offer(el)).toBeNull()
    // The reader went to a product; their sound is as it was, and the corner button is the way.
    expect(active(el).muted).toBe(true)
    expect(corner(el).getAttribute('aria-label')).toBe('Slå på lyd')
    expect(taps().map((c) => c.cta)).toEqual(['reel_product'])
  })

  it('the cart button ends it as well', async () => {
    const el = await covering()
    expect(offer(el)).not.toBeNull()
    ;(root(el).querySelector('.ctrl.cart') as HTMLButtonElement).click()
    await rest(el)
    expect(offer(el)).toBeNull()
    expect(active(el).muted).toBe(true)
  })

  it('the tap that ends a swipe is not an answer: the sound stays off and the offer stays', async () => {
    const el = await covering()
    ;(el as any).suppressClick = true
    tap(el).click()
    await rest(el)
    expect(active(el).muted).toBe(true)
    expect((el as any).playing).toBe(true)
    expect(offer(el)).not.toBeNull()
    // The next one is a tap.
    tap(el).click()
    expect(active(el).muted).toBe(false)
  })

  it('not before the video plays: a start the browser keeps cutting short leaves the play mark alone in the middle', async () => {
    play.mockImplementation(() => Promise.reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })))
    const el = await onScreen(await mountReel())
    await rest(el, 60)
    await setExpanded(el, true)
    await rest(el, 60)
    expect((el as any).playing).toBe(false)
    expect((el as any).autoplayBlocked).toBe(false)
    expect(root(el).querySelector('.play-hint')).not.toBeNull()
    expect(offer(el)).toBeNull()
    expect(tap(el).getAttribute('aria-label')).toBe('Spill av video')
  })

  it('not over the wait: a video asked to play that has no frame yet shows the wait alone, and the offer comes with the frame', async () => {
    // As on a slow connection: the request is still waiting.
    play.mockImplementation(() => new Promise(() => {}))
    const el = await onScreen(await mountReel())
    await setExpanded(el, true)
    active(el).dispatchEvent(new Event('play'))
    await rest(el)
    expect((el as any).playing).toBe(true)
    expect(root(el).querySelector('.wait')).not.toBeNull()
    expect(offer(el)).toBeNull()
    active(el).dispatchEvent(new Event('playing'))
    await rest(el)
    expect(root(el).querySelector('.wait')).toBeNull()
    expect(offer(el)).not.toBeNull()
  })

  it('a pause takes its place: over a video the reader stopped, the play mark stands alone', async () => {
    const el = await covering()
    // The offer had its seconds; the reader pauses.
    ;(el as any).endSoundOffer()
    await rest(el)
    Object.defineProperty(active(el), 'paused', { configurable: true, get: () => false })
    tap(el).click()
    Object.defineProperty(active(el), 'paused', { configurable: true, get: () => true })
    await rest(el)
    expect((el as any).playing).toBe(false)
    expect(root(el).querySelector('.play-hint')).not.toBeNull()
    // Offered anew meanwhile (the reel took the screen again): still not over a pause.
    ;(el as any).renewSoundOffer()
    await rest(el)
    expect(offer(el)).toBeNull()
    expect(tap(el).getAttribute('aria-label')).toBe('Spill av video')
  })
})

describe('vio-reel — a first-time reader on a phone is shown, once, that a finger moves the reel and that a card opens its product (Angelo, 2026-12-10; every reader, whatever they did first: 2026-12-11)', () => {
  beforeEach(() => {
    resetReelHints()
    Vio.analytics.start({ host: 'replit' })
  })
  afterEach(() => Vio.analytics.stop())

  const taps = () => events.filter((e) => e.name === 'cta_click').map((e) => e.context as Record<string, unknown>)
  /** A finger is what points here (and, for some readers, less motion is asked). */
  const phone = (reduced = false) =>
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /pointer: coarse/.test(q) || (reduced && /reduced-motion/.test(q)), addEventListener() {}, removeEventListener() {} }))
  const onScreen = async (el: HTMLElement) => {
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    for (let i = 0; i < 3; i++) await settle(el)
    return el
  }
  /** Time passes — the reel's own timers — and what it changed is drawn; in steps, so what a drawing arms has its time too. */
  const pass = async (el: HTMLElement, ms: number) => {
    let left = ms
    do {
      const step = Math.min(left, 400)
      left -= step
      vi.advanceTimersByTime(step)
      for (let i = 0; i < 4; i++) {
        await (el as any).updateComplete
        await Promise.resolve()
      }
    } while (left > 0)
  }
  /** On screen and playing, then covering the screen; the clock is the test's from there. */
  const covering = async (props: Record<string, unknown> = {}) => {
    vi.useRealTimers()
    const el = await onScreen(await mountReel(props))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    ;(el as any).expanded = true
    await pass(el, 0)
    return el
  }
  const offer = (el: HTMLElement) => root(el).querySelector('.unmute') as HTMLElement | null
  const hint = (el: HTMLElement) => root(el).querySelector('.hint') as HTMLElement | null
  const kind = (el: HTMLElement) => (['swipe', 'row', 'product'] as const).find((k) => hint(el)?.classList.contains(k)) ?? null
  /** Everything that stands over the video for a while: never two at once. */
  const marks = (el: HTMLElement) => root(el).querySelectorAll('.unmute, .hint').length
  const tap = (el: HTMLElement) => root(el).querySelector('.tap') as HTMLButtonElement
  const active = (el: HTMLElement) => (root(el).querySelector('video[data-slot="active"]') ?? root(el).querySelector('video')) as HTMLVideoElement
  const seen = (which: 'swipe' | 'row' | 'product' | 'cart') => localStorage.getItem(reelHintKey(which))
  /** The reader answered the sound: the hints do not wait for its seconds. */
  const afterTheSound = async (el: HTMLElement) => {
    tap(el).click()
    await pass(el, 0)
    expect(offer(el)).toBeNull()
  }
  const touch = (el: HTMLElement, target: Element, type = 'pointerdown', y = 400, x = 100) => {
    const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: x, clientY: y, button: 0 }) as MouseEvent & { pointerId: number; isPrimary: boolean }
    Object.defineProperty(ev, 'pointerId', { value: 1 })
    Object.defineProperty(ev, 'isPrimary', { value: true })
    target.dispatchEvent(ev)
  }
  const one = () => experience({ videos: [experience().videos[0]] })
  const bare = () => experience({ videos: experience().videos.map((v) => ({ ...v, products: [], cues: [] })) })
  /**
   * jsdom lays nothing out: every row of cards gets the measures of a phone —
   * 390 wide — with `room` more than it shows (two cards of 345, 9 apart and
   * 14 in from each end, leave 337 out of sight). Without it a row here shows
   * all it has, and no finger slides along it.
   */
  const phoneRow = (room = 337) => {
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return this.classList.contains('rail') ? 390 : 0
    })
    vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
      return this.classList.contains('rail') ? 390 + room : 0
    })
  }
  /** The row of the video on screen, its cards where a phone has them, and what a browser does when the reel or the arrows move it: it gets there, and says it scrolled. */
  const rowOf = (el: HTMLElement) => {
    const rail = root(el).querySelector('.rail') as HTMLElement
    cards(el).forEach((card, i) => Object.defineProperty(card, 'offsetLeft', { configurable: true, value: 14 + i * 354 }))
    let left = 0
    Object.defineProperty(rail, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => (left = v) })
    const scrollTo = vi.fn((to: { left: number }) => {
      left = to.left
      rail.dispatchEvent(new Event('scroll'))
    })
    const scrollBy = vi.fn((by: { left: number }) => {
      left += by.left
      rail.dispatchEvent(new Event('scroll'))
    })
    Object.assign(rail, { scrollTo, scrollBy })
    return { rail, scrollTo, scrollBy }
  }
  /** A finger on the row, the row moving under it, the finger off. */
  const slides = (rail: HTMLElement) => ['touchstart', 'scroll', 'touchend'].forEach((type) => rail.dispatchEvent(new Event(type)))
  /**
   * Vio's switch, as the reel's document carries it. Set on the document the
   * reel has: reading it from what the API sends is `core/experience.ts`'s
   * (`readPlayer`), which has its own tests.
   */
  const vioSays = async (el: HTMLElement, hints: boolean) => {
    ;(el as any).doc.player.hints = hints
    ;(el as any).requestUpdate()
    await pass(el, 0)
  }

  it('the sound first; when its mark is gone, a finger that slides up with its text, then one on the first product card — each for its seconds, one at a time, and none is a tap', async () => {
    phone()
    const el = await covering()
    expect(offer(el)).not.toBeNull()
    expect(hint(el)).toBeNull()
    await pass(el, REEL_SOUND_OFFER_MS - 1)
    expect(offer(el)).not.toBeNull()
    expect(hint(el)).toBeNull()
    await pass(el, 1)
    expect(marks(el)).toBe(0)
    expect(seen('swipe')).toBeNull()

    // A pause, then the finger between videos, over the video.
    await pass(el, REEL_HINT_REST_MS - 1)
    expect(hint(el)).toBeNull()
    await pass(el, 1)
    expect(kind(el)).toBe('swipe')
    expect(marks(el)).toBe(1)
    expect(hint(el)!.textContent!.trim()).toBe('Sveip opp for neste video')
    expect(hint(el)!.querySelector('svg')).not.toBeNull()
    expect(hint(el)!.closest('.carousel')).toBeNull()
    // A drawing: no button, no name for the analytics, nothing a screen reader is told.
    expect(hint(el)!.getAttribute('aria-hidden')).toBe('true')
    expect(hint(el)!.closest('[data-vio-cta]')).toBeNull()
    expect(hint(el)!.querySelector('button,[data-vio-cta],[tabindex]')).toBeNull()
    expect(hint(el)!.hasAttribute('data-no-swipe')).toBe(false)
    expect(hint(el)!.closest('[data-no-swipe]')).toBeNull()
    // Not remembered the moment it shows: once it has been there long enough to be read. The other one not yet.
    expect(seen('swipe')).toBeNull()
    await pass(el, REEL_HINT_SEEN_MS - 1)
    expect(seen('swipe')).toBeNull()
    await pass(el, 1)
    expect(seen('swipe')).toBe('1')
    expect(seen('product')).toBeNull()
    await pass(el, REEL_HINT_MS - REEL_HINT_SEEN_MS - 1)
    expect(kind(el)).toBe('swipe')
    await pass(el, 1)
    expect(marks(el)).toBe(0)

    // The next one: on the row of cards.
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    expect(marks(el)).toBe(1)
    expect(hint(el)!.textContent!.trim()).toBe('Trykk for å se produktet')
    // In the first card, the one the row is at: it moves with it, and the card keeps its own name.
    expect(hint(el)!.parentElement).toBe(cards(el)[0])
    expect(root(el).querySelectorAll('.hint').length).toBe(1)
    expect(cards(el)[0]!.getAttribute('aria-label')).toBe('Faves Dr. Michael Zangani Skin Restore')
    expect(hint(el)!.getAttribute('aria-hidden')).toBe('true')
    expect(hint(el)!.querySelector('button,[data-vio-cta],[tabindex]')).toBeNull()
    expect(seen('product')).toBeNull()
    await pass(el, REEL_HINT_MS)
    expect(seen('product')).toBe('1')
    expect(marks(el)).toBe(0)

    // That was all, and nothing of it counted as a tap.
    await pass(el, 20_000)
    expect(marks(el)).toBe(0)
    expect(taps()).toEqual([])
    expect((el as any).playing).toBe(true)
  })

  describe('something of the page stands over the reel — the site\'s cookie dialog (Angelo, 2026-12-12: «nunca me salió»)', () => {
    /** What the browser says is in front, down the middle of the screen: the page's dialog, or the reel's own view. */
    let dialog: HTMLElement | null = null
    let asked = 0
    const had = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
    const front = (el: HTMLElement) => {
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: () => {
          asked++
          return dialog ?? ((el as any).stage as HTMLElement)
        },
      })
    }
    beforeEach(() => {
      asked = 0
      dialog = document.createElement('div')
      document.body.appendChild(dialog)
    })
    afterEach(() => {
      dialog?.remove()
      dialog = null
      if (had) Object.defineProperty(document, 'elementFromPoint', had)
      else delete (document as any).elementFromPoint
    })

    it('no hint comes up under it and none is remembered as seen, however long it stays; once it is gone the hints start, after their pause', async () => {
      phone()
      const el = await covering()
      front(el)
      await pass(el, REEL_SOUND_OFFER_MS)
      // Long enough for both hints to have come and gone, had nothing been in front.
      await pass(el, 2 * (REEL_HINT_REST_MS + REEL_HINT_MS) + 5000)
      expect(marks(el)).toBe(0)
      expect(seen('swipe')).toBeNull()
      expect(seen('product')).toBeNull()

      // The reader answers the dialog: it goes. Nothing tells the reel — it looks again by itself.
      dialog!.remove()
      dialog = null
      await pass(el, REEL_COVER_WATCH_MS)
      expect(hint(el)).toBeNull()
      await pass(el, REEL_HINT_REST_MS)
      expect(kind(el)).toBe('swipe')
      await pass(el, REEL_HINT_MS)
      expect(seen('swipe')).toBe('1')
      await pass(el, REEL_HINT_REST_MS)
      expect(kind(el)).toBe('product')
      await pass(el, REEL_HINT_MS)
      expect(seen('product')).toBe('1')
    })

    it('a dialog that comes during the pause before a hint: the hint waits for it too', async () => {
      phone()
      const el = await covering()
      dialog!.remove()
      const late = dialog!
      dialog = null
      front(el)
      await pass(el, REEL_SOUND_OFFER_MS)
      await pass(el, REEL_HINT_REST_MS - 1)
      document.body.appendChild(late)
      dialog = late
      await pass(el, 1 + REEL_HINT_MS)
      expect(marks(el)).toBe(0)
      expect(seen('swipe')).toBeNull()
      late.remove()
      dialog = null
      await pass(el, REEL_COVER_WATCH_MS + REEL_HINT_REST_MS)
      expect(kind(el)).toBe('swipe')
    })

    it('a reader who has seen every hint: the reel does not look at what is in front at all', async () => {
      phone()
      for (const which of ['swipe', 'row', 'product'] as const) localStorage.setItem(reelHintKey(which), '1')
      const el = await covering()
      front(el)
      await pass(el, REEL_SOUND_OFFER_MS + 20_000)
      expect(marks(el)).toBe(0)
      expect(asked).toBe(0)
    })
  })

  it('a reader who answers the sound does not wait for its seconds; the texts are the page\'s (`swipe-hint-label`, `product-hint-label`), and an empty one leaves the finger alone', async () => {
    phone()
    const el = await covering({ swipeHintLabel: 'Dra opp', productHintLabel: '' })
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    expect(hint(el)!.textContent!.trim()).toBe('Dra opp')
    await pass(el, REEL_HINT_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    expect(hint(el)!.querySelector('b')).toBeNull()
    expect(hint(el)!.querySelector('svg')).not.toBeNull()
  })

  it('once per browser: a reader who has seen them sees none again, on this reel or another', async () => {
    phone()
    const first = await covering()
    await afterTheSound(first)
    await pass(first, REEL_HINT_REST_MS)
    await pass(first, REEL_HINT_MS)
    await pass(first, REEL_HINT_REST_MS)
    expect(kind(first)).toBe('product')
    await pass(first, REEL_HINT_MS)
    // Closed and opened again.
    ;(first as any).expanded = false
    await pass(first, 500)
    ;(first as any).expanded = true
    await pass(first, 20_000)
    expect(marks(first)).toBe(0)

    // Another page view of the same browser.
    resetReelHints()
    const again = await covering({ experienceId: 0, experience: experience({ id: 8 }) })
    await afterTheSound(again)
    await pass(again, 20_000)
    expect(hint(again)).toBeNull()
  })

  it('a browser that keeps nothing (private mode, storage blocked): once per page view', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => {},
    })
    phone()
    const first = await covering({ experienceId: 0, experience: experience() })
    await afterTheSound(first)
    await pass(first, REEL_HINT_REST_MS)
    expect(kind(first)).toBe('swipe')
    await pass(first, REEL_HINT_MS)
    await pass(first, REEL_HINT_REST_MS)
    expect(kind(first)).toBe('product')
    await pass(first, REEL_HINT_MS)

    const second = await covering({ experienceId: 0, experience: experience({ id: 8 }) })
    await afterTheSound(second)
    await pass(second, 20_000)
    expect(hint(second)).toBeNull()

    // The next page view starts over: nothing could be kept.
    resetReelHints()
    const third = await covering({ experienceId: 0, experience: experience({ id: 9 }) })
    await afterTheSound(third)
    await pass(third, REEL_HINT_REST_MS)
    expect(kind(third)).toBe('swipe')
  })

  it('one video: no finger between videos, only the one on the card; no products: only the one between videos', async () => {
    phone()
    const single = await covering({ experienceId: 0, experience: one() })
    await afterTheSound(single)
    await pass(single, REEL_HINT_REST_MS)
    expect(kind(single)).toBe('product')
    expect(seen('swipe')).toBeNull()
    await pass(single, 20_000)
    expect(hint(single)).toBeNull()

    localStorage.clear()
    resetReelHints()
    const plain = await covering({ experienceId: 0, experience: bare() })
    await afterTheSound(plain)
    await pass(plain, REEL_HINT_REST_MS)
    expect(kind(plain)).toBe('swipe')
    await pass(plain, 20_000)
    expect(hint(plain)).toBeNull()
    expect(seen('product')).toBeNull()
  })

  it('the reader\'s touch anywhere takes the hint away and does what it would have done; a hint that had no time to be read comes back, one that was read does not', async () => {
    phone()
    const el = await covering()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    // On the corner button, say: the touch reaches it.
    const corner = root(el).querySelector('.ctrl.sound') as HTMLButtonElement
    touch(el, corner)
    await pass(el, 0)
    expect(hint(el)).toBeNull()
    corner.click()
    await pass(el, 0)
    expect(active(el).muted).toBe(true)
    // It was there for an instant: this browser has not seen it, and it comes back after the pause.
    expect(seen('swipe')).toBeNull()
    await pass(el, REEL_HINT_REST_MS - 1)
    expect(hint(el)).toBeNull()
    await pass(el, 1)
    expect(kind(el)).toBe('swipe')
    // This time the reader has it in front of them long enough: seen is seen, whatever takes it away.
    await pass(el, REEL_HINT_SEEN_MS)
    expect(seen('swipe')).toBe('1')
    touch(el, root(el).querySelector('.ctrl.cart') ?? corner)
    await pass(el, 0)
    expect(hint(el)).toBeNull()
    // It does not come back; the card's has its turn.
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    // On the video: the hint goes and the tap pauses, as without it.
    touch(el, tap(el))
    await pass(el, 0)
    expect(hint(el)).toBeNull()
    Object.defineProperty(active(el), 'paused', { configurable: true, get: () => false })
    tap(el).click()
    await pass(el, 0)
    expect((el as any).playing).toBe(false)
    await pass(el, 20_000)
    expect(hint(el)).toBeNull()
    expect(taps().map((c) => c.cta)).toEqual(['reel_unmute', 'reel_sound_off', 'reel_pause'])
  })

  it('a hint that touches keep taking away before it can be read comes back — as many times as it has tries in a page view, no more', async () => {
    phone()
    const el = await covering()
    await afterTheSound(el)
    const corner = root(el).querySelector('.ctrl.sound') as HTMLButtonElement
    for (let shown = 1; shown <= REEL_HINT_TRIES; shown++) {
      await pass(el, REEL_HINT_REST_MS)
      expect(kind(el)).toBe('swipe')
      expect(seen('swipe')).toBeNull()
      await pass(el, REEL_HINT_SEEN_MS - 1)
      touch(el, corner)
      await pass(el, 0)
      expect(hint(el)).toBeNull()
      // Its last try: that was it, read or not.
      expect(seen('swipe')).toBe(shown < REEL_HINT_TRIES ? null : '1')
    }
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    expect(taps().map((c) => c.cta)).toEqual(['reel_unmute'])
  })

  it('the finger of the hint is no obstacle: a swipe that starts under it moves the feed', async () => {
    phone()
    const el = await covering()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    const surface = root(el).querySelector('.surface') as HTMLElement
    surface.getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    touch(el, surface, 'pointerdown', 600)
    touch(el, surface, 'pointermove', 400)
    touch(el, surface, 'pointermove', 200)
    touch(el, surface, 'pointerup', 200)
    await pass(el, 600)
    expect(position(el)).toBe('2/2')
    expect(hint(el)).toBeNull()
    // The reader did what it showed while it showed: understood, however briefly it was there.
    expect(seen('swipe')).toBe('1')
    expect(taps().map((c) => c.cta)).toEqual(['reel_unmute', 'reel_swipe_next'])
  })

  it('a reader who already moved to another video by themselves is shown how all the same (Angelo, 2026-12-11: every first-time reader sees each hint); nor does a video that ended and handed over count', async () => {
    phone()
    const el = await covering()
    // The first video ends: the reel moves on, not the reader.
    active(el).dispatchEvent(new Event('ended'))
    await pass(el, 600)
    expect(position(el)).toBe('2/2')
    expect(seen('swipe')).toBeNull()
    // Now the reader does, with the arrow.
    ;(root(el).querySelector('.ctrl.prev') as HTMLButtonElement).click()
    await pass(el, 600)
    expect(position(el)).toBe('1/2')
    // Doing it is not having been shown it.
    expect(seen('swipe')).toBeNull()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
  })

  it('a reader who moves on while the finger shows: it leaves with them', async () => {
    phone()
    const el = await covering()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    ;(el as any).go(1)
    await pass(el, 0)
    expect(hint(el)).toBeNull()
  })

  it('the finger on the card is in the card: a tap there opens the product, and it is the card\'s own tap', async () => {
    phone()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const el = await covering({ noShell: true })
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    const opened: string[] = []
    el.addEventListener('vio:product-click', (e) => opened.push((e as CustomEvent).detail.productId))
    cards(el)[0]!.click()
    await pass(el, 0)
    expect(opened).toEqual(['416052'])
    expect(hint(el)).toBeNull()
    expect(taps().map((c) => [c.cta, c.product_id ?? null])).toEqual([
      ['reel_unmute', null],
      ['reel_product', '416052'],
    ])
    expect(taps()[1]).not.toHaveProperty('cta_label')
  })

  it('a reel the page takes away while a hint shows leaves nothing running', async () => {
    phone()
    const el = await covering()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    el.remove()
    expect((el as any).hint).toBeNull()
    expect((el as any).hintTimer).toBeUndefined()
    expect((el as any).soundOfferTimer).toBeUndefined()
  })

  it('a reader who already opened a product is shown the finger on the card all the same, in its turn', async () => {
    phone()
    const el = await covering({ noShell: true })
    await afterTheSound(el)
    cards(el)[0]!.click()
    await pass(el, 0)
    expect(seen('product')).toBeNull()
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    await pass(el, REEL_HINT_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    await pass(el, REEL_HINT_MS)
    expect(seen('product')).toBe('1')
    await pass(el, 20_000)
    expect(hint(el)).toBeNull()
  })

  it('a tap on the card while its finger shows opens the product, and the hint is understood', async () => {
    phone()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const el = await covering({ noShell: true })
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    touch(el, cards(el)[0]!)
    touch(el, cards(el)[0]!, 'pointerup')
    cards(el)[0]!.click()
    await pass(el, 0)
    expect(hint(el)).toBeNull()
    expect(seen('product')).toBe('1')
    await pass(el, 20_000)
    expect(hint(el)).toBeNull()
  })

  it('with a mouse: none, and nothing is remembered — the arrows are in sight', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    const el = await covering()
    await afterTheSound(el)
    await pass(el, 20_000)
    expect(hint(el)).toBeNull()
    // Nor what the reader does: there is no hint to spare them.
    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    await pass(el, 600)
    expect(position(el)).toBe('2/2')
    expect(seen('swipe')).toBeNull()
    expect(seen('product')).toBeNull()
  })

  it('the finger on a card waits for the card to have its product', async () => {
    phone()
    let deliver!: (list: unknown) => void
    getByIds.mockImplementation(() => new Promise((r) => (deliver = r)))
    const el = await covering({ experienceId: 0, experience: one() })
    await afterTheSound(el)
    await pass(el, 5_000)
    expect(cards(el).length).toBe(2)
    expect(hint(el)).toBeNull()
    expect(seen('product')).toBeNull()
    deliver(products)
    await pass(el, 0)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
  })

  it('never in an editor\'s preview, and what the editor does there teaches this browser nothing', async () => {
    phone()
    const el = await covering({ preview: true })
    expect((el as any).playing).toBe(true)
    await pass(el, 20_000)
    expect(marks(el)).toBe(0)
    ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
    await pass(el, 600)
    expect(position(el)).toBe('2/2')
    expect(seen('swipe')).toBeNull()
  })

  it('never in the article: back there the reel shows nothing, however long; over the screen again the turn starts over', async () => {
    phone()
    const el = await covering()
    ;(el as any).expanded = false
    await pass(el, 20_000)
    expect((el as any).expanded).toBe(false)
    expect((el as any).playing).toBe(true)
    expect(marks(el)).toBe(0)
    expect(seen('swipe')).toBeNull()
    ;(el as any).expanded = true
    await pass(el, 0)
    expect(offer(el)).not.toBeNull()
    expect(hint(el)).toBeNull()
    await pass(el, REEL_SOUND_OFFER_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
  })

  it('not over the wait for a video\'s first frame', async () => {
    phone()
    play.mockImplementation(() => new Promise(() => {}))
    const el = await covering()
    active(el).dispatchEvent(new Event('play'))
    await pass(el, 0)
    expect((el as any).playing).toBe(true)
    expect(root(el).querySelector('.wait')).not.toBeNull()
    await pass(el, REEL_HINT_REST_MS + 200)
    expect(marks(el)).toBe(0)
    expect(seen('swipe')).toBeNull()
  })

  it('no finger comes up while the strip is on its way to another video: it waits for the strip to rest there, and its pause starts over', async () => {
    phone()
    const el = await covering()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS - 100)
    const surface = root(el).querySelector('.surface') as HTMLElement
    surface.getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    touch(el, surface, 'pointerdown', 600)
    touch(el, surface, 'pointermove', 400)
    touch(el, surface, 'pointermove', 200)
    touch(el, surface, 'pointerup', 200)
    // The pause is over, and the strip still moves: nothing.
    await pass(el, 150)
    expect(hint(el)).toBeNull()
    await pass(el, 500)
    expect(position(el)).toBe('2/2')
    expect(hint(el)).toBeNull()
    expect(seen('swipe')).toBeNull()
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
  })

  it('a reader who swipes to the next video before any hint is shown how all the same, on the video they went to', async () => {
    phone()
    const el = await covering()
    const surface = root(el).querySelector('.surface') as HTMLElement
    surface.getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    touch(el, surface, 'pointerdown', 600)
    touch(el, surface, 'pointermove', 400)
    touch(el, surface, 'pointermove', 200)
    expect(seen('swipe')).toBeNull()
    touch(el, surface, 'pointerup', 200)
    expect(seen('swipe')).toBeNull()
    await pass(el, 600)
    expect(position(el)).toBe('2/2')
    // The sound is still on offer (nobody answered it): the finger comes after it, as for anyone.
    await pass(el, REEL_SOUND_OFFER_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    expect(position(el)).toBe('2/2')
  })

  it('nor in a reel whose videos stand one below the other (full screen off)', async () => {
    phone()
    fetchMock.mockImplementation(answer(experience({ player: { fullscreen: false } })))
    const stacked = await covering()
    expect((stacked as any).expanded).toBe(false)
    expect(root(stacked).querySelectorAll('.surface').length).toBe(2)
    await pass(stacked, 20_000)
    expect(marks(stacked)).toBe(0)
    expect(seen('swipe')).toBeNull()
  })

  it('never under a product, the cart or the checkout, nor over the play mark of a pause', async () => {
    phone()
    const sheet = document.createElement('div')
    const query = vi.spyOn(document, 'querySelector')
    query.mockImplementation(((selector: string) =>
      /vio-product-detail\[open\]/.test(selector) ? sheet : Document.prototype.querySelector.call(document, selector)) as typeof document.querySelector)
    const under = await covering()
    await pass(under, 20_000)
    expect(marks(under)).toBe(0)
    expect(seen('swipe')).toBeNull()
    query.mockRestore()
    // Another page view.
    under.remove()

    const el = await covering()
    await afterTheSound(el)
    // Paused before the first hint had its turn.
    Object.defineProperty(active(el), 'paused', { configurable: true, get: () => false })
    tap(el).click()
    Object.defineProperty(active(el), 'paused', { configurable: true, get: () => true })
    await pass(el, 20_000)
    expect((el as any).playing).toBe(false)
    expect(root(el).querySelector('.play-hint')).not.toBeNull()
    expect(hint(el)).toBeNull()
    expect(seen('swipe')).toBeNull()
    // Playing again: now it comes.
    tap(el).click()
    await pass(el, 0)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    // And a pause while it shows takes it away.
    Object.defineProperty(active(el), 'paused', { configurable: true, get: () => false })
    tap(el).click()
    await pass(el, 0)
    expect(hint(el)).toBeNull()
  })

  it('a sound the browser takes back is offered before any hint goes on: the mark, and no finger with it', async () => {
    phone()
    const el = await covering()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    // The reel hands over to the next video and the browser starts it only without sound.
    play.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('not allowed'), { name: 'NotAllowedError' })))
    active(el).dispatchEvent(new Event('ended'))
    await pass(el, 600)
    expect(position(el)).toBe('2/2')
    expect(offer(el)).not.toBeNull()
    expect(hint(el)).toBeNull()
    expect(marks(el)).toBe(1)
  })

  // ── The finger along the row of products, between the other two (Angelo, 2026-12-10: «que muestre como se scrollea entre los productos») ──

  it('where the row has more cards than it shows, a finger slides along it between the other two — up, along the row, on a card — and nothing moves but the drawing', async () => {
    phone()
    phoneRow()
    const el = await covering()
    const { rail, scrollTo, scrollBy } = rowOf(el)
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    expect(seen('row')).toBeNull()
    await pass(el, REEL_HINT_MS)
    expect(marks(el)).toBe(0)

    await pass(el, REEL_HINT_REST_MS - 1)
    expect(hint(el)).toBeNull()
    await pass(el, 1)
    expect(kind(el)).toBe('row')
    expect(marks(el)).toBe(1)
    expect(hint(el)!.textContent!.trim()).toBe('Sveip for flere produkter')
    expect(hint(el)!.querySelector('svg')).not.toBeNull()
    // Over the row, not in it: the row is not made longer, and it does not carry the finger away.
    expect(hint(el)!.parentElement).toBe(rail.parentElement)
    expect(rail.contains(hint(el))).toBe(false)
    expect(rail.children.length).toBe(2)
    // A drawing: no button, no name for the analytics, nothing a screen reader is told.
    expect(hint(el)!.getAttribute('aria-hidden')).toBe('true')
    expect(hint(el)!.closest('[data-vio-cta]')).toBeNull()
    expect(hint(el)!.querySelector('button,[data-vio-cta],[tabindex]')).toBeNull()
    // Remembered once it has been there long enough to be read; the card's not yet.
    expect(seen('row')).toBeNull()
    await pass(el, REEL_HINT_SEEN_MS)
    expect(seen('row')).toBe('1')
    expect(seen('product')).toBeNull()
    await pass(el, REEL_HINT_MS - REEL_HINT_SEEN_MS - 1)
    expect(kind(el)).toBe('row')
    await pass(el, 1)
    expect(marks(el)).toBe(0)

    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    expect(hint(el)!.parentElement).toBe(cards(el)[0])
    await pass(el, REEL_HINT_MS)
    expect(marks(el)).toBe(0)
    await pass(el, 20_000)
    expect(marks(el)).toBe(0)

    // The finger moved; the row did not, the video was not sent anywhere, and nothing was reported as the reader's.
    expect(scrollTo).not.toHaveBeenCalled()
    expect(scrollBy).not.toHaveBeenCalled()
    expect(rail.scrollLeft).toBe(0)
    expect((el as any).time).toBe(0)
    expect(cards(el).map((c) => c.classList.contains('current'))).toEqual([true, false])
    expect(taps().map((c) => c.cta)).toEqual(['reel_unmute'])
    expect((el as any).playing).toBe(true)
  })

  it("its text is the page's (`row-hint-label`), and an empty one leaves the finger alone", async () => {
    phone()
    phoneRow()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const el = await covering()
    el.setAttribute('row-hint-label', 'Dra for flere')
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('row')
    expect(hint(el)!.textContent!.trim()).toBe('Dra for flere')

    // Another page view of a browser that has not seen it.
    localStorage.removeItem(reelHintKey('row'))
    resetReelHints()
    const plain = await covering({ experienceId: 0, experience: experience({ id: 8 }), rowHintLabel: '' })
    await afterTheSound(plain)
    await pass(plain, REEL_HINT_REST_MS)
    expect(kind(plain)).toBe('row')
    expect(hint(plain)!.querySelector('b')).toBeNull()
    expect(hint(plain)!.querySelector('svg')).not.toBeNull()
  })

  it('the finger shows the way to what is out of sight: forward — and back, along a row the video has taken to its last cards', async () => {
    phone()
    phoneRow()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const el = await covering()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('row')
    expect(hint(el)!.classList.contains('back')).toBe(false)

    // Another page view; here the video is at its second product, and the row with it — at its end.
    localStorage.removeItem(reelHintKey('row'))
    resetReelHints()
    const late = await covering({ experienceId: 0, experience: experience({ id: 8 }) })
    rowOf(late).rail.scrollLeft = 337
    await afterTheSound(late)
    await pass(late, REEL_HINT_REST_MS)
    expect(kind(late)).toBe('row')
    expect(hint(late)!.classList.contains('back')).toBe(true)
    // The hint after it is a finger on a card, as ever.
    await pass(late, REEL_HINT_MS)
    await pass(late, REEL_HINT_REST_MS)
    expect(kind(late)).toBe('product')
    expect(hint(late)!.classList.contains('back')).toBe(false)
  })

  it('a video that ends and hands over to the next takes the finger along its row with it: it does not stay over a row of one card, which gets the last hint', async () => {
    phone()
    phoneRow()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const el = await covering()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('row')
    active(el).dispatchEvent(new Event('ended'))
    await pass(el, 600)
    expect(position(el)).toBe('2/2')
    expect(cards(el).length).toBe(1)
    expect(hint(el)).toBeNull()
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    expect(hint(el)!.parentElement).toBe(cards(el)[0])
  })

  it('the finger on a card is on the card the row is at — where the reader left the row, or where the video took it — and goes with the row when the video moves it', async () => {
    phone()
    phoneRow()
    localStorage.setItem(reelHintKey('swipe'), '1')
    localStorage.setItem(reelHintKey('row'), '1')
    // The reader slid the row to its last card before any hint; the video is still at its first product.
    const el = await covering()
    rowOf(el).rail.scrollLeft = 252
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    expect(cards(el).map((c) => c.classList.contains('current'))).toEqual([true, false])
    expect(hint(el)!.parentElement).toBe(cards(el)[1])
    expect(root(el).querySelectorAll('.hint').length).toBe(1)

    // Another page view, on a screen whose row shows both cards; the video is at its second product.
    localStorage.removeItem(reelHintKey('product'))
    resetReelHints()
    phoneRow(0)
    const wide = await covering({ experienceId: 0, experience: experience({ id: 8 }) })
    const video = active(wide)
    let at = 8.5
    Object.defineProperty(video, 'duration', { configurable: true, value: 12 })
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at, set: (v: number) => (at = v) })
    video.dispatchEvent(new Event('timeupdate'))
    await afterTheSound(wide)
    await pass(wide, REEL_HINT_REST_MS)
    expect(kind(wide)).toBe('product')
    expect(hint(wide)!.parentElement).toBe(cards(wide)[1])
    // The video goes back to its first product while the finger shows: the finger goes with it.
    at = 3
    video.dispatchEvent(new Event('timeupdate'))
    await pass(wide, 0)
    expect(cards(wide).map((c) => c.classList.contains('current'))).toEqual([true, false])
    expect(hint(wide)!.parentElement).toBe(cards(wide)[0])
    expect(root(wide).querySelectorAll('.hint').length).toBe(1)
  })

  it('once per browser: seen along one row, it is not shown again — on this reel or another', async () => {
    phone()
    phoneRow()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const first = await covering()
    await afterTheSound(first)
    await pass(first, REEL_HINT_REST_MS)
    expect(kind(first)).toBe('row')
    await pass(first, REEL_HINT_MS)
    await pass(first, REEL_HINT_REST_MS)
    expect(kind(first)).toBe('product')
    await pass(first, REEL_HINT_MS)
    ;(first as any).expanded = false
    await pass(first, 500)
    ;(first as any).expanded = true
    await pass(first, 20_000)
    expect(marks(first)).toBe(0)

    resetReelHints()
    const again = await covering({ experienceId: 0, experience: experience({ id: 8 }) })
    await afterTheSound(again)
    await pass(again, 20_000)
    expect(hint(again)).toBeNull()
  })

  it('no finger along a row that shows all its cards — the edge of one out of sight is not a product to slide to — and it is not remembered: a longer row still gets it', async () => {
    phone()
    const { REEL_ROW_ROOM_PX } = await import('./vio-reel.js')
    localStorage.setItem(reelHintKey('swipe'), '1')
    phoneRow(REEL_ROW_ROOM_PX - 1)
    const fits = await covering()
    await afterTheSound(fits)
    await pass(fits, REEL_HINT_REST_MS)
    // Straight to the card.
    expect(kind(fits)).toBe('product')
    await pass(fits, 20_000)
    expect(hint(fits)).toBeNull()
    expect(seen('row')).toBeNull()

    // Another reel, on a narrower screen: its row has that much more.
    resetReelHints()
    phoneRow(REEL_ROW_ROOM_PX)
    const longer = await covering({ experienceId: 0, experience: experience({ id: 8 }) })
    await afterTheSound(longer)
    await pass(longer, REEL_HINT_REST_MS)
    expect(kind(longer)).toBe('row')
  })

  it('nor along the row of a video with one product, whatever its row measures', async () => {
    phone()
    phoneRow()
    const el = await covering({ experienceId: 0, experience: experience({ videos: [experience().videos[1]] }) })
    expect(cards(el).length).toBe(1)
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    await pass(el, 20_000)
    expect(hint(el)).toBeNull()
    expect(seen('row')).toBeNull()
  })

  it('the finger along the row waits for the cards to have their products', async () => {
    phone()
    phoneRow()
    let deliver!: (list: unknown) => void
    getByIds.mockImplementation(() => new Promise((r) => (deliver = r)))
    const el = await covering({ experienceId: 0, experience: one() })
    await afterTheSound(el)
    await pass(el, 5_000)
    expect(cards(el).length).toBe(2)
    expect(hint(el)).toBeNull()
    expect(seen('row')).toBeNull()
    deliver(products)
    await pass(el, 0)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('row')
  })

  it('a reader who slid the row themselves is shown how all the same; the row the reel moves to the product of the second, or one that scrolls with no hand on it, is not the reader', async () => {
    phone()
    phoneRow()
    const el = await covering()
    const { rail, scrollTo } = rowOf(el)
    // A row the browser puts back in place: it says it scrolled, and nobody touched it.
    rail.dispatchEvent(new Event('scroll'))
    await pass(el, 400)
    expect(seen('row')).toBeNull()
    // A finger on a card and off again is not the row sliding.
    rail.dispatchEvent(new Event('touchstart'))
    rail.dispatchEvent(new Event('touchend'))
    expect(seen('row')).toBeNull()
    // The video gets to its second product: the reel moves the row there.
    const video = active(el)
    Object.defineProperty(video, 'duration', { configurable: true, value: 12 })
    Object.defineProperty(video, 'currentTime', { configurable: true, get: () => 8.5, set: () => {} })
    video.dispatchEvent(new Event('timeupdate'))
    await pass(el, 0)
    expect(scrollTo).toHaveBeenCalledTimes(1)
    expect(rail.scrollLeft).toBe(354)
    expect(seen('row')).toBeNull()
    // Its glide is long over — by the clock the row reads, which is not the timers' — when the row says once more that it scrolled.
    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1_500)
    rail.dispatchEvent(new Event('scroll'))
    await pass(el, 400)
    expect(seen('row')).toBeNull()

    // A finger on the row, and the row moving under it: that is the reader — and doing it is not having been shown it.
    rail.dispatchEvent(new Event('touchstart'))
    rail.dispatchEvent(new Event('scroll'))
    rail.dispatchEvent(new Event('touchend'))
    await pass(el, 400)
    expect(seen('row')).toBeNull()

    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    await pass(el, REEL_HINT_MS)
    await pass(el, REEL_HINT_REST_MS)
    // The finger along the row has its turn all the same.
    expect(kind(el)).toBe('row')
    expect(taps().map((c) => c.cta)).toEqual(['reel_unmute'])
  })

  it('the arrows over the cards are the reader sliding the row too: pressed while the finger along the row shows, the hint is understood', async () => {
    phone()
    phoneRow()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const el = await covering()
    rowOf(el)
    const arrow = root(el).querySelector('.arrow[aria-label="Neste produkt"]') as HTMLButtonElement
    // Before any hint: it slides the row and teaches this browser nothing.
    arrow.click()
    await pass(el, 400)
    expect(seen('row')).toBeNull()
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('row')
    touch(el, arrow)
    touch(el, arrow, 'pointerup')
    arrow.click()
    await pass(el, 0)
    expect(hint(el)).toBeNull()
    expect(seen('row')).toBe('1')
    await pass(el, 400)
    await pass(el, REEL_HINT_REST_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
  })

  it('a finger sliding the row while the hint shows: it leaves, the touch is the row\'s — not a swipe to the next video — and the card\'s hint still has its turn', async () => {
    phone()
    phoneRow()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const el = await covering()
    const { rail } = rowOf(el)
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('row')
    const surface = root(el).querySelector('.surface') as HTMLElement
    surface.getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    // Sideways: since 2026-12-10 a finger that goes up or down from the row moves the videos, as anywhere else.
    touch(el, rail, 'pointerdown', 700, 300)
    await pass(el, 0)
    expect(hint(el)).toBeNull()
    touch(el, rail, 'pointermove', 702, 200)
    touch(el, rail, 'pointermove', 704, 60)
    touch(el, rail, 'pointerup', 704, 60)
    slides(rail)
    // The touch that took the hint away was the very gesture it showed: understood.
    expect(seen('row')).toBe('1')
    await pass(el, 600)
    expect(position(el)).toBe('1/2')
    await pass(el, REEL_HINT_REST_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
    expect(taps().map((c) => c.cta)).toEqual(['reel_unmute'])
  })

  it('a row the reader slides without a finger down first (two fingers on a trackpad) takes the hint away too', async () => {
    phone()
    phoneRow()
    localStorage.setItem(reelHintKey('swipe'), '1')
    const el = await covering()
    const { rail } = rowOf(el)
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('row')
    rail.dispatchEvent(new Event('wheel'))
    rail.dispatchEvent(new Event('scroll'))
    await pass(el, 0)
    expect(hint(el)).toBeNull()
  })

  it('with a mouse, or in an editor\'s preview: no finger along the row, and sliding it there teaches this browser nothing', async () => {
    phoneRow()
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    const desk = await covering()
    const mouse = rowOf(desk)
    ;(root(desk).querySelector('.arrow[aria-label="Neste produkt"]') as HTMLButtonElement).click()
    expect(mouse.scrollBy).toHaveBeenCalledTimes(1)
    mouse.rail.dispatchEvent(new Event('wheel'))
    mouse.rail.dispatchEvent(new Event('scroll'))
    await afterTheSound(desk)
    await pass(desk, 20_000)
    expect(hint(desk)).toBeNull()
    expect(seen('row')).toBeNull()

    phone()
    const editor = await covering({ preview: true, experienceId: 0, experience: experience({ id: 8 }) })
    const draft = rowOf(editor)
    slides(draft.rail)
    ;(root(editor).querySelector('.arrow[aria-label="Neste produkt"]') as HTMLButtonElement).click()
    expect(draft.scrollBy).toHaveBeenCalledTimes(1)
    await pass(editor, 20_000)
    expect(marks(editor)).toBe(0)
    expect(seen('row')).toBeNull()
  })

  it('a reader who asked for less motion gets the three of them, drawn still', async () => {
    phone(true)
    phoneRow()
    const el = await covering()
    tap(el).click()
    await pass(el, 0)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    await pass(el, REEL_HINT_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('row')
    await pass(el, REEL_HINT_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
  })

  // ── On and off from Vio (Angelo, 2026-12-10: «que se pueda activar y desactivar desde vio») ──

  it('Vio turned the hints off for this reel (`player.hints: false`): none of the three, however long — the sound is still offered — and nothing is remembered: a reel with them on shows them', async () => {
    phone()
    phoneRow()
    const off = await covering()
    await vioSays(off, false)
    // The sound is not a hint: it is offered as in any reel.
    expect(offer(off)).not.toBeNull()
    await pass(off, REEL_SOUND_OFFER_MS)
    expect(offer(off)).toBeNull()
    await pass(off, 30_000)
    expect(marks(off)).toBe(0)
    expect((off as any).playing).toBe(true)
    expect([seen('swipe'), seen('row'), seen('product')]).toEqual([null, null, null])
    // Another page — on one page the first reel's switch is every reel's (./vio-reel.page.dom.test.ts).
    off.remove()

    const on = await covering({ experienceId: 0, experience: experience({ id: 8 }) })
    await afterTheSound(on)
    await pass(on, REEL_HINT_REST_MS)
    expect(kind(on)).toBe('swipe')
    await pass(on, REEL_HINT_MS)
    await pass(on, REEL_HINT_REST_MS)
    expect(kind(on)).toBe('row')
    await pass(on, REEL_HINT_MS)
    await pass(on, REEL_HINT_REST_MS)
    expect(kind(on)).toBe('product')
  })

  it('the switch as Vio publishes it: a document whose player says `hints: false` reaches the reel so, and the reel shows none; one that says nothing shows them', async () => {
    phone()
    phoneRow()
    fetchMock.mockImplementation(answer(experience({ player: { fullscreen: true, opens: 'view', hints: false } })))
    const off = await covering()
    expect((off as any).doc.player.hints).toBe(false)
    expect(offer(off)).not.toBeNull()
    await pass(off, REEL_SOUND_OFFER_MS)
    await pass(off, 30_000)
    expect(marks(off)).toBe(0)
    expect([seen('swipe'), seen('row'), seen('product')]).toEqual([null, null, null])
    // Another page.
    off.remove()

    const on = await covering({ experienceId: 0, experience: experience({ id: 8 }) })
    expect((on as any).doc.player.hints).toBeUndefined()
    await afterTheSound(on)
    await pass(on, REEL_HINT_REST_MS)
    expect(kind(on)).toBe('swipe')
  })

  it('`player.hints: true` is what a document that does not say reads as: shown; turned off while one shows, it leaves', async () => {
    phone()
    const el = await covering()
    await vioSays(el, true)
    await afterTheSound(el)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('swipe')
    await vioSays(el, false)
    expect(hint(el)).toBeNull()
    await pass(el, 20_000)
    expect(hint(el)).toBeNull()
    // The card's was never shown: it is not remembered as seen.
    expect(seen('product')).toBeNull()
  })

  it('a reader who asked for less motion starts the video themselves, and gets the hints after that (drawn still: the motion is the stylesheet\'s)', async () => {
    phone(true)
    const el = await covering()
    expect(root(el).querySelector('.play-hint')).not.toBeNull()
    await pass(el, 20_000)
    expect(marks(el)).toBe(0)
    tap(el).click()
    await pass(el, 0)
    await pass(el, REEL_HINT_REST_MS)
    expect((el as any).playing).toBe(true)
    expect(offer(el)).toBeNull()
    expect(kind(el)).toBe('swipe')
    await pass(el, REEL_HINT_MS)
    await pass(el, REEL_HINT_REST_MS)
    expect(kind(el)).toBe('product')
  })

  // ── The fourth: «Legg i handlekurv», on the product page a card opened (Angelo, 2026-12-11) ──
  // The product page may be the page's own: the reel asks for the hint with the card's click, the
  // product page draws it (its own tests: vio-product-detail.cart-hint.dom.test.ts) and tells how it
  // went; the reel remembers.

  /** What a card's click says, as the product page hears it. */
  const clicks = (el: HTMLElement) => {
    const heard: Array<Record<string, any>> = []
    el.addEventListener('vio:product-click', (e) => heard.push((e as CustomEvent).detail))
    return heard
  }
  /** A product page as the reel knows one: an element with the product it shows, that tells how its hint went. */
  const productPage = (productId: string) => {
    const page = Object.assign(document.createElement('div'), { productId, cartHint: true })
    document.body.appendChild(page)
    const tell = (state: string) => page.dispatchEvent(new CustomEvent('vio:cart-hint', { bubbles: true, composed: true, detail: { state, productId: Number(productId) } }))
    return { page, tell }
  }
  const openCard = async (el: HTMLElement, at = 0) => {
    cards(el)[at]!.click()
    await pass(el, 0)
  }

  it('a card of a reel that covers the screen asks the product page for the add-to-cart hint, with the page\'s text (`cart-hint-label`)', async () => {
    phone()
    const el = await covering({ noShell: true })
    const heard = clicks(el)
    await openCard(el)
    expect(heard[0]).toMatchObject({ productId: '416052', cartHint: true, cartHintLabel: 'Trykk for å legge i handlekurven' })
    ;(el as any).cartHintLabel = ''
    await openCard(el, 1)
    expect(heard[1]).toMatchObject({ productId: '416053', cartHint: true, cartHintLabel: '' })
    // Asking is not showing: nothing is remembered until the product page says it was read.
    expect(seen('cart')).toBeNull()
  })

  it('every card asks the product page to pin quantity + «Legg i handlekurv» to its bottom (`pinnedBuy`): hints on or off, with a mouse too', async () => {
    const el = await covering({ noShell: true })
    const heard = clicks(el)
    await openCard(el)
    expect(heard[0]).toMatchObject({ productId: '416052', pinnedBuy: true })
    expect(heard[0]).not.toHaveProperty('cartHint')
  })

  it('not asked for in the article, with a mouse, in an editor\'s preview, with Vio\'s switch off, nor of a browser that has seen it', async () => {
    const asked = async (el: HTMLElement) => {
      const heard = clicks(el)
      await openCard(el)
      expect(heard).toHaveLength(1)
      return 'cartHint' in heard[0]!
    }
    // A mouse, the reel covering the screen.
    expect(await asked(await covering({ noShell: true }))).toBe(false)
    unmountAll()

    phone()
    // In the article: the hints are the covering reel's.
    vi.useRealTimers()
    const inArticle = await onScreen(await mountReel({ noShell: true }))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(await asked(inArticle)).toBe(false)
    unmountAll()

    expect(await asked(await covering({ preview: true, noShell: true }))).toBe(false)
    unmountAll()

    const off = await covering({ noShell: true })
    await vioSays(off, false)
    expect(await asked(off)).toBe(false)
    unmountAll()

    // Each of those asked nothing and taught nothing: a reader's reel still asks…
    expect(seen('cart')).toBeNull()
    expect(await asked(await covering({ noShell: true }))).toBe(true)
    unmountAll()
    // …until this browser has seen it.
    localStorage.setItem(reelHintKey('cart'), '1')
    resetReelHints()
    expect(await asked(await covering({ noShell: true }))).toBe(false)
  })

  it('the product page says it was read: seen, once per browser — the next product opens without the ask', async () => {
    phone()
    const el = await covering({ noShell: true })
    const heard = clicks(el)
    await openCard(el)
    const { tell } = productPage('416052')
    tell('shown')
    expect(seen('cart')).toBeNull()
    tell('read')
    expect(seen('cart')).toBe('1')
    await openCard(el, 1)
    expect(heard[1]).not.toHaveProperty('cartHint')
    // None of it is a tap of the reel's.
    expect(taps().map((c) => c.cta)).toEqual(['reel_product', 'reel_product'])
  })

  it('the reader added to the cart while it showed: understood, seen', async () => {
    phone()
    const el = await covering({ noShell: true })
    await openCard(el)
    const { tell } = productPage('416052')
    tell('shown')
    tell('dismissed')
    expect(seen('cart')).toBeNull()
    tell('added')
    expect(seen('cart')).toBe('1')
  })

  it('taken away unread it is asked for again with the next product — until it has come up three times in the page view: then it is seen, and the product page is told to leave it', async () => {
    phone()
    const el = await covering({ noShell: true })
    const heard = clicks(el)
    // The first product: up twice, taken away both times.
    await openCard(el)
    const first = productPage('416052')
    first.tell('shown')
    first.tell('dismissed')
    first.tell('shown')
    first.tell('dismissed')
    expect(seen('cart')).toBeNull()
    expect(first.page.cartHint).toBe(true)
    first.page.remove()
    // The second: asked again, and its showing is the third.
    await openCard(el, 1)
    expect(heard[1]).toMatchObject({ productId: '416053', cartHint: true })
    const second = productPage('416053')
    second.tell('shown')
    expect(seen('cart')).toBeNull()
    second.tell('dismissed')
    expect(seen('cart')).toBe('1')
    expect(second.page.cartHint).toBe(false)
    await openCard(el)
    expect(heard[2]).not.toHaveProperty('cartHint')
    expect(REEL_HINT_TRIES).toBe(3)
  })

  it('what another product page tells, or one this reel did not ask, changes nothing', async () => {
    phone()
    const el = await covering({ noShell: true })
    // Before any product was opened from the reel.
    const early = productPage('416052')
    early.tell('shown')
    early.tell('read')
    expect(seen('cart')).toBeNull()
    await openCard(el)
    // A page showing another product (a card in the article opened it since).
    const other = productPage('999')
    other.tell('shown')
    other.tell('read')
    other.tell('added')
    expect(seen('cart')).toBeNull()
    // A reel the page took away does not listen any more.
    el.remove()
    early.tell('read')
    expect(seen('cart')).toBeNull()
  })

  it('with the product page the reel brings: the card\'s click asks it, it draws the finger on its button, and an add while it shows is remembered', async () => {
    phone()
    vi.spyOn(Vio.cart, 'addProduct').mockReturnValue({} as any)
    const stocked = products.map((p) => ({ ...p, quantity: 5 }))
    getByIds.mockResolvedValue(stocked)
    const el = await covering()
    // The product page loads its product on the real clock.
    vi.useRealTimers()
    cards(el)[0]!.click()
    const page = document.querySelector(`vio-product-detail[${SHELL_ATTR}]`) as HTMLElement & Record<string, any>
    expect(page).not.toBeNull()
    for (let i = 0; i < 8; i++) await settle(page)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(page.open).toBe(true)
    expect(page.cartHint).toBe(true)
    const button = page.shadowRoot!.querySelector<HTMLButtonElement>('.add-to-cart')!
    expect(button.disabled).toBe(false)
    // The button is in view; after the pause the finger is on it.
    FakeIntersectionObserver.instances.filter((o) => !o.disconnected && o.observed.includes(button)).forEach((o) => o.show(1))
    await pass(page, REEL_HINT_REST_MS)
    const drawn = page.shadowRoot!.querySelector('.cart-hint')!
    expect(drawn).not.toBeNull()
    expect(drawn.querySelector('b')?.textContent).toBe('Trykk for å legge i handlekurven')
    // No hint of the reel's own stands over the video meanwhile.
    expect(hint(el)).toBeNull()
    expect(seen('cart')).toBeNull()
    button.click()
    await pass(page, 0)
    expect(Vio.cart.addProduct).toHaveBeenCalledTimes(1)
    expect(seen('cart')).toBe('1')
    expect(page.cartHint).toBe(false)
  })
})

describe('vio-reel — the strip\'s players stay, and the reader\'s sound with them (Angelo, 2026-12-10)', () => {
  const URL_OF = (i: number) => `https://v.test/v${i}.mp4`
  const several = (count: number, over: Record<string, unknown> = {}, urlOf = URL_OF) => {
    const doc = experience(over) as { videos: Array<Record<string, any>> }
    const model = doc.videos[1]!
    doc.videos = Array.from({ length: count }, (_x, i) => ({ ...(doc.videos[i] ?? model), id: `v${i}`, title: `Video ${i}`, media: { ...(doc.videos[i] ?? model).media, playbackUrl: urlOf(i) } }))
    return doc
  }
  const feed = async (count = 5, props: Record<string, unknown> = {}, doc: unknown = several(count)) => {
    fetchMock.mockImplementation(answer(doc))
    const el = await mountReel({ expanded: true, ...props })
    for (let i = 0; i < 3; i++) await settle(el)
    return el
  }
  /** The strip's elements, in the order they stand in the document. */
  const players = (el: HTMLElement) => Array.from(root(el).querySelectorAll('video')) as HTMLVideoElement[]
  const drawing = (el: HTMLElement) => players(el).map((v) => [v.dataset.index, v.dataset.slot, v.getAttribute('src')])
  const onScreen = (el: HTMLElement) => root(el).querySelector('video[data-slot="active"]') as HTMLVideoElement
  /** A video that has loaded something, as one that played has (here a video never loads by itself). */
  const loaded = (v: HTMLVideoElement, state = 4) => {
    const of = v.getAttribute('src')
    const emptied = () => (HTMLMediaElement.prototype.load as unknown as ReturnType<typeof vi.fn>).mock.contexts.filter((c) => c === v).length
    const at = emptied()
    // What it loaded is its source's: given another — or the same one anew — the element starts from nothing.
    Object.defineProperty(v, 'readyState', { configurable: true, get: () => (v.getAttribute('src') === of && emptied() === at ? state : 0) })
  }
  /** The video on screen says it plays and shows frames, as a browser's would. */
  const playsNow = async (el: HTMLElement) => {
    const v = onScreen(el)
    v.dispatchEvent(new Event('play'))
    v.dispatchEvent(new Event('playing'))
    for (let i = 0; i < 3; i++) await settle(el)
    loaded(v)
    // The neighbour that was asked to start in silence says so, shows it can play, and is put to rest at its start.
    for (const slot of ['next', 'prev']) {
      const beside = root(el).querySelector(`video[data-slot="${slot}"]`) as HTMLVideoElement | null
      if (beside && beside.getAttribute('src') && beside.readyState < 3) {
        beside.dispatchEvent(new Event('play'))
        beside.dispatchEvent(new Event('canplay'))
        for (let i = 0; i < 3; i++) await settle(el)
      }
    }
    return v
  }
  const move = async (el: HTMLElement, to: 'next' | 'prev') => {
    ;(root(el).querySelector(`.ctrl.${to}`) as HTMLButtonElement).click()
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
  }
  /** Every change of `muted` from here on, per element: [the video it draws, the value]. */
  const muteLog = (el: HTMLElement) => {
    const log: Array<[string | undefined, boolean]> = []
    for (const v of players(el)) {
      let muted = v.muted
      Object.defineProperty(v, 'muted', {
        configurable: true,
        get: () => muted,
        set: (next: boolean) => {
          muted = next
          log.push([v.dataset.index, next])
        },
      })
    }
    return log
  }
  const soundOn = (el: HTMLElement) => !(el as unknown as { muted: boolean }).muted
  const tap = (el: HTMLElement, selector = '.tap') => (root(el).querySelector(selector) as HTMLButtonElement).click()
  /** Every video element taken out of the strip from here on — a moved one is taken out and put back. */
  const takenOut = (el: HTMLElement) => {
    const out: Node[] = []
    const seen = new MutationObserver((records) => {
      for (const r of records) for (const n of Array.from(r.removedNodes)) if ((n as Element).tagName === 'VIDEO') out.push(n)
    })
    seen.observe(root(el).querySelector('.track')!, { childList: true })
    return () => {
      for (const r of seen.takeRecords()) for (const n of Array.from(r.removedNodes)) if ((n as Element).tagName === 'VIDEO') out.push(n)
      return out
    }
  }

  it('in the feed the video that enters is drawn by the element of the one that left: three elements, whatever the number of videos, and none ever moves', async () => {
    const el = await feed(5)
    const [a, b, c] = players(el) as [HTMLVideoElement, HTMLVideoElement, HTMLVideoElement]
    // The first on screen, the second below it (readied), the last above it.
    expect(drawing(el)).toEqual([
      ['0', 'active', URL_OF(0)],
      ['1', 'next', URL_OF(1)],
      ['4', 'prev', null],
    ])
    const out = takenOut(el)
    await playsNow(el)

    await move(el, 'next')
    // The last video left the strip: its element draws the third now.
    expect(players(el)).toEqual([a, b, c])
    expect(drawing(el)).toEqual([
      ['0', 'prev', URL_OF(0)],
      ['1', 'active', URL_OF(1)],
      ['2', 'next', URL_OF(2)],
    ])
    await playsNow(el)

    const emptied = (HTMLMediaElement.prototype.load as unknown as ReturnType<typeof vi.fn>).mock.contexts.filter((v) => v === a).length
    await move(el, 'next')
    // The first video left: its element — the one the reader had watched it in — is the fourth's, with nothing of the first.
    expect(players(el)).toEqual([a, b, c])
    expect(drawing(el)).toEqual([
      ['3', 'next', URL_OF(3)],
      ['1', 'prev', URL_OF(1)],
      ['2', 'active', URL_OF(2)],
    ])
    expect((HTMLMediaElement.prototype.load as unknown as ReturnType<typeof vi.fn>).mock.contexts.filter((v) => v === a).length).toBe(emptied + 1)
    expect(a.muted).toBe(true)
    await playsNow(el)

    await move(el, 'prev')
    // Back: the fourth left, and its element is the first's again — the one the reader is heading to now, so it is readied.
    expect(players(el)).toEqual([a, b, c])
    expect(drawing(el)).toEqual([
      ['0', 'prev', URL_OF(0)],
      ['1', 'active', URL_OF(1)],
      ['2', 'next', URL_OF(2)],
    ])
    expect(position(el)).toBe('2/5')
    expect(out()).toEqual([])
  })

  it('in the article one video is drawn, and the next one has an element of its own, as before: the one that plays is never emptied under the reader', async () => {
    fetchMock.mockImplementation(answer(several(5)))
    const el = await mountReel()
    for (let i = 0; i < 3; i++) await settle(el)
    const seen: HTMLVideoElement[] = []
    for (const at of ['1/5', '2/5', '3/5', '4/5']) {
      expect(position(el)).toBe(at)
      expect(players(el)).toHaveLength(1)
      expect(seen).not.toContain(players(el)[0])
      seen.push(players(el)[0]!)
      await playsNow(el)
      await move(el, 'next')
    }
  })

  it('the video that plays keeps its element when the reel takes the screen and when it gives it back', async () => {
    fetchMock.mockImplementation(answer(several(5)))
    const el = await mountReel()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(players(el)).toHaveLength(1)
    const playing = players(el)[0]!
    ;(el as unknown as { expanded: boolean }).expanded = true
    for (let i = 0; i < 3; i++) await settle(el)
    expect(players(el)).toHaveLength(3)
    expect(onScreen(el)).toBe(playing)
    const others = players(el).filter((v) => v !== playing)
    ;(el as unknown as { expanded: boolean }).expanded = false
    for (let i = 0; i < 3; i++) await settle(el)
    expect(players(el)).toEqual([playing])
    // Taking the screen again draws its neighbours anew.
    ;(el as unknown as { expanded: boolean }).expanded = true
    for (let i = 0; i < 3; i++) await settle(el)
    expect(onScreen(el)).toBe(playing)
    for (const v of players(el)) if (v !== playing) expect(others).not.toContain(v)
  })

  it('a video that enters starts as its own: nothing of the video its element drew before is counted, shown or carried over', async () => {
    const el = await feed(5)
    const a = await playsNow(el)
    await move(el, 'next')
    await playsNow(el)
    // What the reel remembers of the first video's element (a start the browser cut short) is the first video's.
    const cutShort = (el as unknown as { cutShort: WeakMap<HTMLVideoElement, number> }).cutShort
    cutShort.set(a, 3)
    await move(el, 'next')
    await playsNow(el)
    // The element the reader watched the first video in is the fourth's now, waiting below the screen.
    expect(a.dataset.index).toBe('3')
    expect(cutShort.has(a)).toBe(false)
    const before = events.length
    // What its last video still had to say arrives late: it is not the fourth's, nor the reel's.
    for (const type of ['pause', 'timeupdate', 'ended', 'loadeddata', 'playing']) a.dispatchEvent(new Event(type))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('3/5')
    expect(root(el).querySelector('.surface')!.getAttribute('data-playing')).toBe('true')
    expect(events.slice(before).filter((e) => /^video_/.test(e.name))).toEqual([])

    await move(el, 'next')
    expect(position(el)).toBe('4/5')
    expect(onScreen(el)).toBe(a)
    await playsNow(el)
    const starts = events.filter((e) => e.name === 'video_start')
    expect(starts.map((e) => [e.context.video_id, e.context.video_index])).toEqual([
      ['v0', 0],
      ['v1', 1],
      ['v2', 2],
      ['v3', 3],
    ])
    expect(starts[3]!.props.autoplay).toBe(true)
    expect(typeof starts[3]!.props.startup_ms).toBe('number')
  })

  it('a silent start that never got to say so is not owed by the video that takes its element: that one\'s own start is counted', async () => {
    const el = await feed(5)
    const v = onScreen(el)
    v.dispatchEvent(new Event('play'))
    v.dispatchEvent(new Event('playing'))
    for (let i = 0; i < 3; i++) await settle(el)
    loaded(v)
    // The second video was asked to start in silence, and the reader goes back before it says anything.
    const below = players(el)[1]!
    expect(plays.filter((p) => !p.onScreen).map((p) => p.index)).toEqual(['1'])
    await move(el, 'prev')
    expect(position(el)).toBe('5/5')
    // Its element is the fourth's now, above the screen; the reader goes on to it.
    expect(below.dataset.index).toBe('3')
    await playsNow(el)
    await move(el, 'prev')
    expect(position(el)).toBe('4/5')
    expect(onScreen(el)).toBe(below)
    await playsNow(el)
    expect(events.filter((e) => e.name === 'video_start').map((e) => e.context.video_id)).toEqual(['v0', 'v4', 'v3'])
    expect(root(el).querySelector('.surface')!.getAttribute('data-playing')).toBe('true')
  })

  it('a source still on its way when its element is given to another video is out before the new one goes in', async () => {
    const el = await feed(5)
    const reel = el as unknown as { ensureAttached(index: number): Promise<unknown> | undefined; detach(index: number): void }
    const above = players(el)[2]!
    expect(above.dataset.index).toBe('4')
    // Asked for and let go in the same breath: its source is not wired yet.
    void reel.ensureAttached(4)
    reel.detach(4)
    // The element draws another video now, which is given its source at once.
    above.dataset.index = '3'
    void reel.ensureAttached(3)
    for (let i = 0; i < 5; i++) await settle(el)
    expect(above.getAttribute('src')).toBe(URL_OF(3))
  })

  it('the neighbour readied is the one on the side the reader last moved to: after a step back the one before, across the turn too — one at a time, and the one they came from is left as it is', async () => {
    const el = await feed(5)
    const readied = () => plays.filter((p) => !p.onScreen).map((p) => p.index)
    const sources = () => Object.fromEntries(players(el).map((v) => [v.dataset.index, v.getAttribute('src')]))
    // At first: the one after.
    const first = await playsNow(el)
    expect(readied()).toEqual(['1'])

    // A step back, from the first video to the last: nothing is readied until that one shows frames…
    play.mockImplementation(function (this: HTMLVideoElement) {
      return this.dataset.slot === 'active' && this.dataset.index === '4' ? new Promise(() => {}) : Promise.resolve()
    })
    await move(el, 'prev')
    expect(position(el)).toBe('5/5')
    expect(readied()).toEqual(['1'])
    expect(sources()).toEqual({ '3': null, '4': URL_OF(4), '0': URL_OF(0) })
    // …and then it is the one before it, not the one the reader came from — which keeps its element and what it had.
    await playsNow(el)
    play.mockImplementation(() => Promise.resolve())
    expect(readied()).toEqual(['1', '3'])
    expect(sources()).toEqual({ '3': URL_OF(3), '4': URL_OF(4), '0': URL_OF(0) })
    expect(players(el).find((v) => v.dataset.index === '0')).toBe(first)
    expect(first.readyState).toBe(4)

    // Back again: the one before, again. One start ahead per arrival.
    await move(el, 'prev')
    expect(position(el)).toBe('4/5')
    await playsNow(el)
    expect(readied()).toEqual(['1', '3', '2'])
    expect(sources()).toEqual({ '2': URL_OF(2), '3': URL_OF(3), '4': URL_OF(4) })

    // The video ends and the reel goes on by itself: the reader is heading on again.
    onScreen(el).dispatchEvent(new Event('ended'))
    await new Promise((r) => setTimeout(r, 400))
    for (let i = 0; i < 3; i++) await settle(el)
    expect(position(el)).toBe('5/5')
    await playsNow(el)
    expect(readied()).toEqual(['1', '3', '2', '0'])

    // And a step on: the one after.
    await move(el, 'next')
    expect(position(el)).toBe('1/5')
    await playsNow(el)
    expect(readied()).toEqual(['1', '3', '2', '0', '1'])
    // Every start counted once, each when the reader got to it.
    expect(events.filter((e) => e.name === 'video_start').map((e) => e.context.video_id)).toEqual(['v0', 'v4', 'v3'])
  })

  it('heading back gets no more than heading on does: nothing for a reader saving data, and nothing in the article', async () => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
    try {
      const el = await feed(5)
      await playsNow(el)
      await move(el, 'prev')
      await playsNow(el)
      expect(plays.filter((p) => !p.onScreen)).toEqual([])
      unmountAll()
    } finally {
      delete (navigator as unknown as { connection?: unknown }).connection
    }
    fetchMock.mockImplementation(answer(several(5)))
    const el = await mountReel()
    for (let i = 0; i < 3; i++) await settle(el)
    await playsNow(el)
    await move(el, 'prev')
    expect(position(el)).toBe('5/5')
    await playsNow(el)
    expect(plays.filter((p) => !p.onScreen)).toEqual([])
    expect(players(el)).toHaveLength(1)
  })

  it('an element that still holds the video it drew before lets it go before it is given another: one source at a time', async () => {
    const el = await feed(5)
    const reel = el as unknown as { ensureAttached(index: number): Promise<unknown> | undefined; pruneAttached(): void }
    await playsNow(el)
    const below = players(el)[1]!
    expect(below.getAttribute('src')).toBe(URL_OF(1))
    // It is given another video before the reel has looked at what is no longer drawn.
    below.dataset.index = '3'
    await reel.ensureAttached(3)
    expect(below.getAttribute('src')).toBe(URL_OF(3))
    // That look, when it comes, takes nothing from it.
    reel.pruneAttached()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(below.getAttribute('src')).toBe(URL_OF(3))
  })

  it('the reader turns the sound on: inside that tap every element of the strip is allowed its sound — and none but the one on screen is heard or started', async () => {
    for (const how of ['.tap', '.ctrl.sound']) {
      const el = await feed(5)
      await playsNow(el)
      const log = muteLog(el)
      const asked = plays.length
      tap(el, how)
      // No waiting: all of it happened while the tap was being handled.
      expect(soundOn(el), how).toBe(true)
      expect(log, how).toEqual([
        ['0', false],
        ['1', false],
        ['1', true],
        ['4', false],
        ['4', true],
      ])
      expect(plays, how).toHaveLength(asked)
      expect(players(el).map((v) => v.muted), how).toEqual([false, true, true])
      // Once: the next taps find them allowed.
      tap(el, '.ctrl.cart')
      expect(log, how).toHaveLength(5)
      unmountAll()
    }
    // The button's own tap is enough, wherever the reel's parts end up standing: it asks nothing of what is around it.
    const el = await feed(5)
    await playsNow(el)
    const log = muteLog(el)
    root(el).querySelector('.ctrl.sound')!.dispatchEvent(new MouseEvent('click', { bubbles: false }))
    expect(soundOn(el)).toBe(true)
    expect(log).toEqual([
      ['0', false],
      ['1', false],
      ['1', true],
      ['4', false],
      ['4', true],
    ])
  })

  it('one that is being readied at that moment is asked to play again instead — it already does — and its sound never goes on', async () => {
    const el = await feed(5)
    await playsNow(el)
    const below = players(el)[1]!
    Object.defineProperty(below, 'paused', { configurable: true, get: () => false })
    const log = muteLog(el)
    const asked = plays.length
    tap(el)
    expect(log.filter(([index]) => index === '1')).toEqual([])
    expect(plays.slice(asked)).toEqual([{ index: '1', onScreen: false }])
    expect(below.muted).toBe(true)
  })

  it('with the sound on, the next video is heard from its first frame, and so is every one after it', async () => {
    const el = await feed(5)
    await playsNow(el)
    tap(el)
    for (let i = 0; i < 3; i++) await settle(el)
    for (const at of ['2/5', '3/5', '4/5', '5/5', '1/5']) {
      await move(el, 'next')
      expect(position(el)).toBe(at)
      expect(onScreen(el).muted, at).toBe(false)
      expect(players(el).filter((v) => v !== onScreen(el)).map((v) => v.muted), at).toEqual([true, true])
      await playsNow(el)
      expect(soundOn(el), at).toBe(true)
      expect(root(el).querySelector('.unmute'), at).toBeNull()
    }
  })

  it('elements that came after the reader\'s word are allowed at their next tap, whatever it is for', async () => {
    const el = await feed(5)
    await playsNow(el)
    tap(el)
    for (let i = 0; i < 3; i++) await settle(el)
    // The reel gives the screen back and takes it again: the neighbours are new elements.
    ;(el as unknown as { expanded: boolean }).expanded = false
    for (let i = 0; i < 3; i++) await settle(el)
    ;(el as unknown as { expanded: boolean }).expanded = true
    for (let i = 0; i < 3; i++) await settle(el)
    expect(soundOn(el)).toBe(true)
    const log = muteLog(el)
    tap(el, '.ctrl.cart')
    expect(log).toEqual([
      ['1', false],
      ['1', true],
      ['4', false],
      ['4', true],
    ])
  })

  it('a browser that refuses one all the same: that video starts silent, the sound is offered again, and the tap that answers allows every element anew', async () => {
    const refusal = Object.assign(new Error('not allowed'), { name: 'NotAllowedError' })
    const el = await feed(5)
    await playsNow(el)
    tap(el)
    for (let i = 0; i < 3; i++) await settle(el)
    // From here on this browser starts nothing with sound that a tap did not start.
    play.mockImplementation(function (this: HTMLVideoElement) {
      return this.muted ? Promise.resolve() : Promise.reject(refusal)
    })
    await move(el, 'next')
    expect(position(el)).toBe('2/5')
    expect(onScreen(el).muted).toBe(true)
    expect(soundOn(el)).toBe(false)
    await playsNow(el)
    expect(root(el).querySelector('.unmute')).not.toBeNull()

    play.mockImplementation(() => Promise.resolve())
    const log = muteLog(el)
    tap(el)
    expect(soundOn(el)).toBe(true)
    expect(log).toEqual([
      ['1', false],
      ['0', false],
      ['0', true],
      ['2', false],
      ['2', true],
    ])
  })

  it('nothing of it for a reader who did not ask for the sound: a tap that is not about the sound touches no element', async () => {
    const el = await feed(5)
    await playsNow(el)
    const log = muteLog(el)
    tap(el, '.ctrl.cart')
    // The offer is over; the next tap on the video is a pause.
    ;(el as unknown as { endSoundOffer(): void }).endSoundOffer()
    for (let i = 0; i < 3; i++) await settle(el)
    tap(el)
    expect(soundOn(el)).toBe(false)
    expect(log).toEqual([])
  })

  it('nothing of it one below the other: every video has its own block and its own element, as before', async () => {
    fetchMock.mockImplementation(answer(several(3, { player: { fullscreen: false } })))
    const el = await mountReel()
    for (let i = 0; i < 3; i++) await settle(el)
    expect(players(el)).toHaveLength(3)
    expect(players(el).map((v) => v.dataset.index)).toEqual(['0', '1', '2'])
    const log = muteLog(el)
    tap(el, '.ctrl.sound')
    expect(soundOn(el)).toBe(true)
    expect(log).toEqual([['0', false]])
  })

  it('nothing of it where the player is ours (hls.js): that browser asks for no tap per element', async () => {
    vi.stubGlobal('MediaSource', class {})
    const el = await feed(5)
    await playsNow(el)
    const log = muteLog(el)
    tap(el)
    expect(soundOn(el)).toBe(true)
    expect(log).toEqual([['0', false]])
  })
})
