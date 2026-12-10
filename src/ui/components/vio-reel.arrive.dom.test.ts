// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { resetCommerceShell } from '../commerce-shell.js'
import { resetWarmPhotos, warmedPhotos } from './reel-arrive.js'

/**
 * `<vio-reel>`: what sits around the video arrives with it (Angelo,
 * 2026-12-10: «los vídeos cargan bien, pero como que lo demás tarda … que sea
 * más smooth, y un fade in»). One rule per test:
 *   · the cards start from the products the page already has;
 *   · the photos the reader is about to see are asked for ahead — once the
 *     video on screen has frames, never before, never for a reader who saves
 *     data;
 *   · a card's photo never stands in for another's;
 *   · the bar keeps its room, so the cards never move for it;
 *   · the parts come in anew when another video takes the place;
 *   · a video without a frame of its own comes in through its poster;
 *   · none of it sends an event or changes one.
 * Its own file, with its own small fixture: the reel's main test file is not touched.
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
  disconnect(): void {}
  show(ratio = 1): void {
    for (const target of this.observed) this.cb([{ target, isIntersecting: ratio > 0, intersectionRatio: ratio }])
  }
}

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

const media = (id: number, name: string, poster: string | null) => ({
  mediaId: id,
  provider: 'url',
  playbackUrl: `https://v.test/${name}.mp4`,
  dashUrl: null,
  posterUrl: poster,
  durationSeconds: 12,
  width: 1080,
  height: 1920,
})
const ref = (productId: number, imageOverrideUrl: string | null = null) => ({ productId, imageOverrideUrl, focal: null })

/** Three videos; the first has more cards than the row shows at once, the last has no poster. */
const experience = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  id: 7,
  revision: 3,
  publishedAt: '2026-12-10T12:00:00.000Z',
  campaignId: 12,
  sponsorId: 1338,
  campaign: { id: 12, name: 'Faves desember' },
  title: 'Desemberfavoritter',
  binding: { slot: null },
  theme: {},
  brand: { name: 'Vendela Kirsebom', logoUrl: 'https://cdn.test/vk.png' },
  player: { fullscreen: true, opens: 'view' },
  videos: [
    { id: 'mascara', title: 'Mascara', media: media(1, 'a', 'https://v.test/a.jpg'), products: [ref(1), ref(2), ref(3)], cues: [] },
    { id: 'bronzer', title: 'Bronzer', media: media(2, 'b', 'https://v.test/b.jpg'), products: [ref(4), ref(5, 'https://cdn.test/override-5.jpg')], cues: [] },
    { id: 'lips', title: 'Lepper', media: media(3, 'c', null), products: [ref(6)], cues: [] },
  ],
  ...over,
})

const product = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  brand: 'Faves',
  title: `Product ${id}`,
  price: { amount: 100 + id, currency_code: 'NOK' },
  images: [{ url: `https://cdn.test/${id}.jpg` }],
  variants: [],
  options: [],
  ...over,
})
const products = [1, 2, 3, 4, 5, 6].map((id) => product(id))

const events: Array<Record<string, any>> = []
const onAnalytics = (e: Event) => events.push((e as CustomEvent).detail)
let fetchMock: ReturnType<typeof vi.fn>
let getByIds: ReturnType<typeof vi.fn>
let play: ReturnType<typeof vi.fn>
let pageProducts: ReturnType<typeof vi.fn>

function answer(body: unknown) {
  return (url: unknown) =>
    Promise.resolve(
      String(url).includes('/v2/experiences/')
        ? new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
        : new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }),
    )
}

