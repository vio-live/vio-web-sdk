// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { experienceCacheKey, readCachedExperience } from '../../core/experience.js'
import { SHELL_ATTR, resetCommerceShell } from '../commerce-shell.js'
import { pageScrollLocks } from '../page-scroll-lock.js'
import { connectionHeld, resetConnection } from '../../core/connection.js'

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
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: play })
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
    expect(play).toHaveBeenCalledTimes(1)
    const first = root(el).querySelector('video')!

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

    // A drag that starts on the cards is the cards' own.
    pointer('pointerdown', 600, root(el).querySelector('.card')!)
    pointer('pointermove', 900)
    pointer('pointerup', 900)
    await new Promise((r) => setTimeout(r, 400))
    expect(position(el)).toBe('2/2')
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
  /** The videos asked to play, in order (here a video never reports that it is playing, so one may be asked again). */
  const asked = () => play.mock.contexts.map((v) => (v as HTMLVideoElement).dataset.index)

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
    await scrolled(el, [0.2, 0.9, 0])
    expect(playingBlock(el)).toEqual(['1'])
    expect(asked().at(-1)).toBe('1')
    expect(sources(el)).toEqual(['https://v.test/a.mp4', 'https://v.test/b.mp4', 'https://v.test/c.mp4'])
    const lists = events.filter((e) => e.name === 'view_item_list').map((e) => [e.context.video_id, e.context.video_index])
    expect(lists).toEqual([
      ['influencer', 0],
      ['spray', 1],
    ])

    // Two blocks further down, the first one lets its stream go.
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
  /** The index of every video that was asked to play, in order. */
  const asked = () => play.mock.contexts.map((v) => (v as HTMLVideoElement).dataset.index)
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

  it('a product on offer shows the price before, struck, and «Salg»', async () => {
    getByIds.mockResolvedValue([{ ...products[0], price: { amount: 400, currency_code: 'NOK', compare_at: 524 } }, products[1], products[2]])
    const el = await mountReel()
    const [first, second] = cards(el)
    expect(first!.querySelector('.p')!.classList.contains('reduced')).toBe(true)
    expect(first!.querySelector('.was')!.textContent).toContain('524')
    expect(first!.querySelector('.sale')!.textContent).toBe('Salg')
    expect(second!.querySelector('.was')).toBeNull()
    expect(second!.querySelector('.sale')).toBeNull()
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

describe('vio-reel — «Fri frakt» on the cards', () => {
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
    expect(free(el)).toEqual(['Fri frakt', null])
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
    expect(free(el)).toEqual(['Fri frakt', null])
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
    expect(free(el)).toEqual(['Fri frakt', 'Fri frakt'])
    unmountAll()
    campaign.mockReturnValue({ shippingId: 'r59', name: '', countries: ['SE'] })
    const other = await mountReel({ noAutoplay: true })
    await onScreen(other)
    expect(free(other)).toEqual(['Fri frakt', null])
  })

  it('a pick-up at 0 is not a free delivery', async () => {
    ratesByIds.mockResolvedValue(new Map<number, unknown>([[416052, [rate(0, { name: 'Hent selv' }), rate(79)]], [416053, [rate(0)]]]))
    const el = await mountReel({ noAutoplay: true })
    await onScreen(el)
    expect(free(el)).toEqual([null, 'Fri frakt'])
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
    ;(none as unknown as { freeShippingLabel: string }).freeShippingLabel = 'Fri frakt'
    for (let i = 0; i < 4; i++) await settle(none)
    expect(ratesByIds).toHaveBeenCalledTimes(1)
    expect(free(none)).toEqual(['Fri frakt', null])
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
   * wide, its cards 300 wide and 10 apart, 16 in from each end. Three cards
   * leave 562 to scroll; the second is at the start of the row at 310.
   */
  const row = (el: HTMLElement) => {
    const rail = root(el).querySelector('.rail') as HTMLElement
    const list = cards(el)
    list.forEach((card, i) => {
      Object.defineProperty(card, 'offsetLeft', { configurable: true, value: 16 + i * 310 })
      card.getBoundingClientRect = () => ({ width: 300 }) as DOMRect
    })
    let left = 0
    Object.defineProperty(rail, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => (left = v) })
    Object.defineProperty(rail, 'clientWidth', { configurable: true, value: 390 })
    Object.defineProperty(rail, 'scrollWidth', { configurable: true, value: 16 + list.length * 310 - 10 + 16 })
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
      readerScrolls(310)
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
    readerScrolls(310)
    // Not while it moves: only where it stops.
    expect(clock.at).toBe(0)
    await rest(el)
    expect(clock.at).toBe(4)
    expect(marked(el)).toEqual([false, true, false])

    // The far end of the row: the last card cannot get to the start, and it is the one the row stopped on.
    readerScrolls(562)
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
    // 230 is nearer the second card (310) than the first (0).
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
    readerScrolls(310)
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
    readerScrolls(562)
    await rest(el)
    expect(clock.at).toBe(0)
    // Meanwhile the video gets to the second product: its card is marked, and the row stays where the finger has it.
    await playsTo(4.5)
    expect(marked(el)).toEqual([false, true, false])
    expect(scrollTo).not.toHaveBeenCalled()
    expect(rail.scrollLeft).toBe(562)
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
    expect(scrollTo.mock.calls[0]![0]).toMatchObject({ left: 310 })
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
    readerScrolls(310)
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
    belowCards.forEach((card, i) => Object.defineProperty(card, 'offsetLeft', { configurable: true, value: 16 + i * 310 }))
    Object.defineProperty(below, 'scrollLeft', { configurable: true, value: 310 })
    Object.defineProperty(below, 'clientWidth', { configurable: true, value: 390 })
    Object.defineProperty(below, 'scrollWidth', { configurable: true, value: 952 })
    below.dispatchEvent(new Event('scroll'))
    await rest(el)
    expect(clock.at).toBe(0)
    // Its own row does.
    const { readerScrolls } = row(el)
    readerScrolls(310)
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

  it('the texts Vio says win over the page’s own; `{percent}` in the sale tag is the discount', async () => {
    onOffer()
    fetchMock.mockImplementation(answer(experience({ labels: { products: 'Shop the look', cue: 'Vises nå', sale: '−{percent} %', freeShipping: null } })))
    const el = await seen(await mountReel({ productsLabel: 'Kjøp', cueLabel: 'Nå', saleLabel: 'Tilbud' }))
    expect(root(el).querySelector('.label')!.textContent).toBe('Shop the look')
    expect(cards(el)[0]!.querySelector('.now')!.textContent!.trim()).toBe('Vises nå')
    // 524 → 400 is 23.7 % off.
    expect(cards(el)[0]!.querySelector('.sale')!.textContent).toBe('−24 %')
    expect(cards(el)[1]!.querySelector('.sale')).toBeNull()
  })

  it('what Vio does not say is the page’s: `sale-label` and the others, else Norwegian', async () => {
    onOffer()
    const el = await seen(await mountReel({ productsLabel: 'Kjøp', cueLabel: 'Nå', saleLabel: 'Tilbud' }))
    expect(root(el).querySelector('.label')!.textContent).toBe('Kjøp')
    expect(cards(el)[0]!.querySelector('.now')!.textContent!.trim()).toBe('Nå')
    expect(cards(el)[0]!.querySelector('.sale')!.textContent).toBe('Tilbud')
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
    expect(root(el).querySelector('.sale')).toBeNull()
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
    const el = await mountReel({ noAutoplay: true, freeShippingLabel: 'Fri frakt' })
    expect(await shown(el)).toEqual(['Gratis levering', null])
    expect(rates).toHaveBeenCalledTimes(1)
    resetConnection()
  })

  it('free delivery left empty in Vio: no card says it and no rates are asked', async () => {
    resetConnection()
    const rates = vi.fn().mockResolvedValue(new Map<number, unknown>())
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds, getShippingRatesByIds: rates } } } as any)
    fetchMock.mockImplementation(answer(experience({ labels: { freeShipping: '' } })))
    const el = await mountReel({ noAutoplay: true, freeShippingLabel: 'Fri frakt' })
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
