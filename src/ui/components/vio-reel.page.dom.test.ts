// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { resetExperiments } from '../../core/experiment.js'
import { resetCommerceShell } from '../commerce-shell.js'
import { resetConnection } from '../../core/connection.js'
import { resetReelPage } from './reel-page.js'
import { REEL_LEADER_WAIT_MS } from './vio-reel.js'

/**
 * Every `<vio-reel>` of a page is one player (Angelo, 2026-12-11): an article
 * places a tag for each reel, its own text between them. In the article each
 * tag is its own reel; covering the screen, whichever tag opens, it is one
 * player with the videos of every tag, in the page's order; the page's first
 * reel says how the player is (full screen, when it opens, the hints, the A/B
 * test); one video plays; a reel is asked for once; and every video is counted
 * as its own reel's, once.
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
  unobserve(el: Element): void {
    this.observed = this.observed.filter((o) => o !== el)
  }
  disconnected = false
  disconnect(): void {
    this.disconnected = true
  }
  show(ratio = 1): void {
    for (const target of this.observed) this.cb([{ target, isIntersecting: ratio > 0, intersectionRatio: ratio }])
  }
}

const WHEN_REACHED = { fullscreen: true, opens: 'view' }
const ON_LOAD = { fullscreen: true, opens: 'load' }
const OFF = { fullscreen: false, opens: 'load' }

const video = (id: string, n: number, productIds: number[]) => ({
  id,
  title: `Video ${id}`,
  media: { mediaId: n, provider: 'url', playbackUrl: `https://v.test/${id}.mp4`, dashUrl: null, posterUrl: `https://v.test/${id}.jpg`, durationSeconds: 12, width: 1080, height: 1920 },
  products: productIds.map((productId) => ({ productId, imageOverrideUrl: null, focal: null })),
  cues: [],
})

const VIDEOS: Record<number, unknown[]> = {
  7: [video('a1', 1, [416052, 416053]), video('a2', 2, [416056])],
  8: [video('b1', 3, [416057])],
  9: [video('c1', 4, [416052]), video('c2', 5, [])],
}

/** A published reel: 7 has two videos, 8 has one, 9 has two. They open when the reader gets to one, unless a test says otherwise. */
const reel = (id: number, over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  id,
  revision: id - 4,
  publishedAt: '2026-11-05T12:00:00.000Z',
  campaignId: 12,
  sponsorId: 1338,
  campaign: { id: 12, name: 'Faves Reels' },
  title: `Reel ${id}`,
  binding: { slot: null },
  theme: {},
  player: WHEN_REACHED,
  videos: VIDEOS[id] ?? [],
  ...over,
})

const product = (id: number, title: string) => ({ id, brand: 'Faves', title, price: { amount: 199, currency_code: 'NOK' }, images: [{ url: `https://cdn.test/${id}.jpg` }], variants: [], options: [] })
const products = [product(416052, 'Skin Restore'), product(416053, 'Hair spray'), product(416056, 'Texture spray'), product(416057, 'Bronzer')]

const events: Array<Record<string, any>> = []
const onAnalytics = (e: Event) => events.push((e as CustomEvent).detail)
let fetchMock: ReturnType<typeof vi.fn>
let getByIds: ReturnType<typeof vi.fn>
let ratesByIds: ReturnType<typeof vi.fn>
let storage: Storage
/** What Vio's service has published, by id — a reel it does not have is a 404. */
let published: Map<number, unknown>
/** The reels whose document is on its way until the test lets it arrive. */
let held: Map<number, Promise<void>>

const apiKey = 'test-surface-key'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The document of reel `id` does not arrive until the function this returns is called. */
function hold(id: number): () => void {
  let arrive!: () => void
  held.set(id, new Promise<void>((resolve) => (arrive = resolve)))
  return arrive
}

beforeEach(() => {
  events.length = 0
  storage = memoryStorage()
  vi.stubGlobal('localStorage', storage)
  resetExperiments()
  resetReelPage()
  resetConnection()
  FakeIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn().mockResolvedValue(undefined) })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  published = new Map<number, unknown>([
    [7, reel(7)],
    [8, reel(8)],
    [9, reel(9)],
  ])
  held = new Map()
  fetchMock = vi.fn().mockImplementation(async (url: unknown) => {
    const id = Number(/\/v2\/experiences\/(\d+)/.exec(String(url))?.[1])
    if (!id) return json({})
    await held.get(id)
    return published.has(id) ? json(published.get(id)) : json({ error: 'not_found' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  Vio.init({ apiKey, eventsBase: 'https://events.test' })
  getByIds = vi.fn().mockImplementation(async ({ product_ids }: { product_ids: number[] }) => products.filter((p) => product_ids.includes(p.id)))
  ratesByIds = vi.fn().mockResolvedValue(new Map<number, unknown>())
  vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds, getShippingRatesByIds: ratesByIds } } } as any)
  window.addEventListener('vio:analytics', onAnalytics)
  // The auto listeners (`select_item` from a card, `cta_click` from a tap) live in the started manager.
  Vio.analytics.start({ host: 'replit' })
})