beforeEach(() => {
  events.length = 0
  resetWarmPhotos()
  vi.stubGlobal('localStorage', memoryStorage())
  FakeIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  play = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: play })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  fetchMock = vi.fn().mockImplementation(answer(experience()))
  vi.stubGlobal('fetch', fetchMock)
  Vio.init({ apiKey: 'test-surface-key', eventsBase: 'https://events.test' })
  getByIds = vi.fn().mockResolvedValue(products)
  vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds } } } as any)
  // The page has loaded nothing of the brand's channel, unless a test says it has.
  pageProducts = vi.fn().mockReturnValue([])
  vi.spyOn(Vio, 'channelProducts').mockImplementation(pageProducts as any)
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

const root = (el: HTMLElement) => (el as unknown as { renderRoot: ShadowRoot }).renderRoot
const cards = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.card')) as HTMLElement[]
const photos = (el: HTMLElement) => cards(el).map((c) => c.querySelector('.img img')?.getAttribute('src') ?? null)
const surface = (el: HTMLElement) => root(el).querySelector('.surface') as HTMLElement
const video = (el: HTMLElement, index: number) => root(el).querySelector(`video[data-index="${index}"]`) as HTMLVideoElement
const veil = (el: HTMLElement) => root(el).querySelector('.veil') as HTMLImageElement | null
const position = (el: HTMLElement) => (root(el).querySelector('.pos')?.textContent ?? '').replace('Video ', '').trim()

async function calm(el: HTMLElement, turns = 3) {
  for (let i = 0; i < turns; i++) await settle(el)
  return el
}
async function mountReel(props: Record<string, unknown> = {}, doc: unknown = experience()) {
  fetchMock.mockImplementation(answer(doc))
  const el = await mount<HTMLElement>('vio-reel', { experienceId: 7, ...props } as any)
  return calm(el, 5)
}
/** The reel covering the screen: the feed. */
const feed = (props: Record<string, unknown> = {}, doc: unknown = experience()) => mountReel({ expanded: true, ...props }, doc)
/** The video on screen has its first frame (jsdom's says nothing by itself). */
const frames = async (el: HTMLElement, index = 0) => {
  video(el, index).dispatchEvent(new Event('loadeddata'))
  return calm(el)
}
const playing = async (el: HTMLElement, index = 0) => {
  video(el, index).dispatchEvent(new Event('play'))
  video(el, index).dispatchEvent(new Event('playing'))
  return calm(el)
}
/** The reader goes on to the next video; the strip comes to rest on it. */
const next = async (el: HTMLElement) => {
  ;(root(el).querySelector('.ctrl.next') as HTMLButtonElement).click()
  await new Promise((r) => setTimeout(r, 400))
  return calm(el)
}
/** No video starts by itself: it has frames and plays when the test says so (as on a slow connection). */
const still = () => play.mockReturnValue(new Promise(() => {}))
const sorted = (list: string[]) => [...list].sort()
/** Every video of the page says it already has frames (a neighbour readied ahead) — until undone. */
const framesEverywhere = () => {
  const own = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'readyState')!
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 })
  return () => Object.defineProperty(HTMLMediaElement.prototype, 'readyState', own)
}

