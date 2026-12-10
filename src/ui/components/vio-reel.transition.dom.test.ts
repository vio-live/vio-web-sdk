// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { resetCommerceShell } from '../commerce-shell.js'
import { REEL_SETTLE_MS } from '../reel-swipe.js'
import { resetWarmPhotos } from './reel-arrive.js'
import { VioReel } from './vio-reel.js'

/**
 * `<vio-reel>`: from one video to the next (Angelo, 2026-12-10, after trying
 * the shapes on his phone: «el skeleton también es para la transición de
 * videos»). One rule per test:
 *   · in the feed the slide above and the slide below carry the shape of what
 *     their video has around it — whose it is, as many cards as it has, the
 *     bar, the frame's buttons — and none of it is content;
 *   · only where a change of video is something to see: nothing in the
 *     article, nothing one below the other, nothing for a single video;
 *   · the strip is moved by hand: a drag changes nothing in the shapes;
 *   · when the strip comes to rest the real parts stand where the shapes
 *     stood — the row does not come in again, each card keeps its shapes under
 *     its text, and the slide's shapes over the video go out — forward, back,
 *     across the turn, by the buttons, and when a video ends by itself;
 *   · a reader who asked for less motion gets still shapes and no fade;
 *   · the shapes take the real parts' places: the same numbers;
 *   · the landing is not later, a tap answers as before, and no event changes.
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

/** Three videos: three products in the first, one in the second, two in the third — which shows its second one first. */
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
    { id: 'brush', title: 'Kost og pudder', media: media(3, 'c'), products: [ref(5), ref(6)], cues: [{ at: 0, productId: 6 }] },
  ],
  ...over,
})
/** The same reel with its first two videos only. */
const two = (over: Record<string, unknown> = {}) => experience({ videos: experience().videos.slice(0, 2), ...over })

const product = (id: number) => ({
  id,
  brand: 'Faves',
  title: `Product ${id}`,
  price: { amount: 100 + id, currency_code: 'NOK' },
  images: [{ url: `https://cdn.test/${id}.jpg` }],
  variants: [],
  options: [],
})
const products = [1, 2, 3, 4, 5, 6].map((id) => product(id))

const events: Array<Record<string, any>> = []
const onAnalytics = (e: Event) => events.push((e as CustomEvent).detail)
let fetchMock: ReturnType<typeof vi.fn>
let getByIds: ReturnType<typeof vi.fn>
let play: ReturnType<typeof vi.fn>

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const isDocument = (url: unknown) => String(url).includes('/v2/experiences/')
const serve = (doc: unknown) => fetchMock.mockImplementation((url: unknown) => Promise.resolve(json(isDocument(url) ? doc : {})))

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
  fetchMock = vi.fn()
  serve(experience())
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
const active = (el: HTMLElement) => (el as unknown as { active: number }).active
/** The shape of the slide a screen above (-1) or below (1) the video on screen; 0: the one that has just come to rest. */
const slide = (el: HTMLElement, at: -1 | 0 | 1) => one(el, `.coming[data-at="${at}"]`)
const landed = (el: HTMLElement) => surface(el).hasAttribute('data-landed')