afterEach(() => {
  Vio.analytics.stop()
  window.removeEventListener('vio:analytics', onAnalytics)
  resetCommerceShell()
  resetConnection()
  unmountAll()
  resetReelPage()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

type Reel = HTMLElement & { expanded: boolean; muted: boolean }

/** A tag for reel `id`, not on the page yet. */
function tagOf(id: number, props: Record<string, unknown> = {}): Reel {
  const tag = document.createElement('vio-reel') as Reel
  Object.assign(tag, { experienceId: id, ...props })
  return tag
}

const rest = async (tags: HTMLElement[], times = 3) => {
  for (let i = 0; i < times; i++) for (const tag of tags) await settle(tag)
}

/** An article: one tag per reel, the page's own text between them. All in the document before any of them loads. */
async function article(ids: number[], props: Record<string, unknown> = {}, each: Record<number, Record<string, unknown>> = {}): Promise<Reel[]> {
  const tags: Reel[] = []
  ids.forEach((id, n) => {
    const text = document.createElement('p')
    text.textContent = `About reel ${id}.`
    const tag = tagOf(id, { ...props, ...(each[n] ?? {}) })
    document.body.append(text, tag)
    tags.push(tag)
  })
  await rest(tags, 6)
  return tags
}

const root = (el: HTMLElement) => (el as unknown as { renderRoot: ShadowRoot }).renderRoot
const stage = (el: HTMLElement) => (root(el) as ShadowRoot).host as HTMLElement
const surface = (el: HTMLElement) => root(el).querySelector('.surface') as HTMLElement
const cards = (el: HTMLElement) => (Array.from(root(el).querySelectorAll('.card')) as HTMLElement[]).map((c) => c.dataset.product)
const position = (el: HTMLElement) => (root(el).querySelector('.pos')?.textContent ?? '').replace('Video ', '').trim()
const title = (el: HTMLElement) => root(el).querySelector('.title')?.textContent?.trim() ?? ''
const open = (el: HTMLElement) => (el as Reel).expanded === true && stage(el).parentNode === document.body
const button = (el: HTMLElement) => root(el).querySelector('.ctrl.expand') as HTMLButtonElement
const drawn = (el: HTMLElement) => !!root(el).querySelector('.surface video')
/** The video on screen in a tag: which one it is. */
const onScreen = (el: HTMLElement) => (root(el).querySelector('video[data-slot="active"]')?.getAttribute('poster') ?? '').replace('https://v.test/', '').replace('.jpg', '')
/** How much of something is on the page's screen, as every observer that watches it is told. */
const show = (el: Element, ratio: number) => FakeIntersectionObserver.instances.filter((o) => !o.disconnected && o.observed.includes(el)).forEach((o) => o.show(ratio))
const wait = async (tags: HTMLElement[], ms: number) => {
  await new Promise((r) => setTimeout(r, ms))
  await rest(tags)
}
/** The tag is the one playing (as its surface says). */
const playing = (el: HTMLElement) => surface(el)?.getAttribute('data-playing') === 'true'
const apiCalls = (id?: number) => fetchMock.mock.calls.filter(([url]) => String(url).includes(`/v2/experiences/${id ?? ''}`))
const named = (name: string) => events.filter((e) => e.name === name)
const slotOf = (el: HTMLElement) => (el as any).effectiveSlot as string
/** The tag's video says it plays, has frames and is at second `upTo`. */
const plays = (el: HTMLElement, upTo = 0) => {
  const v = root(el).querySelector('video[data-slot="active"]') as HTMLVideoElement
  // A video of the feed the reel had started in silence to have it ready still owes that start's `play`: nobody's.
  v.dispatchEvent(new Event('play'))
  v.dispatchEvent(new Event('play'))
  v.dispatchEvent(new Event('playing'))
  for (let t = 0; t <= upTo; t += 0.5) {
    Object.defineProperty(v, 'currentTime', { configurable: true, value: t })
    Object.defineProperty(v, 'duration', { configurable: true, value: 12 })
    v.dispatchEvent(new Event('timeupdate'))
  }
  return v
}
/** The reader goes one video on (or back) in the player, and the strip comes to rest. */
const go = async (el: HTMLElement, tags: HTMLElement[], to: 'next' | 'prev' = 'next') => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  ;(root(el).querySelector(`.ctrl.${to}`) as HTMLButtonElement).click()
  await vi.advanceTimersByTimeAsync(600)
  vi.useRealTimers()
  await rest(tags)
}
/** A second passes with `el` on the page's screen: long enough to count as seen. */
const seen = (el: Element) => {
  vi.useFakeTimers()
  show(el, 1)
  vi.advanceTimersByTime(1_100)
  vi.useRealTimers()
}

const split = (id: string) => ({
  id,
  variants: [
    { id: 'a', weight: 50, player: ON_LOAD },
    { id: 'b', weight: 50, player: OFF },
  ],
})

describe('vio-reel on a page — in the article each tag is its own reel', () => {
  it('shows its reel’s videos, with their products, and goes through its own only', async () => {
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    expect(onScreen(seven)).toBe('a1')
    expect(onScreen(eight)).toBe('b1')
    expect(cards(seven)).toEqual(['416052', '416053'])
    expect(cards(eight)).toEqual(['416057'])
    // Two videos: «1/2» and the arrows. One: neither.
    expect(position(seven)).toBe('1/2')
    expect(position(eight)).toBe('')
    expect(root(eight).querySelector('.nav')).toBeNull()
    await go(seven, tags)
    expect(position(seven)).toBe('2/2')
    expect(onScreen(seven)).toBe('a2')
    // Past its last one comes its first: the other reel's video is not in the article's tag.
    await go(seven, tags)
    expect(position(seven)).toBe('1/2')
    expect(onScreen(seven)).toBe('a1')
    expect(tags.map(open)).toEqual([false, false])
  })
})

describe('vio-reel on a page — covering the screen it is one player with every reel of the page', () => {
  it('from the first tag: its videos, then the next reel’s — each with its own name and products — and round to the first', async () => {
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    button(seven).click()
    await rest(tags)
    expect(tags.map(open)).toEqual([true, false])
    expect(position(seven)).toBe('1/3')
    await go(seven, tags)
    expect([position(seven), onScreen(seven)]).toEqual(['2/3', 'a2'])
    expect(cards(seven)).toEqual(['416056'])
    await go(seven, tags)
    expect([position(seven), onScreen(seven)]).toEqual(['3/3', 'b1'])
    expect(title(seven)).toBe('Video b1')
    expect(cards(seven)).toEqual(['416057'])
    await go(seven, tags)
    expect([position(seven), onScreen(seven)]).toEqual(['1/3', 'a1'])
    // And back from the first is the page's last.
    await go(seven, tags, 'prev')
    expect([position(seven), onScreen(seven)]).toEqual(['3/3', 'b1'])
    // One view over the page; the other tag is as it was in the article.
    expect(document.querySelectorAll('body > [data-vio-reel-stage][data-expanded]')).toHaveLength(1)
    expect(onScreen(eight)).toBe('b1')
    expect(open(eight)).toBe(false)
  })

  it('from the second tag: it starts at that tag’s video, in its place among the page’s; closed, the tag is its own reel again', async () => {
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    button(eight).click()
    await rest(tags)
    expect(tags.map(open)).toEqual([false, true])
    expect([position(eight), onScreen(eight)]).toEqual(['3/3', 'b1'])
    await go(eight, tags)
    expect([position(eight), onScreen(eight)]).toEqual(['1/3', 'a1'])
    expect(title(eight)).toBe('Video a1')
    expect(cards(eight)).toEqual(['416052', '416053'])

    // Closed on the other reel's video: in the article the tag shows its own, with nothing to go to another with.
    button(eight).click()
    await rest(tags)
    expect(open(eight)).toBe(false)
    expect(stage(eight).parentNode).toBe(eight.shadowRoot)
    expect(onScreen(eight)).toBe('b1')
    expect(root(eight).querySelectorAll('video')).toHaveLength(1)
    expect(cards(eight)).toEqual(['416057'])
    expect(position(eight)).toBe('')
    // The first tag never moved.
    expect([position(seven), onScreen(seven)]).toEqual(['1/2', 'a1'])
    // Opened again it starts at its own video, not where the reader left the player.
    button(eight).click()
    await rest(tags)
    expect([position(eight), onScreen(eight)]).toEqual(['3/3', 'b1'])
  })

  it('a tag closed on another video of its own reel stays on it', async () => {
    const tags = await article([8, 7])
    const seven = tags[1]!
    button(seven).click()
    await rest(tags)
    expect([position(seven), onScreen(seven)]).toEqual(['2/3', 'a1'])
    await go(seven, tags)
    expect(onScreen(seven)).toBe('a2')
    button(seven).click()
    await rest(tags)
    expect([position(seven), onScreen(seven)]).toEqual(['2/2', 'a2'])
  })

  it('the same reel placed twice is in the player once; three tags, two reels: three videos', async () => {
    const twice = await article([7, 7])
    button(twice[1]!).click()
    await rest(twice)
    expect(position(twice[1]!)).toBe('1/2')
    button(twice[1]!).click()
    await rest(twice)
    for (const tag of twice) tag.remove()

    const tags = await article([7, 8, 7])
    button(tags[2]!).click()
    await rest(tags)
    expect([position(tags[2]!), onScreen(tags[2]!)]).toEqual(['1/3', 'a1'])
    await go(tags[2]!, tags, 'prev')
    expect([position(tags[2]!), onScreen(tags[2]!)]).toEqual(['3/3', 'b1'])
  })

  it('opening does not wait for every reel: one that arrives while the player is open takes its place, and the reader stays on their video', async () => {
    const arrive = hold(9)
    const tags = await article([7, 9, 8])
    const [seven, nine] = tags as [Reel, Reel, Reel]
    expect(drawn(nine)).toBe(false)
    button(seven).click()
    await rest(tags)
    expect(position(seven)).toBe('1/3')
    await go(seven, tags)
    expect([position(seven), onScreen(seven)]).toEqual(['2/3', 'a2'])
    const playingNow = root(seven).querySelector('video[data-slot="active"]')

    arrive()
    await rest(tags, 6)
    expect(drawn(nine)).toBe(true)
    // Same video, same element; the count says there are more now, and where the reader is among them.
    expect([position(seven), onScreen(seven)]).toEqual(['2/5', 'a2'])
    expect(root(seven).querySelector('video[data-slot="active"]')).toBe(playingNow)
    await go(seven, tags)
    expect([position(seven), onScreen(seven)]).toEqual(['3/5', 'c1'])
    await go(seven, tags)
    await go(seven, tags)
    expect([position(seven), onScreen(seven)]).toEqual(['5/5', 'b1'])
  })

  it('a tag the page takes away leaves the player; one with no reel, or an editor’s preview, was never in it', async () => {
    published.delete(9)
    const tags = await article([7, 9, 8])
    const preview = tagOf(8, { preview: true })
    document.body.append(preview)
    await rest([...tags, preview], 6)
    expect(drawn(tags[1]!)).toBe(false)
    button(tags[0]!).click()
    await rest(tags)
    expect(position(tags[0]!)).toBe('1/3')
    tags[2]!.remove()
    await rest(tags)
    expect(position(tags[0]!)).toBe('1/2')
    // The preview is its own reel, opened or not.
    button(tags[0]!).click()
    await rest(tags)
    preview.expanded = true
    await rest([preview])
    expect(position(preview)).toBe('')
  })
})

describe('vio-reel on a page — the page’s settings are its first reel’s', () => {
  it('whether there is a full screen, when it opens and the hints: the first reel’s, for every tag', async () => {
    published.set(7, reel(7, { player: { fullscreen: true, opens: 'view', hints: false } }))
    published.set(8, reel(8, { player: OFF }))
    const tags = await article([7, 8])
    for (const tag of tags) expect((tag as any).doc.player).toEqual({ fullscreen: true, opens: 'view', hints: false })
    // The second reel says «in the article»: on this page it has the button, and the player opens from it.
    expect(button(tags[1]!)).not.toBeNull()
    button(tags[1]!).click()
    await rest(tags)
    expect([open(tags[1]!), position(tags[1]!)]).toEqual([true, '3/3'])
  })

  it('a first reel Vio keeps in the article keeps every reel there: no button, and nothing opens one', async () => {
    published.set(7, reel(7, { player: OFF }))
    published.set(8, reel(8, { player: ON_LOAD }))
    const tags = await article([7, 8])
    expect(tags.map(open)).toEqual([false, false])
    for (const tag of tags) expect(button(tag)).toBeNull()
    // The first reel's videos one below the other, as a reel alone in the article has them.
    expect(root(tags[0]!).querySelectorAll('.surface')).toHaveLength(2)
    tags[1]!.expanded = true
    await rest(tags)
    expect(open(tags[1]!)).toBe(false)
  })

  it('its A/B test is the page’s: one half and one exposure; the other reels’ own tests are not read, and what they report says the page’s', async () => {
    published.set(7, reel(7, { experiment: split('seven-test') }))
    published.set(8, reel(8, { player: OFF, experiment: split('eight-test') }))
    vi.spyOn(Math, 'random').mockReturnValue(0.2)
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    for (const tag of tags) expect((tag as any).doc.player).toEqual(ON_LOAD)
    expect(named('experiment_exposure')).toHaveLength(1)
    expect(named('experiment_exposure')[0]!.context).toMatchObject({ experiment_id: 'seven-test', variant_id: 'a', experience_id: 7, experience_revision: 3 })
    expect(storage.getItem('vio.ab.seven-test')).toBe('a')
    expect(storage.getItem('vio.ab.eight-test')).toBeNull()
    // Half A opens on load: the first tag, once.
    expect(tags.map(open)).toEqual([true, false])
    button(seven).click()
    await rest(tags)
    // The second reel plays in the article: its own reel and revision, the page's test.
    show(eight, 1)
    await rest(tags)
    plays(eight, 1)
    const start = named('video_start').find((e) => e.context.video_id === 'b1')!
    expect(start.context).toMatchObject({ experience_id: 8, experience_revision: 4, video_index: 0, experiment_id: 'seven-test', variant_id: 'a' })
    expect(events.some((e) => e.context?.experiment_id === 'eight-test')).toBe(false)
  })

  it('the other half, as told by the first reel: every reel stays in the article', async () => {
    published.set(7, reel(7, { experiment: split('seven-test') }))
    vi.spyOn(Math, 'random').mockReturnValue(0.8)
    const tags = await article([7, 8])
    for (const tag of tags) {
      expect((tag as any).doc.player).toEqual(OFF)
      expect(button(tag)).toBeNull()
    }
    expect(tags.map(open)).toEqual([false, false])
    expect(named('experiment_exposure').map((e) => [e.context.experience_id, e.context.variant_id])).toEqual([[7, 'b']])
  })

  it('a reel whose document arrives before the first reel’s waits for it: nothing of it is drawn, opened or reported until then', async () => {
    const arrive = hold(7)
    published.set(7, reel(7, { player: WHEN_REACHED }))
    published.set(8, reel(8, { player: ON_LOAD, experiment: split('eight-test') }))
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    expect((eight as any).status).toBe('loading')
    expect(drawn(eight)).toBe(false)
    expect(open(eight)).toBe(false)
    expect(events.filter((e) => e.context?.experience_id === 8)).toEqual([])

    arrive()
    await rest(tags, 6)
    expect(drawn(seven)).toBe(true)
    expect(drawn(eight)).toBe(true)
    // The first reel opens when the reader gets to it: the second one, which said «on load», did not open.
    for (const tag of tags) expect((tag as any).doc.player).toEqual(WHEN_REACHED)
    expect(tags.map(open)).toEqual([false, false])
    expect(named('experiment_exposure')).toEqual([])
  })

  it('a first tag with nothing to show leaves it to the next one', async () => {
    published.delete(9)
    published.set(8, reel(8, { experiment: split('eight-test') }))
    published.set(7, reel(7, { player: OFF }))
    vi.spyOn(Math, 'random').mockReturnValue(0.2)
    const tags = await article([9, 8, 7])
    expect(drawn(tags[0]!)).toBe(false)
    expect(named('experiment_exposure').map((e) => [e.context.experience_id, e.context.experiment_id, e.context.variant_id])).toEqual([[8, 'eight-test', 'a']])
    for (const tag of tags.slice(1)) expect((tag as any).doc.player).toEqual(ON_LOAD)
    // It opens on load, at its own video — the first of the page's player.
    expect(tags.map(open)).toEqual([false, true, false])
    expect(position(tags[1]!)).toBe('1/3')
  })

  it('a first tag that never answers does not hold the page: the next one goes on without it, and stays the one that decides', async () => {
    hold(7)
    published.set(8, reel(8, { player: OFF }))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const seven = tagOf(7)
    const eight = tagOf(8)
    document.body.append(seven, eight)
    await vi.advanceTimersByTimeAsync(REEL_LEADER_WAIT_MS - 100)
    expect((eight as any).status).toBe('loading')
    await vi.advanceTimersByTimeAsync(200)
    expect((eight as any).status).toBe('ready')
    expect((eight as any).doc.player).toEqual(OFF)
  })

  it('once decided it does not change: a reel placed above the first one later takes the page’s settings', async () => {
    published.set(9, reel(9, { player: OFF }))
    const tags = await article([7, 8])
    const nine = tagOf(9)
    document.body.insertBefore(nine, tags[0]!)
    await rest([nine, ...tags], 6)
    expect((nine as any).doc.player).toEqual(WHEN_REACHED)
    expect(button(nine)).not.toBeNull()
    // And it is the first of the player now.
    button(tags[0]!).click()
    await rest([nine, ...tags])
    expect([position(tags[0]!), onScreen(tags[0]!)]).toEqual(['3/5', 'a1'])
  })
})

describe('vio-reel on a page — the player opens by itself once for the page', () => {
  it('`load`: the first tag of the document opens, with every reel in it; closed, no other one opens', async () => {
    published.set(7, reel(7, { player: ON_LOAD }))
    const heard: boolean[] = []
    const hear = (e: Event) => heard.push((e as CustomEvent).detail.expanded)
    document.addEventListener('vio:reel-expanded', hear)
    const tags = await article([7, 8])
    document.removeEventListener('vio:reel-expanded', hear)
    expect(tags.map(open)).toEqual([true, false])
    expect(heard).toEqual([true])
    expect(position(tags[0]!)).toBe('1/3')
    expect(document.querySelectorAll('body > [data-vio-reel-stage][data-expanded]')).toHaveLength(1)

    button(tags[0]!).click()
    await rest(tags)
    show(tags[1]!, 1)
    await wait(tags, 450)
    expect(tags.map(open)).toEqual([false, false])
    // One that mounts now does not either.
    const late = tagOf(9)
    document.body.append(late)
    await wait([late], 50)
    expect(open(late)).toBe(false)
    // Their buttons open the player, each at its own video.
    button(tags[1]!).click()
    await rest([...tags, late])
    expect([open(tags[1]!), position(tags[1]!)]).toEqual([true, '3/5'])
  })

  it('`load`: a first tag that starts nothing by itself (`no-autoplay`) leaves it to the next, which opens at its own video', async () => {
    published.set(7, reel(7, { player: ON_LOAD }))
    const tags = await article([7, 8], {}, { 0: { noAutoplay: true } })
    expect(tags.map(open)).toEqual([false, true])
    expect([position(tags[1]!), onScreen(tags[1]!)]).toEqual(['3/3', 'b1'])
  })

  it('`view`: the first tag the reader gets to opens, at its video; after it is closed no other one does', async () => {
    const tags = await article([7, 8])
    await wait(tags, 400)
    expect(tags.map(open)).toEqual([false, false])
    // The reader lands on the second.
    show(tags[1]!, 1)
    await wait(tags, 450)
    expect(tags.map(open)).toEqual([false, true])
    expect(position(tags[1]!)).toBe('3/3')
    button(tags[1]!).click()
    await rest(tags)
    // Up to the first, at rest on it: it stays in the article.
    show(tags[1]!, 0)
    show(tags[0]!, 1)
    await wait(tags, 450)
    expect(tags.map(open)).toEqual([false, false])
  })

  it('`view`: two tags at rest on screen at once — one opens', async () => {
    const tags = await article([7, 8])
    show(tags[0]!, 0.7)
    show(tags[1]!, 0.7)
    await wait(tags, 450)
    expect(tags.filter(open)).toHaveLength(1)
  })

  it('a reader who opened the player themselves is not shown it opening again', async () => {
    const tags = await article([7, 8])
    button(tags[0]!).click()
    await rest(tags)
    button(tags[0]!).click()
    await rest(tags)
    show(tags[0]!, 0)
    show(tags[1]!, 1)
    await wait(tags, 450)
    expect(tags.map(open)).toEqual([false, false])
  })
})

describe('vio-reel on a page — a reel is asked for once', () => {
  it('three tags, two reels: one request per reel for its document, its products and their shipping', async () => {
    const tags = await article([7, 8, 7])
    expect(apiCalls(7)).toHaveLength(1)
    expect(apiCalls(8)).toHaveLength(1)
    expect(getByIds).toHaveBeenCalledTimes(2)
    expect(getByIds).toHaveBeenCalledWith({ product_ids: [416052, 416053, 416056], currency: 'NOK', image_size: 'large' })
    expect(getByIds).toHaveBeenCalledWith({ product_ids: [416057], currency: 'NOK', image_size: 'large' })
    for (const tag of tags) expect(drawn(tag)).toBe(true)
    expect(cards(tags[2]!)).toEqual(['416052', '416053'])
    // The reader gets near each of them, and each has its first frame: the rates are asked for once per reel.
    for (const tag of tags) {
      show(tag, 1)
      await rest(tags)
      root(tag).querySelector('video')!.dispatchEvent(new Event('loadeddata'))
      await rest(tags)
    }
    expect(ratesByIds).toHaveBeenCalledTimes(2)
  })

  it('a tag that mounts later for a reel the page has asks for nothing', async () => {
    const tags = await article([7, 8])
    const late = tagOf(8)
    document.body.append(late)
    await rest([...tags, late], 6)
    expect(cards(late)).toEqual(['416057'])
    expect(apiCalls()).toHaveLength(2)
    expect(getByIds).toHaveBeenCalledTimes(2)
  })

  it('the next page view asks again', async () => {
    const tags = await article([7])
    for (const tag of tags) tag.remove()
    await article([7])
    expect(apiCalls(7)).toHaveLength(2)
  })
})

describe('vio-reel on a page — one video plays at a time', () => {
  it('the tag the reader sees most of plays; the others rest, and take over as the page scrolls to them', async () => {
    const tags = await article([7, 8, 9])
    const [seven, eight, nine] = tags as [Reel, Reel, Reel]
    // Before the page says where they are, nothing plays.
    expect(tags.map(playing)).toEqual([false, false, false])
    show(seven, 1)
    show(eight, 0.3)
    show(nine, 0)
    await rest(tags)
    expect(tags.map(playing)).toEqual([true, false, false])

    // Both in view enough to play: the one that plays keeps its turn…
    show(seven, 0.7)
    show(eight, 0.7)
    await rest(tags)
    expect(tags.map(playing)).toEqual([true, false, false])
    // …until the other shows clearly more.
    show(seven, 0.6)
    show(eight, 0.9)
    await rest(tags)
    expect(tags.map(playing)).toEqual([false, true, false])
    expect((root(seven).querySelector('video') as HTMLVideoElement).pause).toHaveBeenCalled()

    // Out of view, all of them: nothing plays.
    show(seven, 0)
    show(eight, 0.2)
    await rest(tags)
    expect(tags.map(playing)).toEqual([false, false, false])
    show(nine, 1)
    await rest(tags)
    expect(tags.map(playing)).toEqual([false, false, true])
  })

  it('the player that covers the screen is the one that plays: the tags behind it rest, and play again when it is closed', async () => {
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    show(seven, 1)
    show(eight, 0.2)
    await rest(tags)
    expect(tags.map(playing)).toEqual([true, false])
    button(eight).click()
    await rest(tags)
    expect(open(eight)).toBe(true)
    expect(tags.map(playing)).toEqual([false, true])
    button(eight).click()
    await rest(tags)
    // Back in the article: the tag that is in view plays again.
    expect(tags.map(playing)).toEqual([true, false])
  })

  it('a tap on a tag that rests makes it the one that plays', async () => {
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    show(seven, 0.8)
    show(eight, 0.7)
    await rest(tags)
    expect(tags.map(playing)).toEqual([true, false])
    ;(root(eight).querySelector('.tap') as HTMLButtonElement).click()
    await rest(tags)
    expect(tags.map(playing)).toEqual([false, true])
  })

  it('the sound the reader turned on is the page’s: the reel that plays next has it, and so has one that arrives later', async () => {
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    show(seven, 1)
    show(eight, 0)
    await rest(tags)
    expect((root(seven).querySelector('video') as HTMLVideoElement).muted).toBe(true)
    ;(root(seven).querySelector('.ctrl.sound') as HTMLButtonElement).click()
    await rest(tags)
    expect((root(seven).querySelector('video') as HTMLVideoElement).muted).toBe(false)
    // The second tag says the same on its button, and rests.
    expect(root(eight).querySelector('.ctrl.sound')!.getAttribute('aria-pressed')).toBe('true')
    expect(tags.map(playing)).toEqual([true, false])
    // The page scrolls to it: it plays, with the sound; the first one does not.
    show(seven, 0)
    show(eight, 1)
    await rest(tags)
    expect(tags.map(playing)).toEqual([false, true])
    expect((root(eight).querySelector('video') as HTMLVideoElement).muted).toBe(false)
    const late = tagOf(9)
    document.body.append(late)
    await rest([...tags, late], 6)
    expect(root(late).querySelector('.ctrl.sound')!.getAttribute('aria-pressed')).toBe('true')
    // Off again, from any of them, is off for all.
    ;(root(eight).querySelector('.ctrl.sound') as HTMLButtonElement).click()
    await rest([...tags, late])
    for (const tag of [...tags, late]) expect(root(tag).querySelector('.ctrl.sound')!.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('vio-reel on a page — every video is counted as its own reel’s, once', () => {
  it('a video seen in another tag’s player says its own reel, revision, place and tag; started there, it does not start again in its own tag', async () => {
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    expect(tags.map(slotOf)).toEqual(['reel-1', 'reel-2'])
    button(seven).click()
    await rest(tags)
    plays(seven, 1)
    await go(seven, tags)
    plays(seven, 1)
    await go(seven, tags)
    expect(onScreen(seven)).toBe('b1')
    plays(seven, 3)
    const said = (name: string) => named(name).map((e) => [e.context.experience_id, e.context.experience_revision, e.context.video_id, e.context.video_index, e.context.location_id])
    expect(said('video_start')).toEqual([
      [7, 3, 'a1', 0, 'reel-1'],
      [7, 3, 'a2', 1, 'reel-1'],
      [8, 4, 'b1', 0, 'reel-2'],
    ])
    // One list of products per video for the page, as the reel that has them.
    expect(said('view_item_list')).toEqual([
      [7, 3, 'a1', 0, 'reel-1'],
      [7, 3, 'a2', 1, 'reel-1'],
      [8, 4, 'b1', 0, 'reel-2'],
    ])
    expect(named('view_item_list')[2]!.commerce.items.map((i: any) => i.product_id)).toEqual(['416057'])

    // Closed; the page scrolls to the second tag, which plays the video the player already started.
    button(seven).click()
    await rest(tags)
    show(seven, 0)
    show(eight, 1)
    await rest(tags)
    plays(eight, 5)
    ;(root(eight).querySelector('video') as HTMLVideoElement).dispatchEvent(new Event('pause'))
    expect(named('video_start')).toHaveLength(3)
    expect(named('view_item_list')).toHaveLength(3)
    // Everything said of it, wherever it played, is under its own reel and its own tag.
    const ofB1 = events.filter((e) => e.context?.video_id === 'b1')
    expect(ofB1.length).toBeGreaterThan(2)
    for (const e of ofB1) expect(e.context).toMatchObject({ experience_id: 8, experience_revision: 4, video_index: 0, location_id: 'reel-2' })
    // And nothing of the first reel says the second's, nor the other way round.
    for (const e of events.filter((e) => /^video_/.test(e.name))) expect(e.context.experience_id).toBe(e.context.video_id.startsWith('a') ? 7 : 8)
  })

  it('a product opened from another reel’s video in the player names that reel, its video and its tag', async () => {
    const tags = await article([7, 8])
    const [seven] = tags as [Reel, Reel]
    button(seven).click()
    await rest(tags)
    await go(seven, tags, 'prev')
    expect(onScreen(seven)).toBe('b1')
    const heard: any[] = []
    document.addEventListener('vio:product-click', (e) => heard.push((e as CustomEvent).detail), { once: true })
    ;(root(seven).querySelector('.card') as HTMLElement).click()
    await rest(tags)
    expect(heard[0]).toMatchObject({ productId: '416057', experienceId: 8, videoId: 'b1', videoIndex: 0, revision: 4 })
    const tapped = named('cta_click').filter((e) => e.context.cta === 'reel_product')
    expect(tapped.length).toBeGreaterThan(0)
    for (const tap of tapped) expect(tap.context).toMatchObject({ experience_id: 8, video_id: 'b1', video_index: 0, location_id: 'reel-2' })
  })

  it('each reel is seen once, wherever it is seen first: in its own place, or as the video on screen in another tag’s player', async () => {
    published.set(7, reel(7, { player: ON_LOAD }))
    const tags = await article([7, 8])
    const [seven, eight] = tags as [Reel, Reel]
    // The player opened by itself over the top of the article: the reader never scrolled to either tag.
    expect(open(seven)).toBe(true)
    seen(surface(seven))
    expect(named('component_impression').map((e) => [e.context.experience_id, e.context.location_id])).toEqual([[7, 'reel-1']])
    // On to the second reel's video, and a second on it.
    await go(seven, tags)
    await go(seven, tags)
    expect(onScreen(seven)).toBe('b1')
    seen(surface(seven))
    const impressions = () => named('component_impression').map((e) => [e.context.experience_id, e.context.experience_revision, e.context.location_id])
    expect(impressions()).toEqual([
      [7, 3, 'reel-1'],
      [8, 4, 'reel-2'],
    ])
    expect(named('component_impression')[1]!.commerce.items.map((i: any) => i.product_id)).toEqual(['416057'])
    // Closed, and the reader scrolls to the second tag: seen already.
    button(seven).click()
    await rest(tags)
    seen(eight)
    expect(impressions()).toHaveLength(2)
  })

  it('a reader who leaves another reel’s video before a second has not seen that reel', async () => {
    const tags = await article([7, 8])
    const [seven] = tags as [Reel, Reel]
    button(seven).click()
    await rest(tags)
    await go(seven, tags, 'prev')
    expect(onScreen(seven)).toBe('b1')
    vi.useFakeTimers()
    show(surface(seven), 1)
    vi.advanceTimersByTime(400)
    vi.useRealTimers()
    await go(seven, tags)
    vi.useFakeTimers()
    vi.advanceTimersByTime(1_500)
    vi.useRealTimers()
    expect(named('component_impression').filter((e) => e.context.experience_id === 8)).toEqual([])
  })

  it('an editor’s preview is not one of the page’s reels: it decides nothing, reports nothing and shares no count', async () => {
    published.set(8, reel(8, { player: OFF }))
    const preview = tagOf(8, { preview: true })
    document.body.append(preview)
    const tags = await article([7])
    await rest([preview, ...tags], 6)
    // The reel after it has its own settings.
    expect((tags[0] as any).doc.player).toEqual(WHEN_REACHED)
    show(preview, 1)
    await rest([preview, ...tags])
    plays(preview, 3)
    expect(events.filter((e) => e.context?.experience_id === 8)).toEqual([])
  })
})