describe('vio-reel — the cards start from the products the page already has (Angelo, 2026-12-10)', () => {
  it('with the article’s own cards already loaded, the reel’s cards are drawn with their product at once; its own answer takes their place', async () => {
    pageProducts.mockReturnValue([product(1, { title: 'From the page 1' }), product(2, { title: 'From the page 2' }), product(99)])
    let arrive!: (list: unknown) => void
    getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const el = await mountReel()

    // Asked of the page for the reel's brand and campaign; nothing more is asked of the catalogue for it.
    expect(pageProducts).toHaveBeenCalledWith(1338, { campaignId: 12 })
    expect(getByIds).toHaveBeenCalledTimes(1)
    // The two the page has are there; the third still waits for the reel's own answer.
    expect(cards(el).map((c) => c.classList.contains('loading'))).toEqual([false, false, true])
    expect(cards(el)[0]!.textContent).toContain('From the page 1')
    expect(cards(el)[0]!.textContent).toContain('101')
    expect(photos(el)).toEqual(['https://cdn.test/1.jpg', 'https://cdn.test/2.jpg', null])

    arrive(products)
    await calm(el)
    expect(cards(el).map((c) => c.classList.contains('loading'))).toEqual([false, false, false])
    expect(cards(el).map((c) => c.querySelector('.n')?.textContent?.trim())).toEqual(['Product 1', 'Product 2', 'Product 3'])
  })

  it('the list of products is still reported when the reel’s own answer is in, never from the page’s', async () => {
    pageProducts.mockReturnValue(products.map((p) => ({ ...p, title: `Page ${p.id}` })))
    let arrive!: (list: unknown) => void
    getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const el = await mountReel()
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    await calm(el)
    expect(cards(el)[0]!.textContent).toContain('Page 1')
    expect(events.filter((e) => e.name === 'view_item_list')).toHaveLength(0)

    arrive(products)
    await calm(el)
    const lists = events.filter((e) => e.name === 'view_item_list')
    expect(lists).toHaveLength(1)
    expect(lists[0]!.commerce.items.map((i: any) => i.name)).toEqual(['Product 1', 'Product 2', 'Product 3'])
  })

  it('a product the page has in another currency, or without a price, is not the reel’s: its card waits', async () => {
    pageProducts.mockReturnValue([product(1, { price: { amount: 9, currency_code: 'EUR' } }), product(2, { price: null }), product(3)])
    getByIds.mockReturnValue(new Promise(() => {}))
    const el = await mountReel()
    expect(cards(el).map((c) => c.classList.contains('loading'))).toEqual([true, true, false])
  })

  it('a page that has none, or that cannot say: placeholders until the reel’s own answer, as before', async () => {
    getByIds.mockReturnValue(new Promise(() => {}))
    let el = await mountReel()
    expect(cards(el).map((c) => c.classList.contains('loading'))).toEqual([true, true, true])
    unmountAll()

    pageProducts.mockImplementation(() => {
      throw new Error('no channel here')
    })
    el = await mountReel()
    expect(cards(el).map((c) => c.classList.contains('loading'))).toEqual([true, true, true])
    expect(root(el).querySelector('video')).not.toBeNull()
  })

  it('a product the reel’s own answer does not bring is not kept from the page’s', async () => {
    pageProducts.mockReturnValue(products)
    getByIds.mockResolvedValue([products[0], products[1]])
    const el = await mountReel()
    expect(cards(el).map((c) => c.dataset.product)).toEqual(['1', '2'])
  })
})

