// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { resetCommerceShell } from '../commerce-shell.js'
import { resetWarmPhotos } from './reel-arrive.js'
import { REEL_SKELETON_DELAY_MS, REEL_SKELETON_HANDOVER_MS, reelSkeletonStyles } from './reel-skeleton.js'
import { VioReel } from './vio-reel.js'

/**
 * `<vio-reel>`: the shape of what is on its way (Angelo, 2026-12-10, after the
 * fade: «algo que sería bueno, skeleton»). One rule per test:
 *   · before its document the reel is the shape of its first screen — whose
 *     it is, a row of cards, the bar — and nothing in it is content;
 *   · a card whose product the catalogue has not answered is the shape of its
 *     parts, as many cards as the video has products, none of them tappable;
 *   · the bar's shape stands in the bar's room while the reader waits for the
 *     first frame;
 *   · nothing shows for what arrives at once: the shapes come after a short
 *     wait, and go when nothing is on its way;
 *   · a shape hands over to the next without a blink, and the first surface
 *     does not come in again where the reel's own shapes stood;
 *   · the highlight moves only for a reader who did not ask for less motion,
 *     and the blocks are the theme's;
 *   · none of it sends an event or changes one.
 * Its own file, with its own small fixture: the reel's other test files are not touched.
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

const media = (id: number, name: string) => ({
  mediaId: id,
  provider: 'url',
  playbackUrl: `https://v.test/${name}.mp4`,
  dashUrl: null,
  posterUrl: `https://v.test/${name}.jpg`,
  durationSeconds: 12,
  width: 1080,
  height: 1920,
})
const ref = (productId: number) => ({ productId, imageOverrideUrl: null, focal: null })

/** Two videos: three products in the first, one in the second. */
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
    { id: 'mascara', title: 'Mascara', media: media(1, 'a'), products: [ref(1), ref(2), ref(3)], cues: [] },
    { id: 'bronzer', title: 'Bronzer', media: media(2, 'b'), products: [ref(4)], cues: [] },
  ],
  ...over,
})

const product = (id: number) => ({
  id,
  brand: 'Faves',
  title: `Product ${id}`,
  price: { amount: 100 + id, currency_code: 'NOK' },
  images: [{ url: `https://cdn.test/${id}.jpg` }],
  variants: [],
  options: [],
})
const products = [1, 2, 3, 4].map((id) => product(id))

const events: Array<Record<string, any>> = []
const onAnalytics = (e: Event) => events.push((e as CustomEvent).detail)
let fetchMock: ReturnType<typeof vi.fn>
let getByIds: ReturnType<typeof vi.fn>
let play: ReturnType<typeof vi.fn>

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const isDocument = (url: unknown) => String(url).includes('/v2/experiences/')

beforeEach(() => {
  events.length = 0
  resetWarmPhotos()
  vi.stubGlobal('localStorage', memoryStorage())
  FakeIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  // A video starts when it is asked to, unless a test holds it (`still`).
  play = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: play })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  fetchMock = vi.fn().mockImplementation((url: unknown) => Promise.resolve(json(isDocument(url) ? experience() : {})))
  vi.stubGlobal('fetch', fetchMock)
  Vio.init({ apiKey: 'test-surface-key', eventsBase: 'https://events.test' })
  getByIds = vi.fn().mockResolvedValue(products)
  vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds } } } as any)
  vi.spyOn(Vio, 'channelProducts').mockReturnValue([] as any)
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
const all = (el: HTMLElement, selector: string) => Array.from(root(el).querySelectorAll(selector)) as HTMLElement[]
const one = (el: HTMLElement, selector: string) => root(el).querySelector(selector) as HTMLElement | null
const surface = (el: HTMLElement) => one(el, '.surface') as HTMLElement
const cards = (el: HTMLElement) => all(el, '.card')
const video = (el: HTMLElement, index: number) => root(el).querySelector(`video[data-index="${index}"]`) as HTMLVideoElement
/** The shapes show (the wait has been long enough). */
const up = (el: HTMLElement) => surface(el).hasAttribute('data-sk')
/** The bar's shape, in the room of the video on screen. */
const barShapes = (el: HTMLElement) => all(el, '.seek-space .sk')