async function calm(el: HTMLElement, turns = 3) {
  for (let i = 0; i < turns; i++) await settle(el)
  return el
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** In the article. */
async function mountReel(props: Record<string, unknown> = {}) {
  const el = await mount<HTMLElement>('vio-reel', { experienceId: 7, ...props } as any)
  return calm(el, 5)
}
/** Covering the screen, 800 px high. */
async function feed(props: Record<string, unknown> = {}) {
  const el = await mountReel({ expanded: true, ...props })
  surface(el).getBoundingClientRect = () => ({ height: 800, width: 450, top: 0, left: 0, right: 450, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
  return el
}
const pointer = (el: HTMLElement, type: string, y: number) => {
  const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: 100, clientY: y, button: 0 }) as MouseEvent & { pointerId: number; isPrimary: boolean }
  Object.defineProperty(ev, 'pointerId', { value: 1 })
  Object.defineProperty(ev, 'isPrimary', { value: true })
  surface(el).dispatchEvent(ev)
}
/** The strip has come to rest. */
const rest = async (el: HTMLElement) => {
  await wait(REEL_SETTLE_MS + 100)
  return calm(el)
}
/** A finger that goes from `from` to `to` and lets go, and the strip coming to rest. */
const swipe = async (el: HTMLElement, from: number, to: number) => {
  pointer(el, 'pointerdown', from)
  pointer(el, 'pointermove', from + Math.sign(to - from) * 10)
  pointer(el, 'pointermove', to)
  pointer(el, 'pointerup', to)
  return rest(el)
}
/** A video that is asked to play has no frame until the test says so (as on a slow connection, or one not readied ahead). */
const still = () => play.mockReturnValue(new Promise(() => {}))
const forward = (el: HTMLElement) => swipe(el, 600, 380)
const back = (el: HTMLElement) => swipe(el, 200, 420)

/** Every style of the reel, as one text, without its comments. */
const css = (VioReel.styles as unknown as Array<{ cssText: string }>)
  .map((sheet) => sheet.cssText)
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')
/** The innermost rules, in order — selectors, declarations — each with the at-rules it sits in. */
const rules = (() => {
  const out: Array<{ selectors: string[]; body: string; at: number; inside: string[] }> = []
  const open: Array<{ head: string; at: number; body: number }> = []
  let from = 0
  for (let i = 0; i < css.length; i++) {
    const c = css[i]
    if (c === '{') {
      open.push({ head: css.slice(from, i).trim().replace(/\s+/g, ' '), at: from, body: i + 1 })
      from = i + 1
    } else if (c === '}') {
      const rule = open.pop()!
      const body = css.slice(rule.body, i)
      if (!body.includes('{')) {
        out.push({ selectors: rule.head.split(',').map((s) => s.trim()), body, at: rule.at, inside: open.map((o) => o.head) })
      }
      from = i + 1
    } else if (c === ';') from = i + 1
  }
  return out
})()
/** What the last rule with exactly this selector says for a property — the one that wins. */
const says = (selector: string, property: string): string | undefined => {
  let value: string | undefined
  for (const rule of rules) {
    if (!rule.selectors.includes(selector)) continue
    for (const declaration of rule.body.split(';')) {
      const colon = declaration.indexOf(':')
      if (colon > 0 && declaration.slice(0, colon).trim() === property) value = declaration.slice(colon + 1).trim().replace(/\s+/g, ' ')
    }
  }
  return value
}
/** The part of the styles a reader who asked for less motion never gets. */
const motionFrom = css.indexOf('@keyframes vio-reel-out-a')
const calmCss = css.slice(css.indexOf('.coming {'), motionFrom)
const motionCss = css.slice(motionFrom)

describe('vio-reel — the video that comes in brings the shape of what is around it (Angelo, 2026-12-10)', () => {
  it('in the feed the slide above and the slide below carry the shape of their video: whose it is, as many cards as it has, the bar, the frame’s buttons', async () => {
    const el = await feed()
    expect(active(el)).toBe(0)

    // Below: the second video, with its one card.
    const below = slide(el, 1)!
    expect(below.style.top).toBe('100%')
    expect(below.querySelectorAll('.coming-top .coming-head .coming-logo')).toHaveLength(1)
    expect(below.querySelectorAll('.coming-names .sk-whose')).toHaveLength(1)
    // The title: a line, and a second one for a title that takes two.
    expect(below.querySelectorAll('.coming-names .coming-title .sk')).toHaveLength(2)
    expect(below.querySelectorAll('.coming-rail .coming-card')).toHaveLength(1)
    expect(below.querySelectorAll('.coming-label .sk-count')).toHaveLength(0)
    expect(below.querySelectorAll('.coming-bar .sk')).toHaveLength(3)
    expect(below.querySelectorAll('.coming-controls .coming-ctrl')).toHaveLength(3)
    expect(below.querySelectorAll('.coming-nav .coming-ctrl')).toHaveLength(2)
    expect(below.querySelectorAll('.coming-nav .sk-pos')).toHaveLength(1)
    // Above: the third (the videos are a ring), with its two cards and their count.
    const above = slide(el, -1)!
    expect(above.style.top).toBe('-100%')
    expect(above.querySelectorAll('.coming-rail .coming-card')).toHaveLength(2)
    expect(above.querySelectorAll('.coming-label .sk-label')).toHaveLength(1)
    expect(above.querySelectorAll('.coming-label .sk-count')).toHaveLength(1)
    // Each card: its photo's block and the blocks of its brand, name, price, price before and two tags.
    for (const card of all(el, '.coming-card')) {
      expect(card.querySelectorAll('.coming-img')).toHaveLength(1)
      expect(card.querySelectorAll('.coming-txt .sk-set .sk')).toHaveLength(6)
    }
    // The video on screen has no shape of its own: its parts are there.
    expect(slide(el, 0)).toBeNull()
    expect(landed(el)).toBe(false)
  })

  it('the shapes are the slide’s, beside the players: three players as before, none inside a shape', async () => {
    const el = await feed()
    const track = one(el, '.track')!
    expect(all(el, 'video.media')).toHaveLength(3)
    for (const shape of all(el, '.coming')) {
      expect(shape.parentElement).toBe(track)
      expect(shape.querySelector('video')).toBeNull()
    }
  })

  it('nothing of a shape is content: not read, not tappable, not a card of the row, not watched', async () => {
    const el = await feed()
    const shapes = all(el, '.coming')
    expect(shapes).toHaveLength(2)
    for (const shape of shapes) {
      expect(shape.getAttribute('aria-hidden')).toBe('true')
      expect(shape.querySelectorAll('button, a, input, img, video, [tabindex], [role], [data-vio-cta], [data-product], [aria-label]')).toHaveLength(0)
    }
    // The only words in one are its title's, which are never shown: they give the shape the title's lines.
    expect(slide(el, 1)!.textContent!.trim()).toBe('Bronzer')
    expect(slide(el, -1)!.textContent!.trim()).toBe('Kost og pudder')
    expect(says('.coming-title', 'visibility')).toBe('hidden')
    expect(says('.coming', 'pointer-events')).toBe('none')
    // The row of the video on screen is the only row, with its own cards; one head, one bar.
    expect(all(el, '.rail')).toHaveLength(1)
    expect(cards(el)).toHaveLength(3)
    expect(all(el, '.head')).toHaveLength(1)
    expect(all(el, '.seek, .seek-space')).toHaveLength(1)
    // Nothing watches a shape (what is seen and what is counted is the reel's and its cards').
    const watched = FakeIntersectionObserver.instances.flatMap((o) => o.observed)
    expect(watched.filter((target) => target.closest?.('.coming') || target.classList?.contains('coming'))).toHaveLength(0)
  })

  it('with two videos the other one is the one above and the one below', async () => {
    serve(two())
    const el = await feed()
    expect(slide(el, -1)!.querySelectorAll('.coming-card')).toHaveLength(1)
    expect(slide(el, 1)!.querySelectorAll('.coming-card')).toHaveLength(1)
    expect(slide(el, -1)!.textContent!.trim()).toBe('Bronzer')
    expect(slide(el, 1)!.textContent!.trim()).toBe('Bronzer')
  })

  it('the row’s shape stands on the product the video shows at its start, and that card has the mark', async () => {
    const el = await feed()
    // The third video shows its second product first.
    const above = slide(el, -1)!
    const shapes = Array.from(above.querySelectorAll('.coming-card'))
    expect(shapes.map((card) => card.classList.contains('current'))).toEqual([false, true])
    expect((above.querySelector('.coming-rail') as HTMLElement).getAttribute('style')).toBe('--_k:1;--_n:2')
    // The second shows its first: the row is at its start.
    const below = slide(el, 1)!
    expect(Array.from(below.querySelectorAll('.coming-card')).map((card) => card.classList.contains('current'))).toEqual([true])
    expect((below.querySelector('.coming-rail') as HTMLElement).getAttribute('style') ?? '').toBe('')
  })

  it('a video whose products the catalogue does not know has no row: only whose it is and the bar', async () => {
    getByIds.mockResolvedValue(products.filter((p) => p.id !== 4))
    const el = await feed()
    const below = slide(el, 1)!
    expect(below.querySelector('.coming-carousel')).toBeNull()
    expect(below.querySelector('.coming-bottom')!.classList.contains('bare')).toBe(true)
    expect(below.querySelectorAll('.coming-bar .sk')).toHaveLength(3)
    expect(below.querySelectorAll('.coming-logo')).toHaveLength(1)
  })
})

describe('vio-reel — only where a change of video is something to see (Angelo, 2026-12-10)', () => {
  it('in the article: none', async () => {
    const el = await mountReel()
    expect(cards(el)).toHaveLength(3)
    expect(all(el, '.coming')).toHaveLength(0)
    // The video changes there (the arrows): an arrival like before, not a landing.
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    await calm(el)
    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(false)
    expect(all(el, '.coming')).toHaveLength(0)
    expect(all(el, '.card .sk-set')).toHaveLength(0)
  })

  it('one below the other: none', async () => {
    serve(experience({ player: { fullscreen: false, opens: 'view' } }))
    const el = await mountReel()
    expect(all(el, '.surface')).toHaveLength(3)
    expect(all(el, '.coming')).toHaveLength(0)
    expect(all(el, '.surface[data-landed]')).toHaveLength(0)
  })

  it('a single video, even covering the screen: none', async () => {
    serve(experience({ videos: experience().videos.slice(0, 1) }))
    const el = await feed()
    expect((el as unknown as { expanded: boolean }).expanded).toBe(true)
    expect(all(el, 'video.media')).toHaveLength(1)
    expect(all(el, '.coming')).toHaveLength(0)
  })

  it('leaving the feed takes them away, and the mark of a landing with them', async () => {
    const el = await feed()
    await forward(el)
    expect(landed(el)).toBe(true)
    ;(one(el, '.ctrl.expand') as HTMLButtonElement).click()
    await calm(el)
    expect(el.hasAttribute('data-expanded')).toBe(false)
    expect(all(el, '.coming')).toHaveLength(0)
    expect(landed(el)).toBe(false)
    expect(all(el, '.card .sk-set')).toHaveLength(0)
  })
})

describe('vio-reel — the strip is moved by hand: a drag changes nothing in the shapes (Angelo, 2026-12-10)', () => {
  it('while the finger drags, nothing is drawn anew and no shape is touched: only the strip’s own place changes', async () => {
    const el = await feed()
    const before = all(el, '.coming')
    const seen: MutationRecord[] = []
    const watcher = new MutationObserver((records) => seen.push(...records))
    watcher.observe(root(el), { subtree: true, childList: true, attributes: true, characterData: true })

    pointer(el, 'pointerdown', 600)
    pointer(el, 'pointermove', 590)
    pointer(el, 'pointermove', 480)
    pointer(el, 'pointermove', 360)
    await calm(el)
    seen.push(...watcher.takeRecords())
    watcher.disconnect()

    // The strip moved…
    expect(one(el, '.track')!.style.transform).toContain('translate3d')
    // …and that is all that changed: its own style.
    expect(seen.length).toBeGreaterThan(0)
    for (const record of seen) {
      expect(record.type).toBe('attributes')
      expect(record.attributeName).toBe('style')
      expect((record.target as HTMLElement).classList.contains('track')).toBe(true)
    }
    expect(all(el, '.coming')).toEqual(before)
    pointer(el, 'pointercancel', 360)
    await rest(el)
    expect(active(el)).toBe(0)
    expect(landed(el)).toBe(false)
  })

  it('nothing of a slide’s shape moves or is timed: the shapes are still, whatever the reader asked', () => {
    // No highlight sweeps a slide's card, and nothing of a slide is animated or eased — but the going-out after a landing.
    expect(css).not.toMatch(/\.coming-card[^{,]*::before/)
    const moving = rules.filter((rule) => /(^|;)\s*(animation|animation-name|transition)\s*:/.test(rule.body) && rule.selectors.some((s) => s.includes('.coming')))
    expect(moving.map((rule) => rule.selectors.join(', '))).toEqual(['.coming .sk', '.coming.gone, .seek-under'])
    expect(says('.coming .sk', 'transition')).toBe('none')
    expect(says('.coming .sk', 'opacity')).toBe('1')
    // Nor does one cost more than its video: no blur of what is behind it.
    for (const rule of rules.filter((r) => r.selectors.some((s) => s.includes('.coming')))) expect(rule.body).not.toMatch(/backdrop-filter/)
  })
})

describe('vio-reel — the strip comes to rest: the real parts take the shapes’ places (Angelo, 2026-12-10)', () => {
  it('forward: the surface says so, the cards stand with their shapes under their text, and the slide’s shapes over the video go out', async () => {
    const el = await feed()
    await forward(el)

    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(true)
    // The real card, there to tap from the first frame…
    const row = cards(el)
    expect(row).toHaveLength(1)
    expect(row[0]!.dataset.product).toBe('4')
    expect((row[0] as HTMLButtonElement).disabled).toBe(false)
    expect(row[0]!.hasAttribute('aria-hidden')).toBe(false)
    expect(row[0]!.classList.contains('loading')).toBe(false)
    expect(row[0]!.querySelector('.n')!.textContent).toBe('Product 4')
    // …with its shapes under its text, to go as the text comes.
    expect(row[0]!.querySelectorAll('.txt .sk-set .sk')).toHaveLength(6)
    // The shapes of the slide that landed, over the video: whose it is, the heading, the buttons — not its cards
    // (the real ones stand there), nor its bar (the surface keeps it, see below).
    const gone = slide(el, 0)!
    expect(gone.classList.contains('gone')).toBe(true)
    expect(gone.style.top).toBe('0%')
    expect(gone.getAttribute('aria-hidden')).toBe('true')
    expect(gone.querySelectorAll('.coming-card')).toHaveLength(0)
    expect(gone.querySelectorAll('.coming-bar .sk')).toHaveLength(0)
    expect(gone.querySelectorAll('.coming-logo, .sk-whose, .coming-title, .sk-label, .coming-controls .coming-ctrl, .coming-nav .coming-ctrl')).toHaveLength(9)
    // The slides around it are the new neighbours': the third video below, the first above.
    expect(slide(el, 1)!.querySelectorAll('.coming-card')).toHaveLength(2)
    expect(slide(el, -1)!.querySelectorAll('.coming-card')).toHaveLength(3)
    // The real parts are the only ones of their kind.
    expect(all(el, '.head')).toHaveLength(1)
    expect(all(el, '.rail')).toHaveLength(1)
  })

  it('the row does not come in again; what is on each card comes through its shape, and what was over the video goes out', () => {
    expect(says('.surface[data-landed] .carousel', 'animation')).toBe('none')
    expect(says('.surface[data-landed] .carousel-head', 'animation')).toMatch(/^vio-reel-in-a 220ms/)
    expect(says('.surface[data-landed] .card .b', 'animation')).toMatch(/^vio-reel-in-a 220ms/)
    expect(says('.surface[data-landed] .card .img img[data-in]', 'animation')).toMatch(/^vio-reel-in-a 220ms/)
    expect(says('.surface[data-landed] .card:not(.loading) .sk-set', 'animation')).toMatch(/^vio-reel-out-a 220ms/)
    expect(says('.coming.gone', 'animation')).toMatch(/^vio-reel-out-a 220ms/)
    // Out: from there to not there.
    expect(css).toMatch(/@keyframes vio-reel-out-a\s*\{\s*from\s*\{\s*opacity:\s*1;\s*visibility:\s*visible;\s*\}\s*\}/)
    expect(says('.coming.gone', 'opacity')).toBe('0')
    expect(says('.coming.gone', 'visibility')).toBe('hidden')
    // The shapes under a card's text, and its photo's block, are there from the landing's first frame: no wait.
    expect(says('.surface[data-landed] .card .sk-set .sk', 'opacity')).toBe('1')
    expect(css).toMatch(/@starting-style\s*\{\s*\.surface:not\(\[data-sk\]\):not\(\[data-landed\]\) \.card \.img/)
  })

  it('every landing starts anew: the other name of the fade, and the going-out drawn afresh', async () => {
    const el = await feed()
    await forward(el)
    const first = { name: surface(el).getAttribute('data-arrive'), gone: slide(el, 0) }
    await forward(el)
    expect(active(el)).toBe(2)
    expect(landed(el)).toBe(true)
    expect(surface(el).getAttribute('data-arrive')).not.toBe(first.name)
    expect(slide(el, 0)).not.toBe(first.gone)
    expect(all(el, '.coming.gone')).toHaveLength(1)
    // Under either name the same parts start again.
    for (const part of ['.carousel-head', '.card .b', '.card .prices', '.card .sale', '.card .free', '.card .now', '.card:not(.loading) .n', '.card .img img[data-in]']) {
      expect(says(`.surface[data-landed] ${part}`, 'animation'), part).toMatch(/^vio-reel-in-a /)
      expect(says(`.surface[data-landed][data-arrive="b"] ${part}`, 'animation-name'), part).toBe('vio-reel-in-b')
    }
    expect(says('.surface[data-landed][data-arrive="b"] .card:not(.loading) .sk-set', 'animation-name')).toBe('vio-reel-out-b')
  })

  it('back, and across the turn: from the first video to the last, with the last one’s row', async () => {
    const el = await feed()
    await back(el)
    expect(active(el)).toBe(2)
    expect(landed(el)).toBe(true)
    expect(cards(el).map((card) => card.dataset.product)).toEqual(['5', '6'])
    expect(all(el, '.card .txt .sk-set')).toHaveLength(2)
    expect(slide(el, 0)!.textContent!.trim()).toBe('Kost og pudder')
    // On, across the turn again: the first.
    await forward(el)
    expect(active(el)).toBe(0)
    expect(landed(el)).toBe(true)
    expect(all(el, '.card .txt .sk-set')).toHaveLength(3)
  })

  it('by the buttons', async () => {
    const el = await feed()
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    await rest(el)
    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(true)
    expect(slide(el, 0)).not.toBeNull()
    ;(one(el, '.ctrl.prev') as HTMLButtonElement).click()
    await rest(el)
    expect(active(el)).toBe(0)
    expect(landed(el)).toBe(true)
  })

  it('a video that ends by itself hands over the same way', async () => {
    const el = await feed()
    ;(root(el).querySelector('video[data-index="0"]') as HTMLVideoElement).dispatchEvent(new Event('ended'))
    await rest(el)
    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(true)
    expect(all(el, '.card .txt .sk-set')).toHaveLength(1)
    expect(slide(el, 0)!.classList.contains('gone')).toBe(true)
  })

  it('a card whose product is not here yet goes on as its shape, and gives way when the product comes', async () => {
    let arrive!: (list: unknown) => void
    getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const el = await feed()
    // While the catalogue answers, a slide has the shape of every product of its video.
    expect(slide(el, 1)!.querySelectorAll('.coming-card')).toHaveLength(1)
    await forward(el)
    expect(landed(el)).toBe(true)
    const waiting = cards(el)
    expect(waiting).toHaveLength(1)
    expect(waiting[0]!.classList.contains('loading')).toBe(true)
    expect((waiting[0] as HTMLButtonElement).disabled).toBe(true)
    expect(waiting[0]!.querySelectorAll('.sk-set .sk')).toHaveLength(6)
    // Its blocks are there at once (the slide's shape stood there a frame before), its photo's too.
    expect(says('.surface[data-landed] .card.loading .img', 'background')).toBe('var(--_sk)')

    arrive(products)
    await calm(el)
    const card = cards(el)[0]!
    expect(card).toBe(waiting[0])
    expect(card.classList.contains('loading')).toBe(false)
    expect(card.querySelector('.n')!.textContent).toBe('Product 4')
    expect(card.querySelectorAll('.sk-set .sk')).toHaveLength(6)
  })

  it('the bar: its shape goes on in the bar’s room, there at once, until the video has a frame; then it goes out under the bar', async () => {
    const el = await feed()
    still()
    await forward(el)
    // No frame yet (this video was not readied): the two times and the line, where the slide showed them.
    expect(surface(el).getAttribute('data-status')).toBe('loading')
    expect(all(el, '.seek')).toHaveLength(0)
    expect(all(el, '.seek-space .sk')).toHaveLength(3)
    expect(one(el, '.seek-space')!.getAttribute('aria-hidden')).toBe('true')
    expect(says('.surface[data-landed] .seek-space .sk', 'opacity')).toBe('1')
    expect(all(el, '.seek-under')).toHaveLength(0)

    root(el).querySelector('video[data-index="1"]')!.dispatchEvent(new Event('loadeddata'))
    await calm(el)
    // The bar is there, with its shape under it on its way out: drawn with the bar, so it starts by itself.
    expect(all(el, '.seek')).toHaveLength(1)
    expect(all(el, '.seek-space')).toHaveLength(0)
    const under = one(el, '.seek-under')!
    expect(under.getAttribute('aria-hidden')).toBe('true')
    expect(under.querySelectorAll('.sk')).toHaveLength(3)
    expect(under.nextElementSibling).toBe(one(el, '.seek'))
    expect(says('.seek-under', 'animation')).toMatch(/^vio-reel-out-a 220ms/)
    expect(says('.seek-under', 'opacity')).toBe('0')
    expect(says('.seek-under', 'visibility')).toBe('hidden')
    expect(says('.seek-under', 'pointer-events')).toBe('none')
    expect(says('.seek-under', 'position')).toBe('absolute')

    // The next landing has its own.
    await forward(el)
    expect(all(el, '.seek-under')).toHaveLength(0)
    expect(all(el, '.seek-space .sk')).toHaveLength(3)
    root(el).querySelector('video[data-index="2"]')!.dispatchEvent(new Event('loadeddata'))
    await calm(el)
    expect(one(el, '.seek-under')).not.toBe(under)
  })

  it('a video that fails after a landing shows no bar’s shape: nothing is on its way', async () => {
    const el = await feed()
    still()
    await forward(el)
    expect(all(el, '.seek-space .sk')).toHaveLength(3)
    const video = root(el).querySelector('video[data-index="1"]') as HTMLVideoElement
    Object.defineProperty(video, 'error', { configurable: true, get: () => ({ code: 4 }) })
    video.dispatchEvent(new Event('error'))
    await calm(el)
    expect(surface(el).getAttribute('data-status')).toBe('error')
    expect(all(el, '.seek-space .sk')).toHaveLength(0)
    expect(all(el, '.seek-under')).toHaveLength(0)
  })

  it('outside a landing the bar has no shape under it', async () => {
    const el = await feed()
    root(el).querySelector('video[data-index="0"]')!.dispatchEvent(new Event('loadeddata'))
    await calm(el)
    expect(all(el, '.seek')).toHaveLength(1)
    expect(all(el, '.seek-under')).toHaveLength(0)
  })

  it('the first video of a reel that takes the screen is not a landing', async () => {
    const el = await feed()
    expect(landed(el)).toBe(false)
    expect(slide(el, 0)).toBeNull()
    expect(all(el, '.coming.gone')).toHaveLength(0)
  })
})

describe('vio-reel — a reader who asked for less motion: still shapes, no fade (Angelo, 2026-12-10)', () => {
  it('the shapes are there under the finger, and at rest the real parts are — nothing fades', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduced-motion/.test(q), addEventListener() {}, removeEventListener() {} }))
    const el = await feed()
    expect(all(el, '.coming')).toHaveLength(2)
    pointer(el, 'pointerdown', 600)
    pointer(el, 'pointermove', 590)
    pointer(el, 'pointermove', 380)
    // The strip follows the finger for them too: the slide below is seen, with its shape.
    expect(one(el, '.track')!.style.transform).toContain('translate3d')
    expect(slide(el, 1)!.querySelectorAll('.coming-card')).toHaveLength(1)
    pointer(el, 'pointerup', 380)
    // No slide to rest: the video is there.
    await calm(el)
    expect(active(el)).toBe(1)
    expect(cards(el)).toHaveLength(1)
    expect((cards(el)[0] as HTMLButtonElement).disabled).toBe(false)
    // Their video is not started for them, and has no frame yet: the bar's shape stands in the bar's room, as it did
    // on the slide — nothing asked for it but the landing.
    expect(play).not.toHaveBeenCalled()
    expect(surface(el).getAttribute('data-status')).toBe('loading')
    expect(all(el, '.seek')).toHaveLength(0)
    expect(all(el, '.seek-space .sk')).toHaveLength(3)
  })

  it('every fade of a landing is only for a reader who did not ask for less: without it the slide’s shapes are gone and the real parts are there', () => {
    expect(css.slice(motionFrom)).toContain('@media (prefers-reduced-motion: no-preference)')
    // Before the motion block: no animation, no easing — for the slides or for a landing.
    expect(calmCss).toContain('.coming.gone { opacity: 0; visibility: hidden; }')
    expect(calmCss).not.toMatch(/animation\s*:/)
    expect(calmCss).not.toMatch(/transition\s*:(?!\s*none)/)
    // Every animated rule of a landing sits inside that block.
    const fades = rules.filter(
      (r) =>
        /\b(?:animation(?:-name)?|transition)\s*:(?!\s*none)/.test(r.body) &&
        r.selectors.some((s) => s.includes('[data-landed]') || s.includes('.coming') || s.includes('.seek-under')),
    )
    // What goes out over the video and under the bar; what comes in, under either name; the shapes under a card's text, under either name.
    expect(fades).toHaveLength(5)
    for (const rule of fades) {
      expect(rule.inside.some((head) => /^@media \(prefers-reduced-motion: no-preference\)$/.test(head)), rule.selectors[0]).toBe(true)
    }
    // Under a card's text the shapes are not there once the text is (they only show on their way out).
    expect(says('.card:not(.loading) .sk-set', 'opacity')).toBe('0')
  })
})