describe('vio-reel — the photos the reader is about to see are asked for ahead (Angelo, 2026-12-10)', () => {
  it('nothing ahead until the video on screen has frames; then its cards, the next video’s and the one before’s, and the avatar', async () => {
    // The video on screen has not started yet.
    play.mockReturnValue(new Promise(() => {}))
    const el = await feed()
    expect(cards(el)).toHaveLength(3)
    expect(warmedPhotos()).toEqual([])

    await frames(el)
    // Its own cards (also the ones past the row's edge), the avatar, the next video's and the previous one's — each once.
    expect(sorted(warmedPhotos())).toEqual(
      sorted([
        'https://cdn.test/1.jpg',
        'https://cdn.test/2.jpg',
        'https://cdn.test/3.jpg',
        'https://cdn.test/vk.png',
        'https://cdn.test/4.jpg',
        'https://cdn.test/override-5.jpg',
        'https://cdn.test/6.jpg',
      ]),
    )
    // The same addresses the cards are drawn with: what was asked ahead is what the card shows.
    expect(warmedPhotos()).toEqual(expect.arrayContaining(photos(el) as string[]))
  })

  it('at the next video its photos were already asked for, and the one after is asked now', async () => {
    const four = experience() as { videos: Array<Record<string, any>> }
    four.videos.push({ id: 'duft', title: 'Duft', media: media(4, 'd', null), products: [ref(7, 'https://cdn.test/override-7.jpg')], cues: [] })
    getByIds.mockResolvedValue([...products, product(7)])
    still()
    const el = await frames(await feed({}, four))
    // Around the first: the second and the fourth (the ring), not the third.
    expect(warmedPhotos()).not.toContain('https://cdn.test/6.jpg')
    const before = warmedPhotos()
    expect(before).toEqual(expect.arrayContaining(['https://cdn.test/4.jpg', 'https://cdn.test/override-5.jpg', 'https://cdn.test/override-7.jpg']))

    await next(el)
    expect(position(el)).toBe('2/4')
    // The cards drawn now are the ones asked for while the first video played.
    expect(photos(el)).toEqual(['https://cdn.test/4.jpg', 'https://cdn.test/override-5.jpg'])
    expect(before).toEqual(expect.arrayContaining(photos(el) as string[]))
    // The third video's are asked for when the second has frames, not before.
    expect(warmedPhotos()).not.toContain('https://cdn.test/6.jpg')
    await frames(el, 1)
    expect(warmedPhotos()).toContain('https://cdn.test/6.jpg')
  })

  it('in the article, where one video is drawn, only its own', async () => {
    await frames(await mountReel())
    expect(sorted(warmedPhotos())).toEqual(sorted(['https://cdn.test/1.jpg', 'https://cdn.test/2.jpg', 'https://cdn.test/3.jpg', 'https://cdn.test/vk.png']))
  })

  it('one below the other: the block on screen’s and the next one down’s', async () => {
    const el = await mountReel({}, experience({ player: { fullscreen: false, opens: 'load' } }))
    expect(root(el).querySelectorAll('.surface').length).toBe(3)
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    await frames(await calm(el))
    const held = warmedPhotos()
    expect(held).toEqual(expect.arrayContaining(['https://cdn.test/1.jpg', 'https://cdn.test/4.jpg', 'https://cdn.test/override-5.jpg']))
    expect(held).not.toContain('https://cdn.test/6.jpg')
  })

  it('a card without a photo, and an avatar that did not load, are not asked for', async () => {
    getByIds.mockResolvedValue(products.map((p) => (p.id === 2 ? { ...p, images: [] } : p)))
    const el = await mountReel()
    root(el).querySelector('.logo img')!.dispatchEvent(new Event('error'))
    await frames(await calm(el))
    expect(sorted(warmedPhotos())).toEqual(['https://cdn.test/1.jpg', 'https://cdn.test/3.jpg'])
  })

  it('never for a reader who saves data or asked for less motion, nor where the reel starts nothing by itself', async () => {
    const cases: Array<[string, () => Promise<HTMLElement>, () => void]> = [
      ['no-autoplay', () => feed({ noAutoplay: true }), () => {}],
      ['preview', () => feed({ experienceId: 0, experience: { ...experience(), revision: null, preview: true }, preview: true }), () => {}],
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
      resetWarmPhotos()
      try {
        const el = await playing(await frames(await mountIt()))
        expect(cards(el).length, name).toBeGreaterThan(0)
        expect(warmedPhotos(), name).toEqual([])
      } finally {
        undo()
        unmountAll()
      }
    }
  })
})