async function calm(el: HTMLElement, turns = 3) {
  for (let i = 0; i < turns; i++) await settle(el)
  return el
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** Longer than the wait before a shape shows. */
const longEnough = async (el: HTMLElement) => {
  await wait(REEL_SKELETON_DELAY_MS + 40)
  return calm(el)
}

/** The reel's document is on its way until the test lets it arrive. */
function holdDocument(doc: unknown = experience()) {
  let arrive!: () => void
  const held = new Promise<void>((resolve) => (arrive = resolve))
  fetchMock.mockImplementation((url: unknown) => (isDocument(url) ? held.then(() => json(doc)) : Promise.resolve(json({}))))
  return () => arrive()
}
/** The catalogue's answer is on its way until the test lets it arrive. */
function holdCatalogue() {
  let arrive!: (list: unknown) => void
  getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
  return () => arrive(products)
}
/** The video is asked to play and has no frame until the test says so (as on a slow connection). */
const still = () => play.mockReturnValue(new Promise(() => {}))
const frames = async (el: HTMLElement, index = 0) => {
  video(el, index).dispatchEvent(new Event('loadeddata'))
  return calm(el)
}

/** In the article; nothing asks its video to play (it is not on screen). */
async function mountReel(props: Record<string, unknown> = {}) {
  const el = await mount<HTMLElement>('vio-reel', { experienceId: 7, ...props } as any)
  return calm(el, 5)
}
/** Covering the screen: the video on screen is asked to play. */
const feed = (props: Record<string, unknown> = {}) => mountReel({ expanded: true, ...props })
/** The page's screen reaches the reel. */
const onScreen = async (el: HTMLElement) => {
  FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
  return calm(el)
}

describe('vio-reel — before its document, the shape of its first screen (Angelo, 2026-12-10)', () => {
  it('whose it is, a row of cards and the bar stand where they will be; the surface says it is busy and nothing of it is content', async () => {
    holdDocument()
    const el = await mountReel()

    const s = surface(el)
    expect(s.classList.contains('pending')).toBe(true)
    expect(s.getAttribute('aria-busy')).toBe('true')
    const shapes = one(el, '.skeleton')!
    expect(shapes.getAttribute('aria-hidden')).toBe('true')
    // The frame of the real surface: the same places.
    expect(shapes.querySelector('.top .head .logo')).not.toBeNull()
    expect(shapes.querySelectorAll('.top .head .names .sk')).toHaveLength(2)
    expect(shapes.querySelector('.bottom .carousel .carousel-head .sk')).not.toBeNull()
    expect(shapes.querySelectorAll('.bottom .carousel .rail .card.loading')).toHaveLength(2)
    expect(shapes.querySelectorAll('.bottom .seek-space .sk')).toHaveLength(3)
    // Each card: its photo's block and the blocks of its brand, name, price, price before and two tags.
    for (const card of Array.from(shapes.querySelectorAll('.card'))) {
      expect(card.querySelector('.img')).not.toBeNull()
      expect(card.querySelectorAll('.txt .sk')).toHaveLength(6)
    }
    // Nothing to read, nothing to tap, nothing a reader could land on.
    expect(s.textContent?.trim()).toBe('')
    expect(s.querySelectorAll('button, a, [tabindex], [role], img, video')).toHaveLength(0)
  })

  it('the shapes show only after the wait has lasted a moment', async () => {
    holdDocument()
    const el = await mountReel()
    expect(up(el)).toBe(false)

    await longEnough(el)
    expect(surface(el).classList.contains('pending')).toBe(true)
    expect(up(el)).toBe(true)
  })

  it('a document that arrives at once never shows them: the first surface is drawn without the mark', async () => {
    const arrive = holdDocument()
    const el = await mountReel()
    expect(up(el)).toBe(false)
    arrive()
    await calm(el, 5)

    expect(surface(el).classList.contains('pending')).toBe(false)
    expect(cards(el).length).toBeGreaterThan(0)
    expect(up(el)).toBe(false)
    // …and nothing is left to turn them on later: the catalogue answered, no video is waited for.
    await longEnough(el)
    expect(up(el)).toBe(false)
    expect(surface(el).hasAttribute('data-carried')).toBe(false)
  })

  it('a reel handed its document by the page waits for nothing: it draws no shape', async () => {
    const el = await mount<HTMLElement>('vio-reel', {} as any)
    await longEnough(el)
    expect(one(el, '.surface')).toBeNull()
  })

  it('taken off the page while it waits: its clock stops with it', async () => {
    holdDocument()
    const el = await mountReel()
    const clock = el as unknown as { skeletonTimer: unknown; requestUpdate: () => void }
    expect(clock.skeletonTimer).toBeDefined()
    const asked = vi.spyOn(clock, 'requestUpdate')
    el.remove()
    expect(clock.skeletonTimer).toBeUndefined()
    asked.mockClear()

    await wait(REEL_SKELETON_DELAY_MS + 40)
    expect(asked).not.toHaveBeenCalled()
  })
})

describe('vio-reel — one shape hands over to the next (Angelo, 2026-12-10)', () => {
  it('the first surface takes the shapes’ place with its own already showing, and does not bring its row of cards in again', async () => {
    const arrive = holdDocument()
    holdCatalogue()
    const el = await mountReel()
    await longEnough(el)
    expect(up(el)).toBe(true)

    arrive()
    await calm(el, 5)
    const s = surface(el)
    expect(s.classList.contains('pending')).toBe(false)
    // Its cards wait for the catalogue: their shapes are there from the first frame, no second wait.
    expect(up(el)).toBe(true)
    expect(cards(el).every((card) => card.classList.contains('loading'))).toBe(true)
    // Where the reel's own row of cards stood.
    expect(s.hasAttribute('data-carried')).toBe(true)
  })

  it('the bar’s shape stays through the moment before the first video is asked for, then goes if no video is waited for', async () => {
    const arrive = holdDocument()
    const el = await mountReel()
    await longEnough(el)

    arrive()
    await calm(el, 5)
    // The catalogue answered and the reel is not on screen: nothing but the handover keeps the wait going.
    expect(cards(el).some((card) => card.classList.contains('loading'))).toBe(false)
    expect(up(el)).toBe(true)
    expect(barShapes(el)).toHaveLength(3)

    await wait(REEL_SKELETON_HANDOVER_MS + 60)
    await calm(el)
    expect(up(el)).toBe(false)
    expect(barShapes(el)).toHaveLength(0)
  })

  it('another video is an arrival like any other: the mark of the first surface goes', async () => {
    const arrive = holdDocument()
    const el = await mountReel()
    await longEnough(el)
    arrive()
    await calm(el, 5)
    expect(surface(el).hasAttribute('data-carried')).toBe(true)

    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    await wait(400)
    await calm(el)
    expect(surface(el).hasAttribute('data-carried')).toBe(false)
  })

  it('over the whole screen the first surface is a new view: it comes in like any other', async () => {
    const arrive = holdDocument()
    const el = await feed()
    await longEnough(el)
    expect(up(el)).toBe(true)

    arrive()
    await calm(el, 5)
    expect(surface(el).classList.contains('pending')).toBe(false)
    expect(all(el, '.surface[data-carried]')).toHaveLength(0)
  })
})

describe('vio-reel — a card whose product is on its way is the shape of its parts (Angelo, 2026-12-10)', () => {
  it('as many cards as the video has products, each with the blocks of its photo, brand, name, prices and tags', async () => {
    holdCatalogue()
    const el = await mountReel()

    const waiting = cards(el)
    expect(waiting).toHaveLength(3)
    for (const card of waiting) {
      expect(card.classList.contains('loading')).toBe(true)
      // The photo's place is a block, not the «no photo» ground.
      expect(card.querySelector('.img')!.classList.contains('none')).toBe(false)
      expect(card.querySelector('.img img')).toBeNull()
      // The shapes lie over the text's place, and are nothing to a screen reader.
      expect(card.querySelector('.txt > .sk-set')!.getAttribute('aria-hidden')).toBe('true')
      expect(card.querySelector('.txt .sk-brand')).not.toBeNull()
      expect(card.querySelector('.txt .sk-name')).not.toBeNull()
      expect(card.querySelector('.txt .sk-prices .sk-price')).not.toBeNull()
      expect(card.querySelector('.txt .sk-prices .sk-was')).not.toBeNull()
      expect(card.querySelectorAll('.txt .sk-tags .sk-tag')).toHaveLength(1)
      // No part of the real card, and not a word.
      expect(card.querySelector('.n, .b, .prices, .tags, .now')).toBeNull()
      expect(card.textContent?.trim()).toBe('')
    }
  })

  it('a card that waits takes no tap and says nothing to a screen reader; the row says it is busy', async () => {
    holdCatalogue()
    const el = await mountReel()
    const sent = events.length
    const opened = vi.fn()
    el.addEventListener('vio:product-click', opened)
    window.addEventListener('vio:product-click', opened)

    for (const card of cards(el) as HTMLButtonElement[]) {
      expect(card.disabled).toBe(true)
      expect(card.getAttribute('aria-hidden')).toBe('true')
      expect(card.hasAttribute('aria-label')).toBe(false)
      card.click()
    }
    await calm(el)
    window.removeEventListener('vio:product-click', opened)
    expect(opened).not.toHaveBeenCalled()
    expect(events.length).toBe(sent)
    expect(one(el, '.rail')!.getAttribute('aria-busy')).toBe('true')
  })

  it('«I videoen nå» is content: it comes with the card’s text, not on its shape', async () => {
    const arrive = holdCatalogue()
    const el = await mountReel()
    ;(el as unknown as { cueProductId: number }).cueProductId = 1
    await calm(el)
    expect(cards(el)[0]!.classList.contains('current')).toBe(true)
    expect(cards(el)[0]!.querySelector('.now')).toBeNull()

    arrive()
    await calm(el)
    expect(cards(el)[0]!.querySelector('.now')).not.toBeNull()
  })

  it('the catalogue answers: each card is its product again — a button with its name — and the shapes are gone', async () => {
    const arrive = holdCatalogue()
    const el = await mountReel()
    await longEnough(el)
    expect(up(el)).toBe(true)

    arrive()
    await calm(el)
    const real = cards(el) as HTMLButtonElement[]
    expect(real).toHaveLength(3)
    for (const [i, card] of real.entries()) {
      expect(card.classList.contains('loading')).toBe(false)
      expect(card.disabled).toBe(false)
      expect(card.hasAttribute('aria-hidden')).toBe(false)
      expect(card.getAttribute('aria-label')).toBe(`Faves Product ${i + 1}`)
      expect(card.querySelector('.n')!.textContent?.trim()).toBe(`Product ${i + 1}`)
      // Its shapes stay under the text for the fade (the styles clear them: the card no longer waits) — still no
      // content: every one of them inside the part hidden from a screen reader, and not a word of theirs.
      const set = card.querySelector('.txt > .sk-set')!
      expect(set.getAttribute('aria-hidden')).toBe('true')
      expect(set.textContent?.trim()).toBe('')
      expect(Array.from(card.querySelectorAll('.sk')).every((shape) => set.contains(shape))).toBe(true)
      // The same place for its photo: the block is under the image until it lands.
      expect(card.querySelector('.img')!.classList.contains('none')).toBe(false)
      expect(card.querySelector('.img img')).not.toBeNull()
    }
    expect(one(el, '.rail')!.hasAttribute('aria-busy')).toBe(false)
    // Nothing is on its way any more.
    expect(up(el)).toBe(false)
  })

  it('a card drawn with its product from its first frame (the page already had it) carries no shape', async () => {
    vi.spyOn(Vio, 'channelProducts').mockReturnValue(products as any)
    const el = await mountReel()
    expect(cards(el)).toHaveLength(3)
    expect(cards(el).some((card) => card.classList.contains('loading'))).toBe(false)
    expect(all(el, '.card .sk')).toHaveLength(0)
    expect(all(el, '.sk-set')).toHaveLength(0)
  })

  it('the shapes kept for the fade go with their video: the next one, and the first again, are drawn without any', async () => {
    const arrive = holdCatalogue()
    const el = await mountReel()
    await longEnough(el)
    arrive()
    await calm(el)
    expect(all(el, '.card .sk-set')).toHaveLength(3)

    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    await wait(400)
    await calm(el)
    expect(cards(el)).toHaveLength(1)
    expect(all(el, '.sk-set')).toHaveLength(0)
    ;(one(el, '.ctrl.prev') as HTMLButtonElement).click()
    await wait(400)
    await calm(el)
    expect(cards(el)).toHaveLength(3)
    expect(all(el, '.sk-set')).toHaveLength(0)
  })

  it('a catalogue that answers at once never shows a shape', async () => {
    const arrive = holdCatalogue()
    const el = await mountReel()
    expect(cards(el).every((card) => card.classList.contains('loading'))).toBe(true)
    expect(up(el)).toBe(false)
    arrive()
    await calm(el)
    expect(cards(el).some((card) => card.classList.contains('loading'))).toBe(false)

    await longEnough(el)
    expect(up(el)).toBe(false)
  })

  it('a catalogue that takes its time: the shapes show, in the cards of the video on screen', async () => {
    holdCatalogue()
    const el = await mountReel()
    expect(up(el)).toBe(false)

    await longEnough(el)
    expect(up(el)).toBe(true)
    expect(cards(el)).toHaveLength(3)
  })
})

describe('vio-reel — the bar’s shape, while the reader waits for the first frame (Angelo, 2026-12-10)', () => {
  it('asked to play and no frame yet: the two times and the line stand in the bar’s room; they go when the frame is there', async () => {
    still()
    const el = await feed()
    expect(surface(el).getAttribute('data-status')).toBe('loading')
    expect(one(el, '.wait')).not.toBeNull()
    expect(barShapes(el)).toHaveLength(3)
    expect(barShapes(el)[0]!.parentElement!.getAttribute('aria-hidden')).toBe('true')
    // Not at once…
    expect(up(el)).toBe(false)
    await longEnough(el)
    // …only for a wait that lasts.
    expect(up(el)).toBe(true)

    await frames(el)
    expect(barShapes(el)).toHaveLength(0)
    expect(up(el)).toBe(false)
  })

  it('a video that starts at once never shows it', async () => {
    const el = await feed()
    await frames(el)
    expect(barShapes(el)).toHaveLength(0)

    await longEnough(el)
    expect(up(el)).toBe(false)
  })

  it('a video nobody asked for (it does not start by itself) waits for nothing: no shape, no mark', async () => {
    const el = await feed({ noAutoplay: true })
    expect(surface(el).getAttribute('data-status')).toBe('loading')
    expect(barShapes(el)).toHaveLength(0)

    await longEnough(el)
    expect(up(el)).toBe(false)
  })
})

describe('vio-reel — the shapes’ look: quiet, the theme’s, still for who asks (Angelo, 2026-12-10)', () => {
  const css = reelSkeletonStyles.cssText
  const motion = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'))
  const still = css.slice(0, css.indexOf('@media (prefers-reduced-motion: no-preference)'))

  it('a shape is not there until the surface says the wait lasted', () => {
    expect(css).toMatch(/\.sk \{[^}]*opacity: 0/)
    expect(css).toMatch(/\.surface\[data-sk\] \.sk \{ opacity: 1; \}/)
    expect(css).toMatch(/\.pending \.skeleton \{[^}]*opacity: 0/)
    expect(css).toMatch(/\.pending\[data-sk\] \.skeleton \{ opacity: 1; \}/)
  })

  it('a card that has its product shows none of its shapes: they go as its text comes in', () => {
    expect(css).toMatch(/\.card:not\(\.loading\) \.sk-set \{ opacity: 0; \}/)
    expect(motion).toMatch(/\.card:not\(\.loading\) \.sk-set \{ transition: opacity 220ms ease-out; \}/)
    // Out of the text's flow: they move nothing as they come or go.
    expect(css).toMatch(/\.sk-set \{[^}]*position: absolute/)
  })

  it('the one highlight moves only for a reader who did not ask for less motion', () => {
    expect(motion).toContain('.card.loading::before { animation: vio-reel-sweep')
    // Outside it nothing of the shapes moves or eases: still blocks.
    expect(still).not.toMatch(/animation: vio-reel-sweep/)
    expect(still).not.toMatch(/(transition|animation):[^;]*ease/)
    // The photo's block waits a step, it does not ease.
    expect(still).toMatch(/\.card \.img \{[^}]*transition: background-color 0s linear 120ms/)
    expect(motion).toMatch(/\.card \.img \{ transition: background-color 160ms ease-out 120ms; \}/)
  })

  it('a card’s blocks and their highlight are the theme’s colours', () => {
    expect(css).toContain('--_sk: var(--vio-color-surface-muted, #f2f2f2)')
    expect(css).toContain('var(--vio-color-text, #1a1a1a)')
    expect(css).toContain('var(--vio-color-surface, #fff)')
    expect(css).toMatch(/\.sk \{[^}]*background: var\(--_sk\)/)
    expect(css).toMatch(/\.card \.img \{[^}]*background: var\(--_sk\)/)
  })

  it('the reel’s old placeholders are gone: no flat tint on the name, no shimmer over the whole surface', () => {
    const whole = (VioReel.styles as unknown as Array<{ cssText: string }>).map((sheet) => sheet.cssText).join('\n')
    expect(whole).not.toContain('vio-reel-shimmer')
    expect(whole).not.toContain('--_ph')
    // …and the shapes are part of the reel's own styles.
    expect(whole).toContain('vio-reel-sweep')
  })
})

describe('vio-reel — the shapes send nothing and change no event (Angelo, 2026-12-10)', () => {
  const names = () => events.map((event) => String(event.event ?? event.name ?? event.type))

  it('a slow first load sends what a fast one sends, in the same order', async () => {
    // Fast: everything is there at once.
    const fast = await onScreen(await feed())
    await frames(fast)
    await longEnough(fast)
    const sentFast = names()
    expect(sentFast.length).toBeGreaterThan(0)

    // Slow — the same reel under another id, so nothing the page remembers of the first stands in for it:
    // the document, the catalogue and the first frame each take their time.
    fast.remove()
    localStorage.clear()
    resetWarmPhotos()
    events.length = 0
    const arrive = holdDocument(experience({ id: 8 }))
    const answer = holdCatalogue()
    still()
    const slow = await feed({ experienceId: 8 })
    await longEnough(slow)
    expect(up(slow)).toBe(true)
    // While only shapes are on screen nothing has been sent.
    expect(events).toHaveLength(0)
    arrive()
    // (The reel watches the page's screen once it has its document.)
    await onScreen(await calm(slow, 5))
    await longEnough(slow)
    answer()
    await calm(slow)
    await frames(slow)
    await longEnough(slow)

    expect(names()).toEqual(sentFast)
    expect(JSON.stringify(events)).not.toMatch(/skeleton|data-sk|loading/i)
  })
})