describe('vio-reel — the shapes take the real parts’ places: the same numbers (Angelo, 2026-12-10)', () => {
  // The real part, its shape on a slide, and what the two must say alike.
  const pairs: Array<[string, string, string[]]> = [
    ['.top', '.coming-top', ['position', 'left', 'right', 'top', 'display', 'align-items', 'justify-content', 'gap', 'padding', 'padding-top']],
    ['.head', '.coming-head', ['min-width', 'flex', 'display', 'align-items', 'gap', 'padding-top']],
    ['.logo', '.coming-logo', ['flex', 'width', 'height', 'border-radius']],
    ['.title', '.coming-title', ['display', '-webkit-line-clamp', '-webkit-box-orient', 'overflow', 'font-family', 'font-size', 'line-height']],
    ['.controls', '.coming-controls', ['display', 'gap', 'flex']],
    ['.ctrl', '.coming-ctrl', ['width', 'height', 'border-radius']],
    ['.nav', '.coming-nav', ['position', 'right', 'top', 'transform', 'display', 'flex-direction', 'align-items', 'gap']],
    ['.shade-top', '.coming-shade', ['position', 'left', 'right', 'top', 'height']],
    ['.bottom', '.coming-bottom', ['position', 'left', 'right', 'bottom']],
    ['.bottom.bare', '.coming-bottom.bare', ['padding-top', 'background']],
    ['.blur-bottom', '.coming-band', ['position', 'left', 'right', 'bottom', 'top']],
    ['.carousel', '.coming-carousel', ['position', 'padding']],
    ['.carousel-head', '.coming-label', ['display', 'height', 'align-items', 'justify-content', 'padding', 'margin-bottom']],
    ['.rail', '.coming-rail', ['display', 'gap', 'padding']],
    ['.card', '.coming-card', ['position', 'flex', 'width', 'max-width', 'height', 'display', 'padding', 'background', 'border-radius']],
    ['.card.current::after', '.coming-card.current::after', ['content', 'position', 'inset', 'border', 'border-radius', 'opacity']],
    ['.card .img', '.coming-img', ['flex', 'align-self', 'width', 'height']],
    ['.card .txt', '.coming-txt', ['position', 'min-width', 'flex', 'padding']],
    ['.seek-space', '.coming-bar', ['display', 'align-items', 'gap', 'height', 'padding', 'padding-bottom']],
  ]
  it.each(pairs)('%s and %s', (real, shape, properties) => {
    for (const property of properties) {
      expect(says(real, property), `${real} { ${property} }`).toBeDefined()
      expect(says(shape, property), `${shape} { ${property} }`).toBe(says(real, property))
    }
  })

  it('a card’s shape is a card’s height, and its row is that high with or without its cards (the heading keeps its place over a row that has gone real)', () => {
    expect(says('.coming-rail', 'height')).toBe(says('.card', 'height'))
    expect(says('.coming-rail', 'overflow')).toBe('hidden')
  })

  it('the buttons’ discs are the buttons’ ground, the top shade the frame’s, and the band behind the cards the blurred band’s tint, without the blur', () => {
    expect(says('.coming-ctrl', 'background')).toBe('rgba(20,20,20,.55)')
    expect(says('.ctrl', 'background')).toContain('rgba(20,20,20,.55)')
    expect(says('.coming-shade', 'background')).toContain('linear-gradient(to bottom, rgba(0,0,0,.5), rgba(0,0,0,.2) 50%, transparent)')
    expect(says('.shade-top', 'background')).toBe('linear-gradient(to bottom, rgba(0,0,0,.5), rgba(0,0,0,.2) 50%, transparent)')
    expect(css).toMatch(/\.blur-top, \.blur-bottom \{ background: rgba\(0,0,0,\.28\);/)
    expect(css).toMatch(/\.coming-band \{[^}]*background: linear-gradient\(to top, rgba\(0,0,0,\.28\) 55%/)
    expect(css).toMatch(/\.coming-shade \{[^}]*radial-gradient\(120% 100% at 0 0, rgba\(0,0,0,\.28\) 30%, transparent 72%\) 0 0 \/ 85% 100% no-repeat/)
    // Where the browser has no blur the real bands are darker instead: so are the slide's.
    const noBlur = css.slice(css.lastIndexOf('@supports not ((backdrop-filter: blur(1px))'))
    expect(noBlur).toMatch(/\.coming-band \{[^}]*rgba\(0,0,0,\.62\) 55%/)
    expect(noBlur).toMatch(/\.coming-shade \{[^}]*rgba\(0,0,0,\.4\) 30%/)
    expect(css).toMatch(/\.blur-top \{ background: rgba\(0,0,0,\.4\); \}\s*\.blur-bottom \{ background: rgba\(0,0,0,\.62\); \}/)
  })

  it('the row’s shape stands where the real row goes: on the card shown first, as far as the row can go', () => {
    const margin = says('.coming-card:first-child', 'margin-left')!
    // k cards and their gaps to the left, never past the row's end (its cards, their gaps, less the row's own width).
    expect(margin).toBe('calc(-1 * min(var(--_k, 0) * (var(--_w) + 10px), max(0px, var(--_n, 1) * var(--_w) + (var(--_n, 1) - 1) * 10px - 100%)))')
    expect(says('.coming-card:first-child', '--_w')).toBe(`min(${says('.card', 'width')}, ${says('.card', 'max-width')})`)
    expect(says('.rail', 'gap')).toBe('10px')
  })
})

/**
 * What the flow of the last test below sent on 2026-12-10 before a slide had a
 * shape: that same test, run on the code of that morning.
 */
const SENT_BEFORE = ['cta_click reel_swipe_next', 'view_item_list bronzer', 'cta_click reel_prev', 'component_impression']

describe('vio-reel — the landing is not later, a tap answers as before, and no event changes (Angelo, 2026-12-10)', () => {
  /** Each event by name; a tap with its button, a video event with its video. */
  const sent = () => events.map((event) => [event.name, event.context?.cta ?? event.context?.video_id ?? event.props?.video_id ?? ''].filter(Boolean).join(' '))

  it('the strip comes to rest when it did: its own time, nothing added', async () => {
    const el = await feed()
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    await wait(REEL_SETTLE_MS - 60)
    expect(active(el)).toBe(0)
    await wait(60 + 20 + 40)
    await calm(el)
    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(true)
  })

  it('a card answers a tap from the landing’s first frame', async () => {
    const el = await feed()
    const opened: Array<Record<string, unknown>> = []
    el.addEventListener('vio:product-click', (e) => opened.push((e as CustomEvent).detail))
    await forward(el)
    cards(el)[0]!.click()
    expect(opened).toHaveLength(1)
    expect(opened[0]!.productId).toBe('4')
  })

  describe('with the page’s analytics running', () => {
    beforeEach(() => Vio.analytics.start({ host: 'replit' }))
    afterEach(() => Vio.analytics.stop())

    it('a change of video in the feed sends what it sent before the shapes, in the same order — and nothing names a shape', async () => {
      const el = await feed()
      FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
      await calm(el)
      const starts = async (index: number) => {
        const video = root(el).querySelector(`video[data-index="${index}"]`)!
        for (const type of ['loadeddata', 'play', 'playing']) video.dispatchEvent(new Event(type))
        await calm(el)
      }
      await starts(0)
      events.length = 0

      // A finger to the next video, which starts; the button back; a video that ends by itself.
      await forward(el)
      await starts(1)
      ;(one(el, '.ctrl.prev') as HTMLButtonElement).click()
      await rest(el)
      await starts(0)
      root(el).querySelector('video[data-index="0"]')!.dispatchEvent(new Event('ended'))
      await rest(el)

      expect(sent()).toEqual(SENT_BEFORE)
      expect(JSON.stringify(events)).not.toMatch(/coming|landed|skeleton|shape/i)
    })
  })
})