describe('vio-reel — a card’s photo never stands in for another’s (Angelo, 2026-12-10)', () => {
  it('another video takes the place: its cards’ photos are `<img>` of their own, clear until they land', async () => {
    const el = await frames(await mountReel())
    const first = cards(el)[0]!.querySelector('.img img') as HTMLImageElement
    expect(first.getAttribute('src')).toBe('https://cdn.test/1.jpg')
    // Still on its way: clear. It lands: it comes in.
    expect(first.hasAttribute('data-in')).toBe(false)
    first.dispatchEvent(new Event('load'))
    expect(first.dataset.in).toBe('')

    await next(el)
    const now = cards(el)[0]!.querySelector('.img img') as HTMLImageElement
    expect(now.getAttribute('src')).toBe('https://cdn.test/4.jpg')
    // Not the `<img>` that showed the other product with a new address: a new one, with nothing in it yet.
    expect(now).not.toBe(first)
    expect(first.isConnected).toBe(false)
    expect(now.hasAttribute('data-in')).toBe(false)
  })

  it('the reel’s own answer brings another photo for a card drawn from the page’s: a new `<img>` too; the same photo keeps its `<img>`', async () => {
    pageProducts.mockReturnValue([product(1, { images: [{ url: 'https://cdn.test/1-from-page.jpg' }] }), product(2)])
    let arrive!: (list: unknown) => void
    getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const el = await mountReel()
    const [one, two] = cards(el).map((c) => c.querySelector('.img img') as HTMLImageElement)
    two!.dispatchEvent(new Event('load'))
    arrive(products)
    await calm(el)
    const [one2, two2] = cards(el).map((c) => c.querySelector('.img img') as HTMLImageElement)
    expect(one2!.getAttribute('src')).toBe('https://cdn.test/1.jpg')
    expect(one2).not.toBe(one)
    // Nothing changed for the second: it is not drawn anew, and does not come in a second time.
    expect(two2).toBe(two)
    expect(two2!.dataset.in).toBe('')
  })

  it('the avatar too: one `<img>` per image, clear until it lands', async () => {
    const doc = experience() as { videos: Array<Record<string, any>> }
    const el = await mountReel({}, doc)
    const avatar = root(el).querySelector('.logo img') as HTMLImageElement
    expect(avatar.getAttribute('src')).toBe('https://cdn.test/vk.png')
    expect(avatar.hasAttribute('data-in')).toBe(false)
    avatar.dispatchEvent(new Event('load'))
    expect(avatar.dataset.in).toBe('')
    // The next video is the same brand's: the avatar stays as it is.
    await next(await frames(el))
    expect(root(el).querySelector('.logo img')).toBe(avatar)
  })
})

describe('vio-reel — the bar keeps its room (Angelo, 2026-12-10)', () => {
  const bar = (el: HTMLElement) => ({ bar: root(el).querySelectorAll('.bottom .seek').length, room: root(el).querySelectorAll('.bottom .seek-space').length })

  it('before the first frame its room is there, empty; with frames the bar takes it — never both, never neither', async () => {
    play.mockReturnValue(new Promise(() => {}))
    const el = await feed()
    expect(bar(el)).toEqual({ bar: 0, room: 1 })
    // Under the cards, where the bar goes.
    const bottom = root(el).querySelector('.bottom')!
    expect(bottom.lastElementChild!.classList.contains('seek-space')).toBe(true)
    expect(bottom.querySelector('.seek-space')!.getAttribute('aria-hidden')).toBe('true')

    await frames(el)
    expect(bar(el)).toEqual({ bar: 1, room: 0 })
    expect(bottom.lastElementChild!.classList.contains('seek')).toBe(true)
  })

  it('at a video that has no frame yet the room stays while its bar is on its way; one readied ahead has its bar at once', async () => {
    still()
    const el = await playing(await frames(await feed()))
    expect(bar(el)).toEqual({ bar: 1, room: 0 })
    await next(el)
    expect(position(el)).toBe('2/3')
    expect(bar(el)).toEqual({ bar: 0, room: 1 })
    await frames(el, 1)
    expect(bar(el)).toEqual({ bar: 1, room: 0 })
    // The third starts by itself while the second plays (readied ahead): its bar is there when the reader lands.
    play.mockResolvedValue(undefined)
    await playing(el, 1)
    await next(el)
    expect(position(el)).toBe('3/3')
    expect(bar(el)).toEqual({ bar: 1, room: 0 })
  })

  it('a video that could not be loaded keeps the room too', async () => {
    const el = await feed()
    const v = video(el, 0)
    Object.defineProperty(v, 'error', { configurable: true, value: { code: 4 } })
    v.dispatchEvent(new Event('error'))
    await calm(el)
    expect(surface(el).getAttribute('data-status')).toBe('error')
    expect(bar(el)).toEqual({ bar: 0, room: 1 })
  })
})

describe('vio-reel — the parts come in anew when another video takes the place (Angelo, 2026-12-10)', () => {
  const arrival = (el: HTMLElement) => surface(el).getAttribute('data-arrive')

  it('the surface says so by changing its mark — and only then', async () => {
    const el = await feed()
    const first = arrival(el)
    expect(['a', 'b']).toContain(first)
    // Frames, playing, the products: nothing takes the place of anything.
    await playing(await frames(el))
    expect(arrival(el)).toBe(first)

    const head = root(el).querySelector('.head')
    const button = root(el).querySelector('.ctrl.next')
    await next(el)
    expect(arrival(el)).not.toBe(first)
    // Nothing is drawn anew for it: the same parts, so a button keeps the reader's focus.
    expect(root(el).querySelector('.head')).toBe(head)
    expect(root(el).querySelector('.ctrl.next')).toBe(button)

    await next(el)
    expect(arrival(el)).toBe(first)
  })

  it('another experience in the same place: it comes in anew too', async () => {
    const el = await mountReel({ experienceId: 0, experience: { ...experience(), revision: null, preview: true }, preview: true })
    const first = arrival(el)
    ;(el as any).experience = { ...experience({ title: 'Another' }), revision: null, preview: true }
    await calm(el)
    expect(arrival(el)).not.toBe(first)
  })

  it('one below the other nothing takes anything’s place: no mark changes as the reader goes down', async () => {
    const el = await mountReel({}, experience({ player: { fullscreen: false, opens: 'load' } }))
    const marks = () => Array.from(root(el).querySelectorAll('.surface')).map((s) => s.getAttribute('data-arrive'))
    const before = marks()
    expect(before.length).toBeGreaterThan(1)
    ;(el as any).active = 1
    await calm(el)
    expect(marks()).toEqual(before)
  })

  it('the styles of the fade are the reel’s', async () => {
    const el = await mountReel()
    const sheets = (el.constructor as unknown as { styles: Array<{ cssText: string }> }).styles
    expect(sheets.some((s) => s.cssText.includes('vio-reel-in-a'))).toBe(true)
    expect(surface(el).hasAttribute('data-arrive')).toBe(true)
  })
})

describe('vio-reel — a video without a frame of its own comes in through its poster (Angelo, 2026-12-10)', () => {
  it('the poster is over the video until it plays, and then goes — once', async () => {
    play.mockReturnValue(new Promise(() => {}))
    const el = await feed()
    expect(veil(el)!.getAttribute('src')).toBe('https://v.test/a.jpg')
    expect(veil(el)!.classList.contains('gone')).toBe(false)
    expect(veil(el)!.getAttribute('aria-hidden')).toBe('true')
    // Under what the reader taps: the tap is the video's, the wait's mark is seen over it.
    const order = Array.from(root(el).querySelector('.track')!.children).map((c) => c.className.split(' ')[0])
    expect(order.indexOf('veil')).toBeGreaterThan(order.indexOf('media'))
    expect(order.indexOf('veil')).toBeLessThan(order.indexOf('tap'))

    // Frames alone do not take it away (a video's own poster stays until it plays)…
    await frames(el)
    expect(veil(el)!.classList.contains('gone')).toBe(false)
    // …playing does.
    await playing(el)
    const gone = veil(el)!
    expect(gone.classList.contains('gone')).toBe(true)
    // A pause does not bring it back.
    video(el, 0).dispatchEvent(new Event('pause'))
    await calm(el)
    expect(veil(el)).toBe(gone)
    expect(veil(el)!.classList.contains('gone')).toBe(true)
  })

  it('moved along its bar before it ever played: the poster goes too', async () => {
    play.mockReturnValue(new Promise(() => {}))
    const el = await frames(await feed())
    const v = video(el, 0)
    Object.defineProperty(v, 'currentTime', { configurable: true, get: () => 3 })
    v.dispatchEvent(new Event('timeupdate'))
    await calm(el)
    expect(veil(el)!.classList.contains('gone')).toBe(true)
  })

  it('a video readied ahead has its own frame: no poster over it; one without it gets its own', async () => {
    still()
    const el = await playing(await frames(await feed()))
    const undo = framesEverywhere()
    try {
      await next(el)
      expect(position(el)).toBe('2/3')
      expect(veil(el)).toBeNull()
    } finally {
      undo()
    }
    // Back to the first, which (here) has no frame: its poster, anew — not the one that went.
    ;(root(el).querySelector('.ctrl.prev') as HTMLButtonElement).click()
    await new Promise((r) => setTimeout(r, 400))
    await calm(el)
    expect(position(el)).toBe('1/3')
    expect(veil(el)!.getAttribute('src')).toBe('https://v.test/a.jpg')
    expect(veil(el)!.classList.contains('gone')).toBe(false)
  })

  it('a video without a poster gets none', async () => {
    still()
    const noPoster = experience() as { videos: Array<Record<string, any>> }
    noPoster.videos[0]!.media.posterUrl = null
    const el = await feed({}, noPoster)
    expect(root(el).querySelector('video')).not.toBeNull()
    expect(veil(el)).toBeNull()
  })

  it('a poster that does not load is not shown, and a video that failed has none over what it says', async () => {
    still()
    const el = await feed()
    veil(el)!.dispatchEvent(new Event('error'))
    expect(veil(el)!.style.display).toBe('none')
    const v = video(el, 0)
    Object.defineProperty(v, 'error', { configurable: true, value: { code: 4 } })
    v.dispatchEvent(new Event('error'))
    await calm(el)
    expect(root(el).querySelector('.failed')).not.toBeNull()
    expect(veil(el)).toBeNull()
  })
})

describe('vio-reel — none of it is counted (Angelo, 2026-12-10)', () => {
  /** The same visit, told to the collector: mount, on screen, frames, playing, on to the next video. */
  const visit = async () => {
    events.length = 0
    const el = await feed()
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    await playing(await frames(await calm(el)))
    await next(el)
    await playing(await frames(el, 1), 1)
    const told = events.map((e) => ({ name: e.name, video: e.context?.video_index ?? null, items: e.commerce?.items?.map((i: any) => i.product_id) ?? null }))
    unmountAll()
    return told
  }

  it('with the page’s products at hand and the photos asked ahead, the events are the same as without', async () => {
    const without = await visit()
    expect(warmedPhotos().length).toBeGreaterThan(0)

    resetWarmPhotos()
    pageProducts.mockReturnValue(products.map((p) => ({ ...p, title: `Page ${p.id}` })))
    const withPage = await visit()
    expect(withPage).toEqual(without)
    // What they are: the reel's impression, the lists and the videos' own — nothing named after a photo, a poster or a fade.
    const names = new Set(without.map((e) => e.name))
    expect(names.has('view_item_list')).toBe(true)
    expect(names.has('video_start')).toBe(true)
    for (const name of names) expect(name).not.toMatch(/photo|image|poster|veil|arriv|warm|fade/i)
  })

  it('a video’s start is counted when the video starts, as before: the poster over it starts nothing', async () => {
    still()
    const el = await feed()
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
    await calm(el)
    expect(events.filter((e) => e.name === 'video_start')).toHaveLength(0)
    // The poster is over it and the photos are not asked for yet: nothing started.
    expect(veil(el)!.classList.contains('gone')).toBe(false)
    await playing(await frames(el))
    const starts = events.filter((e) => e.name === 'video_start')
    expect(starts).toHaveLength(1)
    expect(starts[0]!.context.video_index).toBe(0)
  })
})

describe('vio-reel — the list of the first video is counted for a reel that covers the screen (found 2026-12-10)', () => {
  // A reel that takes the screen on load sits, in the article, below what the page shows: the reader sees it
  // (it covers the screen) while its place in the article is out of sight. Its products arriving late — every
  // cold load — must still be reported: the list waited for their names and prices, not for the article.
  const lists = () => events.filter((e) => e.name === 'view_item_list')

  it('its products arriving after the reel was drawn are reported, with its place in the article out of sight', async () => {
    let arrive!: (list: unknown) => void
    getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const el = await feed()
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(0))
    await calm(el)
    expect(lists()).toHaveLength(0)

    arrive(products)
    await calm(el)
    expect(lists()).toHaveLength(1)
    expect(lists()[0]!.context).toMatchObject({ video_index: 0 })
    expect(lists()[0]!.commerce.items.map((i: any) => i.name)).toEqual(['Product 1', 'Product 2', 'Product 3'])
  })

  it('a reel in the article that is out of sight is still not counted when its products arrive', async () => {
    let arrive!: (list: unknown) => void
    getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const el = await mountReel()
    FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(0))
    await calm(el)
    arrive(products)
    await calm(el)
    expect(lists()).toHaveLength(0)
  })
})

describe('vio-reel — a reel that covers the screen has been seen, wherever its place in the article is (found 2026-12-10)', () => {
  // The impression used to be watched only on the reel's place in the article. A reel that opens
  // on load covers the screen while that place is far below: the reader was watching it and it
  // was never counted as seen.
  const impressions = () => events.filter((e) => e.name === 'component_impression')
  const watching = (el: Element) => FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el))
  // One impression per reel and page view: each test is its own reel (its own slot), as on a page.
  const dwell = () => {
    vi.advanceTimersByTime(1_000)
    vi.useRealTimers()
  }

  it('covering the screen with its place out of sight: one impression, with the configuration the reader got', async () => {
    const el = await feed({ vioSlot: 'cover-out-of-sight' })
    vi.useFakeTimers()
    watching(el).forEach((o) => o.show(0))
    watching(surface(el)).forEach((o) => o.show(1))
    dwell()
    expect(impressions()).toHaveLength(1)
    expect(impressions()[0]!.props).toMatchObject({ experience_id: 7, fullscreen: true })
  })

  it('seen both ways — on the screen and at its place in the article — it is still one impression', async () => {
    const el = await feed({ vioSlot: 'cover-both-ways' })
    vi.useFakeTimers()
    watching(surface(el)).forEach((o) => o.show(1))
    watching(el).forEach((o) => o.show(1))
    dwell()
    expect(impressions()).toHaveLength(1)
  })

  it('in the article and out of sight it has not been seen: nothing watches its surface', async () => {
    const el = await mountReel({ vioSlot: 'cover-in-article' })
    expect(watching(surface(el))).toHaveLength(0)
    vi.useFakeTimers()
    watching(el).forEach((o) => o.show(0))
    dwell()
    expect(impressions()).toHaveLength(0)
  })

  it('a reel that takes the screen later is watched there from then on', async () => {
    const el = await mountReel({ vioSlot: 'cover-later' })
    expect(watching(surface(el))).toHaveLength(0)
    ;(el as unknown as { expanded: boolean }).expanded = true
    await calm(el)
    vi.useFakeTimers()
    watching(surface(el)).forEach((o) => o.show(1))
    dwell()
    expect(impressions()).toHaveLength(1)
  })

  it('a preview reports nothing, covering the screen or not', async () => {
    const el = await feed({ preview: true, vioSlot: 'cover-preview' })
    expect(watching(surface(el))).toHaveLength(0)
  })
})
