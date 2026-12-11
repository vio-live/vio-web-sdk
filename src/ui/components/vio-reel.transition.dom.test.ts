// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { resetCommerceShell } from '../commerce-shell.js'
import { REEL_SETTLE_MS } from '../reel-swipe.js'
import { resetWarmPhotos } from './reel-arrive.js'
import { VioReel } from './vio-reel.js'

/**
 * `<vio-reel>`: from one video to the next (Angelo, 2026-12-10). First the
 * slide that came in carried the shape of what its video has around it; then,
 * having tried that on his phone: «no me convence, no podemos hacer que lo del
 * skeleton se quede sobre el vídeo?» … «lo que quiero es que sea súper
 * smooth». One rule per test:
 *   · the frame stays: in the feed only the videos are in the strip a finger
 *     moves; the shades, whose video it is, the buttons, the cards and the bar
 *     sit over it, on the surface;
 *   · the shapes of the video before and of the video after are drawn with the
 *     surface, not shown, and none of it is content — nothing of the frame's
 *     own has a shape;
 *   · only where a change of video is something to see: nothing in the
 *     article, nothing one below the other, nothing for a single video;
 *   · the strip is moved by hand, and so is the frame: a gesture draws nothing
 *     anew — the surface says which way the strip moves, and the styles do the
 *     rest, with opacity alone; the blur gives way to a plain shade; the
 *     buttons stay as they are, and work;
 *   · a gesture taken back gets the video's own parts back, as they were;
 *   · when the strip comes to rest the real parts stand where the shapes stood
 *     — forward, back, across the turn, by the buttons, and when a video ends
 *     by itself;
 *   · a reader who asked for less motion gets the same, with nothing eased;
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
/** The shapes of what the video before (-1) or after (1) the one on screen has around it; 0: of the one that has just come to rest. */
const slide = (el: HTMLElement, at: -1 | 0 | 1) => one(el, `.coming[data-at="${at}"]`)
const landed = (el: HTMLElement) => surface(el).hasAttribute('data-landed')
/** What the surface says, by hand, while the strip moves: which way, and whether the change is eased. */
const moving = (el: HTMLElement) => surface(el).getAttribute('data-moving')
const eased = (el: HTMLElement) => surface(el).hasAttribute('data-ease')
/** Every mark the reel puts on a surface by hand. */
const BY_HAND = ['data-moving', 'data-moving-bare', 'data-ease']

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
const pointer = (el: HTMLElement, type: string, y: number, x = 100, on: HTMLElement = surface(el)) => {
  const ev = new MouseEvent(type, { bubbles: true, composed: true, clientX: x, clientY: y, button: 0 }) as MouseEvent & { pointerId: number; isPrimary: boolean }
  Object.defineProperty(ev, 'pointerId', { value: 1 })
  Object.defineProperty(ev, 'isPrimary', { value: true })
  on.dispatchEvent(ev)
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
/** Every rule that names what the surface says by hand. */
const byHand = rules.filter((rule) => rule.selectors.some((s) => /\[data-(?:moving|ease)/.test(s)))
/** Is a rule only for a reader who did not ask for less motion? */
const forMotion = (rule: { inside: string[] }) => rule.inside.some((head) => /^@media \(prefers-reduced-motion: no-preference\)$/.test(head))
/** The part of the styles a reader who asked for less motion never gets. */
const motionFrom = css.indexOf('@keyframes vio-reel-out-a')
const calmCss = css.slice(css.indexOf('.coming {'), motionFrom)

describe('vio-reel — the frame stays: only the videos are in the strip (Angelo, 2026-12-10)', () => {
  it('in the feed the strip holds the three players and what is drawn on a video; the shades, whose it is, the buttons, the cards and the bar sit over it, on the surface', async () => {
    const el = await feed()
    const s = surface(el)
    const track = one(el, '.track')!
    expect(track.parentElement).toBe(s)
    const players = all(el, 'video.media')
    expect(players).toHaveLength(3)
    for (const player of players) expect(player.parentElement).toBe(track)
    expect(one(el, '.tap')!.parentElement).toBe(track)
    // The frame: each part once, a child of the surface, after the strip.
    for (const part of ['.shade-top', '.blur-top', '.top', '.nav', '.bottom']) {
      const found = all(el, part)
      expect(found, part).toHaveLength(1)
      expect(found[0]!.parentElement, part).toBe(s)
      expect(track.compareDocumentPosition(found[0]!) & Node.DOCUMENT_POSITION_FOLLOWING, part).toBeTruthy()
    }
    expect(track.querySelectorAll('.head, .controls, .ctrl, .pos, .carousel, .card, .blur-bottom, .seek, .seek-space, .coming')).toHaveLength(0)
    expect(one(el, '.top > .head')).not.toBeNull()
    expect(all(el, '.top > .controls > .ctrl')).toHaveLength(3)
    expect(all(el, '.nav > .ctrl')).toHaveLength(2)
    expect(one(el, '.bottom > .carousel > .rail')).not.toBeNull()
    expect(one(el, '.bottom > .seek, .bottom > .seek-space')).not.toBeNull()
  })

  it('a finger moves the strip, and nothing of the frame', async () => {
    const el = await feed()
    pointer(el, 'pointerdown', 600)
    pointer(el, 'pointermove', 590)
    pointer(el, 'pointermove', 380)
    expect(one(el, '.track')!.style.transform).toBe('translate3d(0,-220px,0)')
    for (const part of all(el, '.shade-top, .blur-top, .top, .nav, .bottom, .coming')) expect(part.getAttribute('style') ?? '', part.className).not.toMatch(/transform|top\s*:/)
    expect(says('.track', 'will-change')).toBe('transform')
    // The shapes are not on the strip any more: none is put a screen above or below.
    expect(css).not.toMatch(/\.coming\[data-at[^{]*\{[^}]*\btop\s*:/)
    pointer(el, 'pointercancel', 380)
  })

  it('the surface is built the same way in the article…', async () => {
    const el = await mountReel()
    expect(one(el, '.top')!.parentElement).toBe(surface(el))
    expect(one(el, '.bottom')!.parentElement).toBe(surface(el))
    expect(one(el, '.track')!.querySelectorAll('.top, .bottom, .nav')).toHaveLength(0)
    expect(one(el, '.track > video.media')).not.toBeNull()
  })

  it('…and one below the other, in every video', async () => {
    serve(experience({ player: { fullscreen: false, opens: 'view' } }))
    const el = await mountReel()
    const surfaces = all(el, '.surface')
    expect(surfaces).toHaveLength(3)
    for (const s of surfaces) {
      expect(s.querySelector(':scope > .top')).not.toBeNull()
      expect(s.querySelector(':scope > .bottom')).not.toBeNull()
      expect(s.querySelector(':scope > .track > video.media')).not.toBeNull()
      expect(s.querySelector(':scope > .track .top, :scope > .track .bottom')).toBeNull()
    }
  })
})

describe('vio-reel — the neighbours’ shapes are drawn with the surface, and not shown (Angelo, 2026-12-10)', () => {
  it('the shape of the video after and of the video before: whose it is, as many cards as it has, the bar — and nothing of the frame’s own', async () => {
    const el = await feed()
    expect(active(el)).toBe(0)

    // After: the second video, with its one card.
    const below = slide(el, 1)!
    expect(below.parentElement).toBe(surface(el))
    expect(below.querySelectorAll('.coming-top .coming-head .coming-logo')).toHaveLength(1)
    expect(below.querySelectorAll('.coming-names .sk-whose')).toHaveLength(1)
    // The title: a line, and a second one for a title that takes two.
    expect(below.querySelectorAll('.coming-names .coming-title .sk')).toHaveLength(2)
    expect(below.querySelectorAll('.coming-rail .coming-card')).toHaveLength(1)
    expect(below.querySelectorAll('.coming-bar .sk')).toHaveLength(3)
    // One card: no count. And the row's heading is the reel's, the same over every row: it stays, and has no shape.
    expect(below.querySelectorAll('.coming-label')).toHaveLength(0)
    // Before: the third (the videos are a ring), with its two cards and their count.
    const above = slide(el, -1)!
    expect(above.parentElement).toBe(surface(el))
    expect(above.querySelectorAll('.coming-rail .coming-card')).toHaveLength(2)
    expect(above.querySelectorAll('.coming-label .sk-count')).toHaveLength(1)
    expect(above.querySelectorAll('.coming-label .sk-label')).toHaveLength(0)
    // Each card: its photo's block and the blocks of its brand, name, price, price before and two tags.
    for (const card of all(el, '.coming-card')) {
      expect(card.querySelectorAll('.coming-img')).toHaveLength(1)
      expect(card.querySelectorAll('.coming-txt .sk-set .sk')).toHaveLength(6)
    }
    // The frame's own — the sound, the bag, the close, the arrows and their count, the shades — has no shape: it stays.
    expect(all(el, '.coming-ctrl, .coming-controls, .coming-nav, .coming-shade, .coming-band, .sk-pos')).toHaveLength(0)
    expect(css).not.toMatch(/\.coming-(?:ctrl|controls|nav|shade)\b/)
    // Only the room the three buttons take, so the title wraps before them as the real one does.
    expect(below.querySelector('.coming-room')!.getAttribute('style')).toBe('--_c:3')
    expect(below.querySelector('.coming-room')!.childElementCount).toBe(0)
    // The video on screen has no shape of its own: its parts are there.
    expect(slide(el, 0)).toBeNull()
    expect(landed(el)).toBe(false)
  })

  it('at rest they are not there to see: only what the surface says by hand shows one of them', async () => {
    const el = await feed()
    for (const mark of BY_HAND) expect(surface(el).hasAttribute(mark), mark).toBe(false)
    expect(says('.coming', 'opacity')).toBe('0')
    expect(says('.coming', 'visibility')).toBe('hidden')
    expect(says('.coming', 'position')).toBe('absolute')
    expect(says('.coming', 'inset')).toBe('0')
    // Over every part of the frame, and out of the way of a finger.
    expect(Number(says('.coming', 'z-index'))).toBeGreaterThan(Number(says('.nav', 'z-index')))
    expect(says('.coming', 'pointer-events')).toBe('none')
    expect(says('.surface[data-moving="next"] .coming[data-at="1"]', 'opacity')).toBe('1')
    expect(says('.surface[data-moving="next"] .coming[data-at="1"]', 'visibility')).toBe('visible')
    expect(says('.surface[data-moving="prev"] .coming[data-at="-1"]', 'opacity')).toBe('1')
    expect(says('.surface[data-moving="prev"] .coming[data-at="-1"]', 'visibility')).toBe('visible')
    // No wait before a shape shows, and nothing sweeps it.
    expect(says('.coming .sk', 'opacity')).toBe('1')
    expect(says('.coming .sk', 'transition')).toBe('none')
    expect(css).not.toMatch(/\.coming-card[^{,]*::before/)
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
    expect(slide(el, 1)!.querySelector('.coming-title .coming-words')!.textContent).toBe('Bronzer')
    expect(says('.coming-words', 'visibility')).toBe('hidden')
    // The row of the video on screen is the only row, with its own cards; one head, one bar.
    expect(all(el, '.rail')).toHaveLength(1)
    expect(cards(el)).toHaveLength(3)
    expect(all(el, '.head')).toHaveLength(1)
    expect(all(el, '.seek, .seek-space')).toHaveLength(1)
    // Nothing watches a shape (what is seen and what is counted is the reel's and its cards').
    const watched = FakeIntersectionObserver.instances.flatMap((o) => o.observed)
    expect(watched.filter((target) => target.closest?.('.coming') || target.classList?.contains('coming'))).toHaveLength(0)
  })

  it('with two videos the other one is the one before and the one after', async () => {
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

  it('the row’s heading has a shape only where it is new: the video on screen has no row', async () => {
    getByIds.mockResolvedValue(products.filter((p) => p.id > 3))
    const el = await feed()
    expect(cards(el)).toHaveLength(0)
    expect(one(el, '.label')).toBeNull()
    expect(slide(el, 1)!.querySelectorAll('.coming-label .sk-label')).toHaveLength(1)
    expect(slide(el, 1)!.querySelectorAll('.coming-label .sk-count')).toHaveLength(0)
    expect(slide(el, -1)!.querySelectorAll('.coming-label .sk-label')).toHaveLength(1)
    expect(slide(el, -1)!.querySelectorAll('.coming-label .sk-count')).toHaveLength(1)
  })
})

describe('vio-reel — only where a change of video is something to see (Angelo, 2026-12-10)', () => {
  it('in the article: none, and the surface is told nothing by hand', async () => {
    const el = await mountReel()
    expect(cards(el)).toHaveLength(3)
    expect(all(el, '.coming')).toHaveLength(0)
    const said: string[] = []
    const watcher = new MutationObserver((records) => said.push(...records.map((r) => r.attributeName ?? '')))
    watcher.observe(surface(el), { attributes: true })
    // The video changes there (the arrows): an arrival like before, not a landing.
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    await calm(el)
    watcher.disconnect()
    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(false)
    expect(all(el, '.coming')).toHaveLength(0)
    expect(all(el, '.card .sk-set')).toHaveLength(0)
    expect(said.filter((name) => BY_HAND.includes(name))).toEqual([])
    // A finger there is the page's.
    pointer(el, 'pointerdown', 600)
    pointer(el, 'pointermove', 590)
    pointer(el, 'pointermove', 380)
    expect(moving(el)).toBeNull()
    pointer(el, 'pointerup', 380)
  })

  it('one below the other: none', async () => {
    serve(experience({ player: { fullscreen: false, opens: 'view' } }))
    const el = await mountReel()
    expect(all(el, '.surface')).toHaveLength(3)
    expect(all(el, '.coming')).toHaveLength(0)
    expect(all(el, '.surface[data-landed]')).toHaveLength(0)
    expect(all(el, '.surface[data-moving]')).toHaveLength(0)
  })

  it('a single video, even covering the screen: none', async () => {
    serve(experience({ videos: experience().videos.slice(0, 1) }))
    const el = await feed()
    expect((el as unknown as { expanded: boolean }).expanded).toBe(true)
    expect(all(el, 'video.media')).toHaveLength(1)
    expect(all(el, '.coming')).toHaveLength(0)
    pointer(el, 'pointerdown', 600)
    pointer(el, 'pointermove', 590)
    pointer(el, 'pointermove', 380)
    expect(moving(el)).toBeNull()
    pointer(el, 'pointerup', 380)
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

  it('leaving the feed while the strip is on its way: the surface says nothing any more', async () => {
    const el = await feed()
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    expect(moving(el)).toBe('next')
    ;(one(el, '.ctrl.expand') as HTMLButtonElement).click()
    await calm(el)
    expect(el.hasAttribute('data-expanded')).toBe(false)
    for (const mark of BY_HAND) expect(surface(el).hasAttribute(mark), mark).toBe(false)
    await rest(el)
    for (const mark of BY_HAND) expect(surface(el).hasAttribute(mark), mark).toBe(false)
    expect(landed(el)).toBe(false)
  })
})

describe('vio-reel — the strip is moved by hand, and so is the frame: a gesture draws nothing anew (Angelo, 2026-12-10)', () => {
  it('while the finger drags, nothing is drawn anew: the strip’s own place and what the surface says, told once — nothing else changes', async () => {
    const el = await feed()
    const before = { shapes: all(el, '.coming'), cards: cards(el), head: one(el, '.head') }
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

    // The strip moved, and the surface says which way…
    expect(one(el, '.track')!.style.transform).toContain('translate3d')
    expect(moving(el)).toBe('next')
    expect(eased(el)).toBe(true)
    // …and that is all that changed: the strip's own style, and the surface's marks — each told once, not for every move.
    const told = { style: 0, 'data-moving': 0, 'data-ease': 0 } as Record<string, number>
    for (const record of seen) {
      expect(record.type).toBe('attributes')
      const target = record.target as HTMLElement
      if (target.classList.contains('track')) expect(record.attributeName).toBe('style')
      else {
        expect(target).toBe(surface(el))
        expect(BY_HAND).toContain(record.attributeName)
      }
      told[record.attributeName!] = (told[record.attributeName!] ?? 0) + 1
    }
    expect(told.style).toBeGreaterThanOrEqual(3)
    expect(told['data-moving']).toBe(1)
    expect(told['data-ease']).toBe(1)
    expect(all(el, '.coming')).toEqual(before.shapes)
    expect(cards(el)).toEqual(before.cards)
    expect(one(el, '.head')).toBe(before.head)
    pointer(el, 'pointercancel', 360)
    await rest(el)
    expect(active(el)).toBe(0)
    expect(landed(el)).toBe(false)
  })

  it('the surface says which way: forward the next one’s shapes, back the previous one’s — and a finger that turns round swaps them at once', async () => {
    const el = await feed()
    pointer(el, 'pointerdown', 500)
    // Not yet read as up or down: nothing.
    pointer(el, 'pointermove', 496)
    expect(moving(el)).toBeNull()
    pointer(el, 'pointermove', 480)
    expect(moving(el)).toBe('next')
    // The first movement of a gesture is eased…
    expect(eased(el)).toBe(true)
    pointer(el, 'pointermove', 400)
    expect(moving(el)).toBe('next')
    expect(eased(el)).toBe(true)
    // …a turn mid-way is not: one set of shapes for the other, in the same boxes.
    pointer(el, 'pointermove', 560)
    expect(moving(el)).toBe('prev')
    expect(eased(el)).toBe(false)
    pointer(el, 'pointermove', 450)
    expect(moving(el)).toBe('next')
    expect(eased(el)).toBe(false)
    pointer(el, 'pointercancel', 450)
    expect(moving(el)).toBeNull()
  })

  it('a finger that goes sideways says nothing: the row is its own', async () => {
    const el = await feed()
    pointer(el, 'pointerdown', 500, 100)
    pointer(el, 'pointermove', 503, 140)
    pointer(el, 'pointermove', 420, 180)
    expect(moving(el)).toBeNull()
    expect(one(el, '.track')!.style.transform ?? '').not.toContain('-80px')
    pointer(el, 'pointerup', 420, 180)
  })

  it('from a card, and from the heading over the cards, as from anywhere: the gesture is the strip’s, and the cards give way under the finger', async () => {
    const el = await feed()
    const card = cards(el)[0]!
    pointer(el, 'pointerdown', 700, 100, card)
    pointer(el, 'pointermove', 690, 100, card)
    pointer(el, 'pointermove', 560, 100, card)
    expect(moving(el)).toBe('next')
    expect(one(el, '.track')!.style.transform).toBe('translate3d(0,-140px,0)')
    // The card under the finger is still the card (a shape takes no finger): the gesture is not lost when it gives way.
    expect(card.isConnected).toBe(true)
    expect(says('.surface[data-moving] .rail', 'pointer-events')).toBeUndefined()
    pointer(el, 'pointercancel', 560, 100, card)
    await rest(el)
    const heading = one(el, '.carousel-head')!
    pointer(el, 'pointerdown', 640, 100, heading)
    pointer(el, 'pointermove', 630, 100, heading)
    pointer(el, 'pointermove', 520, 100, heading)
    expect(moving(el)).toBe('next')
    pointer(el, 'pointercancel', 520, 100, heading)
  })

  it('a neighbour with no row: the surface says so, and the row’s heading goes with the row', async () => {
    getByIds.mockResolvedValue(products.filter((p) => p.id !== 4))
    const el = await feed()
    pointer(el, 'pointerdown', 500)
    pointer(el, 'pointermove', 480)
    expect(moving(el)).toBe('next')
    expect(surface(el).hasAttribute('data-moving-bare')).toBe(true)
    // The other way the third video has its row: the heading stays.
    pointer(el, 'pointermove', 560)
    expect(moving(el)).toBe('prev')
    expect(surface(el).hasAttribute('data-moving-bare')).toBe(false)
    pointer(el, 'pointercancel', 560)
    expect(surface(el).hasAttribute('data-moving-bare')).toBe(false)
    expect(says('.surface[data-moving-bare] .label', 'opacity')).toBe('0')
    expect(says('.surface[data-moving] .label', 'opacity')).toBeUndefined()
  })

  it('what is the video’s own gives way — whose it is, the cards and how many, the bar — and nothing of the frame’s own is named', () => {
    for (const own of ['.head', '.arrows', '.rail', '.seek', '.seek-space']) expect(says(`.surface[data-moving] ${own}`, 'opacity'), own).toBe('0')
    // A drawing that shows how the row slides does not stay over a row that is not there.
    expect(says('.surface[data-moving] .hint.row', 'opacity')).toBe('0')
    // The sound, the bag, the close, the arrows and their count, the strip and what is on it: no rule of a move names them.
    expect(byHand.length).toBeGreaterThan(6)
    for (const rule of byHand) {
      for (const selector of rule.selectors.filter((s) => /\[data-(?:moving|ease)/.test(s))) {
        expect(selector, selector).not.toMatch(/\.(?:ctrl|controls|nav|pos|sound|cart|expand|top|track|media|tap|unmute|wait|play-hint|veil|card|carousel)(?![\w-])/)
      }
    }
  })

  it('while the strip moves nothing changes but how much of a part shows: opacity and visibility, no other property, no other easing', () => {
    for (const rule of byHand) {
      for (const declaration of rule.body.split(';').map((d) => d.trim()).filter(Boolean)) {
        const property = declaration.slice(0, declaration.indexOf(':')).trim()
        const value = declaration.slice(declaration.indexOf(':') + 1).trim()
        expect(['opacity', 'visibility', 'transition'], `${rule.selectors[0]} { ${declaration} }`).toContain(property)
        if (property === 'transition') for (const part of value.split(',')) expect(part.trim(), `${rule.selectors[0]} { ${declaration} }`).toMatch(/^(?:opacity|visibility) /)
      }
    }
    // The shapes themselves: boxes, with no blur of what is behind them, and nothing that moves or is timed —
    // but how much of a set shows, and the going-out after a landing.
    for (const rule of rules.filter((r) => r.selectors.some((s) => s.includes('.coming')))) expect(rule.body).not.toMatch(/backdrop-filter|transform\s*:|filter\s*:/)
    const timed = rules.filter((rule) => /(^|;)\s*(animation|animation-name|transition)\s*:/.test(rule.body) && rule.selectors.some((s) => s.includes('.coming')))
    expect(timed.map((rule) => rule.selectors.join(', '))).toEqual([
      '.coming .sk',
      '.surface[data-ease] .coming',
      '.surface[data-ease][data-moving="next"] .coming[data-at="1"], .surface[data-ease][data-moving="prev"] .coming[data-at="-1"]',
      '.coming.gone, .seek-under',
    ])
  })

  it('the blur behind the frame gives way to a plain shade of its tint while the strip moves, and is not worked out meanwhile', () => {
    const withBlur = (rule: { inside: string[] }) => rule.inside.some((head) => head.startsWith('@supports ((backdrop-filter: blur(1px))'))
    const off = rules.filter((r) => r.selectors.includes('.surface[data-moving] .blur-top') && /(^|;)\s*opacity\s*:/.test(r.body))
    expect(off).toHaveLength(1)
    expect(off[0]!.selectors).toEqual(['.surface[data-moving] .blur-top', '.surface[data-moving] .blur-bottom'])
    expect(off[0]!.body).toMatch(/opacity:\s*0;\s*visibility:\s*hidden/)
    // Only where the browser blurs: elsewhere the bands are plain already, and stay.
    expect(withBlur(off[0]!)).toBe(true)
    const on = rules.filter((r) => r.selectors.includes('.surface[data-moving] .shade-top::after'))
    expect(on).toHaveLength(1)
    expect(on[0]!.selectors).toEqual(['.surface[data-moving] .shade-top::after', '.surface[data-moving] .bottom::before'])
    expect(on[0]!.body).toMatch(/opacity:\s*1/)
    expect(withBlur(on[0]!)).toBe(true)
    // The plain shades: the blurred bands' tint, in the blurred bands' places, not there at rest.
    expect(css).toMatch(/\.blur-top, \.blur-bottom \{ background: rgba\(0,0,0,\.28\);/)
    expect(says('.shade-top::after', 'background')).toBe('radial-gradient(120% 100% at 0 0, rgba(0,0,0,.28) 30%, transparent 72%) 0 0 / 85% 100% no-repeat')
    expect(says('.blur-top', 'mask-image')).toBe('radial-gradient(120% 100% at 0 0, #000 30%, transparent 72%)')
    expect(says('.blur-top', 'width')).toBe('85%')
    expect(says('.blur-top', 'height')).toBe(says('.shade-top', 'height'))
    expect(says('.bottom:not(.bare)::before', 'background')).toBe('linear-gradient(to top, rgba(0,0,0,.28) 55%, rgba(0,0,0,.168) 78%, transparent)')
    expect(says('.blur-bottom', 'mask-image')).toBe('linear-gradient(to top, #000 55%, rgba(0,0,0,.6) 78%, transparent)')
    for (const property of ['position', 'left', 'right', 'bottom', 'top', 'z-index']) expect(says('.bottom:not(.bare)::before', property), property).toBe(says('.blur-bottom', property))
    expect(says('.shade-top::after', 'opacity')).toBe('0')
    expect(says('.bottom:not(.bare)::before', 'opacity')).toBe('0')
    expect(says('.bottom:not(.bare)::before', 'pointer-events')).toBe('none')
    // One through the other, briefly; hidden once it is out, so nothing is worked out for it.
    expect(says('.surface[data-moving] .blur-top', 'transition')).toBe('opacity 120ms ease-out, visibility 0s linear 120ms')
    expect(says('.blur-top', 'transition')).toBe('opacity 120ms ease-out, visibility 0s')
    expect(says('.shade-top::after', 'transition')).toBe('opacity 120ms ease-out')
  })

  it('the buttons stay as they are and work while the strip moves', async () => {
    const el = await feed()
    const sound = one(el, '.ctrl.sound') as HTMLButtonElement
    const was = sound.getAttribute('aria-pressed')
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    expect(moving(el)).toBe('next')
    for (const button of all(el, '.ctrl') as HTMLButtonElement[]) {
      expect(button.disabled).toBe(false)
      expect(button.closest('[aria-hidden="true"], [inert]')).toBeNull()
    }
    sound.click()
    await calm(el)
    expect(one(el, '.ctrl.sound')).toBe(sound)
    expect(sound.getAttribute('aria-pressed')).not.toBe(was)
    // What the reel drew meanwhile did not touch what the surface says.
    expect(moving(el)).toBe('next')
    await rest(el)
    expect(active(el)).toBe(1)
    expect(one(el, '.ctrl.sound')).toBe(sound)
  })
})

describe('vio-reel — a gesture taken back: the video’s own parts are there again, as they were (Angelo, 2026-12-10)', () => {
  it('a finger that lets go before the share that changes the video: the same parts, nothing drawn anew, nothing asked for again', async () => {
    const el = await feed()
    const before = { cards: cards(el), head: one(el, '.head'), rail: one(el, '.rail'), bar: one(el, '.seek, .seek-space') }
    const asked = { products: getByIds.mock.calls.length, fetched: fetchMock.mock.calls.length }
    const seen: MutationRecord[] = []
    const watcher = new MutationObserver((records) => seen.push(...records))
    watcher.observe(root(el), { subtree: true, childList: true, characterData: true })

    pointer(el, 'pointerdown', 600)
    pointer(el, 'pointermove', 590)
    pointer(el, 'pointermove', 520)
    expect(moving(el)).toBe('next')
    // The finger stops, and lets go: not far enough, and not a flick.
    await wait(100)
    pointer(el, 'pointerup', 520)
    // At once: the surface says the strip moves no more, and that the change is eased.
    expect(moving(el)).toBeNull()
    expect(surface(el).hasAttribute('data-moving-bare')).toBe(false)
    expect(eased(el)).toBe(true)
    await rest(el)
    seen.push(...watcher.takeRecords())
    watcher.disconnect()

    expect(active(el)).toBe(0)
    expect(landed(el)).toBe(false)
    expect(all(el, '.coming.gone')).toHaveLength(0)
    expect(seen).toEqual([])
    expect(cards(el)).toEqual(before.cards)
    expect(one(el, '.head')).toBe(before.head)
    expect(one(el, '.rail')).toBe(before.rail)
    expect(one(el, '.seek, .seek-space')).toBe(before.bar)
    expect(getByIds.mock.calls.length).toBe(asked.products)
    expect(fetchMock.mock.calls.length).toBe(asked.fetched)
    // The strip is at rest.
    expect(one(el, '.track')!.style.transform).toBe('')
  })

  it('a gesture the browser takes away is taken back the same way', async () => {
    const el = await feed()
    pointer(el, 'pointerdown', 200)
    pointer(el, 'pointermove', 210)
    pointer(el, 'pointermove', 500)
    expect(moving(el)).toBe('prev')
    pointer(el, 'pointercancel', 500)
    expect(moving(el)).toBeNull()
    expect(eased(el)).toBe(true)
    await rest(el)
    expect(active(el)).toBe(0)
    expect(landed(el)).toBe(false)
  })

  it('the row of cards is back at once under the shapes that go — it only waits when it gives way', () => {
    // Giving way: the shapes come in over the row, which goes once they are there.
    expect(says('.surface[data-ease][data-moving] .rail', 'transition')).toBe('opacity 0s linear 120ms')
    // Taken back: no rule eases the row without a move under way.
    const easing = rules.filter((r) => /transition\s*:/.test(r.body) && r.selectors.some((s) => /\.rail(?![\w-])/.test(s) && s.includes('[data-ease]')))
    expect(easing.map((r) => r.selectors.join(', '))).toEqual(['.surface[data-ease][data-moving] .rail'])
    // The rest goes one through the other, as briefly as it came.
    for (const own of ['.head', '.arrows', '.label', '.seek', '.seek-space']) expect(says(`.surface[data-ease] ${own}`, 'transition'), own).toBe('opacity 120ms ease-out')
    expect(says('.surface[data-ease] .coming', 'transition')).toBe('opacity 120ms ease-out, visibility 0s linear 120ms')
    expect(says('.surface[data-ease][data-moving="next"] .coming[data-at="1"]', 'transition')).toBe('opacity 120ms ease-out, visibility 0s')
  })

  it('a card under the shapes takes no tap while the strip is on its way; taken back, it does again', async () => {
    const el = await feed()
    const opened: Array<Record<string, unknown>> = []
    el.addEventListener('vio:product-click', (e) => opened.push((e as CustomEvent).detail))
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    expect(moving(el)).toBe('next')
    cards(el)[0]!.click()
    expect(opened).toHaveLength(0)
    await rest(el)
    cards(el)[0]!.click()
    expect(opened).toHaveLength(1)
    expect(opened[0]!.productId).toBe('4')
  })
})

describe('vio-reel — the strip comes to rest: the real parts take the shapes’ places (Angelo, 2026-12-10)', () => {
  it('forward: the surface says the strip moves no more, the cards stand with their shapes under their text, and the shapes over the video go out', async () => {
    const el = await feed()
    const frame = { top: one(el, '.top'), nav: one(el, '.nav'), bottom: one(el, '.bottom'), sound: one(el, '.ctrl.sound'), close: one(el, '.ctrl.expand'), label: one(el, '.label') }
    await forward(el)

    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(true)
    // Nothing said by hand is left: the parts come in by themselves.
    for (const mark of BY_HAND) expect(surface(el).hasAttribute(mark), mark).toBe(false)
    // The strip is at rest.
    expect(one(el, '.track')!.style.transform).toBe('')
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
    // The shapes of the video that landed, over it: whose it is — not its cards (the real ones stand there), nor its
    // bar (the surface keeps it, see below), nor the row's heading (it never left).
    const gone = slide(el, 0)!
    expect(gone.classList.contains('gone')).toBe(true)
    expect(gone.parentElement).toBe(surface(el))
    expect(gone.getAttribute('aria-hidden')).toBe('true')
    expect(gone.querySelectorAll('.coming-card')).toHaveLength(0)
    expect(gone.querySelectorAll('.coming-bar .sk')).toHaveLength(0)
    expect(gone.querySelectorAll('.coming-logo, .sk-whose, .coming-title')).toHaveLength(3)
    expect(gone.querySelectorAll('.sk-label, .sk-count, .coming-band')).toHaveLength(0)
    // The shapes drawn ahead are the new neighbours': the third video after, the first before.
    expect(slide(el, 1)!.querySelectorAll('.coming-card')).toHaveLength(2)
    expect(slide(el, -1)!.querySelectorAll('.coming-card')).toHaveLength(3)
    // The real parts are the only ones of their kind — and the frame is the one that was there.
    expect(all(el, '.head')).toHaveLength(1)
    expect(all(el, '.rail')).toHaveLength(1)
    expect(one(el, '.top')).toBe(frame.top)
    expect(one(el, '.nav')).toBe(frame.nav)
    expect(one(el, '.bottom')).toBe(frame.bottom)
    expect(one(el, '.ctrl.sound')).toBe(frame.sound)
    expect(one(el, '.ctrl.expand')).toBe(frame.close)
    expect(one(el, '.label')).toBe(frame.label)
    expect(one(el, '.label')!.classList.contains('new')).toBe(false)
    expect(one(el, '.pos')!.textContent).toContain('2/3')
  })

  it('the row does not come in again; what is on each card comes through its shape, how many it has through its own, and what was over the video goes out', () => {
    expect(says('.surface[data-landed] .carousel', 'animation')).toBe('none')
    expect(says('.surface[data-landed] .arrows', 'animation')).toMatch(/^vio-reel-in-a 220ms/)
    expect(says('.surface[data-landed] .card .b', 'animation')).toMatch(/^vio-reel-in-a 220ms/)
    expect(says('.surface[data-landed] .card .img img[data-in]', 'animation')).toMatch(/^vio-reel-in-a 220ms/)
    expect(says('.surface[data-landed] .card:not(.loading) .sk-set', 'animation')).toMatch(/^vio-reel-out-a 220ms/)
    expect(says('.coming.gone', 'animation')).toMatch(/^vio-reel-out-a 220ms/)
    // The heading of the rows stays as it is: it comes in only where the last video had no row.
    expect(says('.surface[data-landed] .carousel-head', 'animation')).toBeUndefined()
    expect(says('.surface[data-landed] .label', 'animation')).toBeUndefined()
    expect(says('.surface[data-landed] .label.new', 'animation')).toMatch(/^vio-reel-in-a 220ms/)
    // Out: from there to not there.
    expect(css).toMatch(/@keyframes vio-reel-out-a\s*\{\s*from\s*\{\s*opacity:\s*1;\s*visibility:\s*visible;\s*\}\s*\}/)
    expect(says('.coming.gone', 'opacity')).toBe('0')
    expect(says('.coming.gone', 'visibility')).toBe('hidden')
    // The shapes under a card's text, and its photo's block, are there from the landing's first frame: no wait.
    expect(says('.surface[data-landed] .card .sk-set .sk', 'opacity')).toBe('1')
    expect(css).toMatch(/@starting-style\s*\{\s*\.surface:not\(\[data-sk\]\):not\(\[data-landed\]\) \.card \.img/)
  })

  it('the frame’s own parts come in when the view is drawn, and not again for another video', () => {
    for (const own of ['.shade-top', '.blur-top', '.blur-bottom', '.ctrl', '.pos']) expect(says(own, 'animation'), own).toMatch(/^vio-reel-in-a 220ms/)
    const again = rules.filter((r) => r.selectors.some((s) => /\[data-(?:arrive|landed)/.test(s) && /\.(?:shade-top|blur-top|blur-bottom|ctrl|pos|top|nav|controls)(?![\w-])/.test(s)))
    expect(again.map((r) => r.selectors.join(', '))).toEqual([])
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
    // Two cards now: the shape of their count goes out over the count that comes in.
    expect(slide(el, 0)!.querySelectorAll('.coming-label .sk-count')).toHaveLength(1)
    expect(slide(el, 0)!.querySelectorAll('.sk-label')).toHaveLength(0)
    // Under either name the same parts start again.
    for (const part of ['.arrows', '.label.new', '.card .b', '.card .prices', '.card .sale', '.card .free', '.card .now', '.card:not(.loading) .n', '.card .img img[data-in]']) {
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
    for (const mark of BY_HAND) expect(surface(el).hasAttribute(mark), mark).toBe(false)
    expect(cards(el).map((card) => card.dataset.product)).toEqual(['5', '6'])
    expect(all(el, '.card .txt .sk-set')).toHaveLength(2)
    expect(slide(el, 0)!.textContent!.trim()).toBe('Kost og pudder')
    // On, across the turn again: the first.
    await forward(el)
    expect(active(el)).toBe(0)
    expect(landed(el)).toBe(true)
    expect(all(el, '.card .txt .sk-set')).toHaveLength(3)
  })

  it('by the buttons: the surface says which way from the press, eased, until the strip is at rest', async () => {
    const el = await feed()
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    expect(moving(el)).toBe('next')
    expect(eased(el)).toBe(true)
    await rest(el)
    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(true)
    expect(moving(el)).toBeNull()
    expect(eased(el)).toBe(false)
    expect(slide(el, 0)).not.toBeNull()
    ;(one(el, '.ctrl.prev') as HTMLButtonElement).click()
    expect(moving(el)).toBe('prev')
    await rest(el)
    expect(active(el)).toBe(0)
    expect(landed(el)).toBe(true)
    expect(moving(el)).toBeNull()
  })

  it('by the keys', async () => {
    const el = await feed()
    surface(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, composed: true }))
    expect(moving(el)).toBe('next')
    await rest(el)
    expect(active(el)).toBe(1)
    expect(moving(el)).toBeNull()
  })

  it('a video that ends by itself hands over the same way', async () => {
    const el = await feed()
    ;(root(el).querySelector('video[data-index="0"]') as HTMLVideoElement).dispatchEvent(new Event('ended'))
    expect(moving(el)).toBe('next')
    expect(eased(el)).toBe(true)
    await rest(el)
    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(true)
    expect(moving(el)).toBeNull()
    expect(all(el, '.card .txt .sk-set')).toHaveLength(1)
    expect(slide(el, 0)!.classList.contains('gone')).toBe(true)
  })

  it('a card whose product is not here yet goes on as its shape, and gives way when the product comes', async () => {
    let arrive!: (list: unknown) => void
    getByIds.mockReturnValue(new Promise((resolve) => (arrive = resolve)))
    const el = await feed()
    // While the catalogue answers, a neighbour has the shape of every product of its video.
    expect(slide(el, 1)!.querySelectorAll('.coming-card')).toHaveLength(1)
    await forward(el)
    expect(landed(el)).toBe(true)
    const waiting = cards(el)
    expect(waiting).toHaveLength(1)
    expect(waiting[0]!.classList.contains('loading')).toBe(true)
    expect((waiting[0] as HTMLButtonElement).disabled).toBe(true)
    expect(waiting[0]!.querySelectorAll('.sk-set .sk')).toHaveLength(6)
    // Its blocks are there at once (its shape stood there a frame before), its photo's too.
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
    // No frame yet (this video was not readied): the two times and the line, where the shapes showed them.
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

describe('vio-reel — a row that comes or goes with the video (Angelo, 2026-12-10)', () => {
  it('to a video with no row the shade behind the row goes out with the shapes; from it, the row’s heading is new and comes in — a heading that stays does not', async () => {
    getByIds.mockResolvedValue(products.filter((p) => p.id !== 4))
    const el = await feed()
    // From the first (three cards) to the second, which has none.
    await forward(el)
    expect(active(el)).toBe(1)
    expect(cards(el)).toHaveLength(0)
    expect(one(el, '.bottom')!.classList.contains('bare')).toBe(true)
    const left = slide(el, 0)!
    expect(left.querySelectorAll('.coming-bottom:not(.bare) > .coming-band')).toHaveLength(1)
    // In the box the row had: its heading line, its cards' height, the bar's room — all empty.
    expect(left.querySelectorAll('.coming-bottom:not(.bare) > .coming-carousel > .coming-label')).toHaveLength(1)
    expect(left.querySelectorAll('.coming-bottom:not(.bare) > .coming-carousel > .coming-rail')).toHaveLength(1)
    expect(left.querySelectorAll('.coming-bottom:not(.bare) .sk, .coming-bottom:not(.bare) .coming-card')).toHaveLength(0)
    const band = rules.find((r) => r.selectors.includes('.coming-band') && !r.inside.length)!
    expect(band.body).toContain(`background: ${says('.bottom:not(.bare)::before', 'background')}`)
    for (const property of ['position', 'left', 'right', 'bottom', 'top']) expect(says('.coming-band', property), property).toBe(says('.blur-bottom', property))
    // Where the browser has no blur the real band is darker instead: so is this one.
    const noBlur = rules.filter((r) => r.selectors.includes('.coming-band') && r.inside.some((head) => head.startsWith('@supports not ((backdrop-filter: blur(1px))')))
    expect(noBlur).toHaveLength(1)
    expect(noBlur[0]!.body).toMatch(/rgba\(0,0,0,\.62\) 55%/)
    expect(css).toMatch(/\.blur-top \{ background: rgba\(0,0,0,\.4\); \}\s*\.blur-bottom \{ background: rgba\(0,0,0,\.62\); \}/)

    // On to the third, which has two: its row is new, heading and all.
    await forward(el)
    expect(active(el)).toBe(2)
    expect(cards(el)).toHaveLength(2)
    expect(one(el, '.label')!.classList.contains('new')).toBe(true)
    expect(slide(el, 0)!.querySelectorAll('.coming-label .sk-label')).toHaveLength(1)
    expect(slide(el, 0)!.querySelectorAll('.coming-label .sk-count')).toHaveLength(1)
    expect(slide(el, 0)!.querySelectorAll('.coming-band')).toHaveLength(0)

    // On to the first, which has three: the heading was there, and stays.
    const heading = one(el, '.label')
    await forward(el)
    expect(active(el)).toBe(0)
    expect(one(el, '.label')).toBe(heading)
    expect(heading!.classList.contains('new')).toBe(false)
    expect(slide(el, 0)!.querySelectorAll('.sk-label')).toHaveLength(0)
    expect(slide(el, 0)!.querySelectorAll('.coming-band')).toHaveLength(0)
  })

  it('the row stands where its shape stood: on the product the video shows first', async () => {
    const scrolled = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, writable: true, value: scrolled })
    try {
      const el = await feed()
      scrolled.mockClear()
      // Back, to the third video, which shows its second product first.
      await back(el)
      expect(active(el)).toBe(2)
      expect(scrolled).toHaveBeenCalled()
      expect(scrolled.mock.contexts.every((rail) => rail === one(el, '.rail'))).toBe(true)
      expect(scrolled.mock.calls.every(([to]) => to.behavior === 'auto')).toBe(true)
    } finally {
      delete (HTMLElement.prototype as unknown as { scrollTo?: unknown }).scrollTo
    }
  })

  it('…or at its start, where that product has no card — and that is the reel’s doing, not the reader’s: the video is not taken anywhere', async () => {
    // The second video's first product is not one the catalogue knows; its other one comes up at second 7.
    const videos = experience().videos
    serve(experience({ videos: [videos[0], { ...videos[1], products: [ref(4), ref(5)], cues: [{ at: 7, productId: 5 }] }, videos[2]] }))
    getByIds.mockResolvedValue(products.filter((p) => p.id !== 4))
    const el = await feed()
    const rail = one(el, '.rail')!
    // The reader had slid the first video's row along. (A row that is put somewhere says so, as a browser's does.)
    let at = 150
    Object.defineProperty(rail, 'scrollLeft', {
      configurable: true,
      get: () => at,
      set: (value: number) => {
        at = value
        rail.dispatchEvent(new Event('scroll'))
      },
    })
    await forward(el)
    expect(active(el)).toBe(1)
    expect(one(el, '.rail')).toBe(rail)
    expect(cards(el).map((card) => card.dataset.product)).toEqual(['5'])
    expect(at).toBe(0)
    // Long enough for a row the reader moved to have come to rest.
    await wait(300)
    await calm(el)
    expect((el as unknown as { time: number }).time).toBe(0)
  })

  it('in the article the row is left as it is', async () => {
    const videos = experience().videos
    serve(experience({ videos: [videos[0], { ...videos[1], products: [ref(4), ref(5)] }, videos[2]] }))
    getByIds.mockResolvedValue(products.filter((p) => p.id !== 4))
    const el = await mountReel()
    const rail = one(el, '.rail')!
    Object.defineProperty(rail, 'scrollLeft', { configurable: true, writable: true, value: 150 })
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    await calm(el)
    expect(active(el)).toBe(1)
    expect(one(el, '.rail')).toBe(rail)
    expect(rail.scrollLeft).toBe(150)
  })
})

describe('vio-reel — a reader who asked for less motion: the same, with nothing eased (Angelo, 2026-12-10)', () => {
  it('the shapes are there under the finger, and at rest the real parts are — nothing fades', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduced-motion/.test(q), addEventListener() {}, removeEventListener() {} }))
    const el = await feed()
    expect(all(el, '.coming')).toHaveLength(2)
    pointer(el, 'pointerdown', 600)
    pointer(el, 'pointermove', 590)
    pointer(el, 'pointermove', 380)
    // The strip follows the finger for them too, under the frame: the next video's shapes are up.
    expect(one(el, '.track')!.style.transform).toContain('translate3d')
    expect(moving(el)).toBe('next')
    expect(slide(el, 1)!.querySelectorAll('.coming-card')).toHaveLength(1)
    pointer(el, 'pointerup', 380)
    // No slide to rest: the video is there.
    await calm(el)
    expect(active(el)).toBe(1)
    for (const mark of BY_HAND) expect(surface(el).hasAttribute(mark), mark).toBe(false)
    expect(cards(el)).toHaveLength(1)
    expect((cards(el)[0] as HTMLButtonElement).disabled).toBe(false)
    // Their video is not started for them, and has no frame yet: the bar's shape stands in the bar's room, as it did
    // over the frame — nothing asked for it but the landing.
    expect(play).not.toHaveBeenCalled()
    expect(surface(el).getAttribute('data-status')).toBe('loading')
    expect(all(el, '.seek')).toHaveLength(0)
    expect(all(el, '.seek-space .sk')).toHaveLength(3)
  })

  it('by the buttons the video just changes: the surface is never told the strip moves', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /reduced-motion/.test(q), addEventListener() {}, removeEventListener() {} }))
    const el = await feed()
    const said: string[] = []
    const watcher = new MutationObserver((records) => said.push(...records.map((r) => r.attributeName ?? '')))
    watcher.observe(surface(el), { attributes: true })
    ;(one(el, '.ctrl.next') as HTMLButtonElement).click()
    expect(moving(el)).toBeNull()
    await calm(el)
    watcher.disconnect()
    expect(active(el)).toBe(1)
    expect(said.filter((name) => BY_HAND.includes(name))).toEqual([])
  })

  it('every easing of a move and every fade of a landing is only for a reader who did not ask for less: without it the shapes and the parts change places at once', () => {
    expect(css.slice(motionFrom)).toContain('@media (prefers-reduced-motion: no-preference)')
    // Before the motion block: no animation, no easing — for a move or for a landing.
    expect(calmCss).toContain('.coming.gone { opacity: 0; visibility: hidden; }')
    expect(calmCss).not.toMatch(/animation\s*:/)
    expect(calmCss).not.toMatch(/transition\s*:(?!\s*none)/)
    // Every timed rule of a move or of a landing sits inside that block.
    const timed = rules.filter(
      (r) =>
        /\b(?:animation(?:-name)?|transition)\s*:(?!\s*none)/.test(r.body) &&
        r.selectors.some((s) => /\[data-(?:moving|ease|landed)/.test(s) || s.includes('.coming') || s.includes('.seek-under') || s.includes('.shade-top::after') || s.includes('.bottom::before')),
    )
    // A move: the video's own parts, the shapes out, the shapes in, the row, the blur. The plain shade. A landing:
    // what goes out over the video and under the bar; what comes in, under either name; the shapes under a card's
    // text, under either name.
    expect(timed).toHaveLength(11)
    for (const rule of timed) expect(forMotion(rule), rule.selectors[0]).toBe(true)
    // The blur's own return, too.
    const blur = rules.filter((r) => /transition\s*:/.test(r.body) && r.selectors.includes('.blur-top'))
    expect(blur).toHaveLength(1)
    for (const rule of blur) expect(forMotion(rule), rule.selectors[0]).toBe(true)
    // Under a card's text the shapes are not there once the text is (they only show on their way out).
    expect(says('.card:not(.loading) .sk-set', 'opacity')).toBe('0')
  })
})

describe('vio-reel — the shapes take the real parts’ places: the same numbers (Angelo, 2026-12-10)', () => {
  // The real part, its shape over the frame, and what the two must say alike.
  const pairs: Array<[string, string, string[]]> = [
    ['.top', '.coming-top', ['position', 'left', 'right', 'top', 'display', 'align-items', 'justify-content', 'gap', 'padding', 'padding-top']],
    ['.head', '.coming-head', ['min-width', 'flex', 'display', 'align-items', 'gap', 'padding-top']],
    ['.logo', '.coming-logo', ['flex', 'width', 'height', 'border-radius']],
    ['.title', '.coming-title', ['display', '-webkit-line-clamp', '-webkit-box-orient', 'overflow', 'font-family', 'font-size', 'line-height']],
    ['.controls', '.coming-room', ['flex']],
    ['.bottom', '.coming-bottom', ['position', 'left', 'right', 'bottom']],
    ['.bottom.bare', '.coming-bottom.bare', ['padding-top']],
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

  it('a card’s shape is a card’s height, and its row is that high with or without its cards', () => {
    expect(says('.coming-rail', 'height')).toBe(says('.card', 'height'))
    expect(says('.coming-rail', 'overflow')).toBe('hidden')
  })

  it('the room kept for the buttons is the buttons’: as many of them, as wide, as far apart', () => {
    expect(says('.ctrl', 'width')).toBe('36px')
    expect(says('.ctrl', 'height')).toBe('36px')
    expect(says('.controls', 'gap')).toBe('4px')
    expect(says('.coming-room', 'width')).toBe('calc(var(--_c, 2) * 36px + (var(--_c, 2) - 1) * 4px)')
    expect(says('.coming-room', 'height')).toBe('36px')
  })

  it('the row’s shape stands where the real row goes: on the card shown first, as far as the row can go', () => {
    const margin = says('.coming-card:first-child', 'margin-left')!
    // k cards and their gaps to the left, never past the row's end (its cards, their gaps, less the row's own width).
    expect(margin).toBe('calc(-1 * min(var(--_k, 0) * (var(--_w) + var(--_g)), max(0px, var(--_n, 1) * var(--_w) + (var(--_n, 1) - 1) * var(--_g) - 100%)))')
    expect(says('.coming-card:first-child', '--_w')).toBe(`min(${says('.card', 'width')}, ${says('.card', 'max-width')})`)
    // The gap is the row's own, in the frame's units.
    expect(says('.coming-card:first-child', '--_g')).toBe(says('.rail', 'gap'))
    expect(says('.rail', 'gap')).toBe('calc(9 * var(--_u))')
  })
})

/**
 * What the flow of the last test below sent on 2026-12-10 before a video had a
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
    expect(moving(el)).toBe('next')
    await wait(60 + 20 + 40)
    await calm(el)
    expect(active(el)).toBe(1)
    expect(landed(el)).toBe(true)
    expect(moving(el)).toBeNull()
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
      expect(JSON.stringify(events)).not.toMatch(/coming|landed|moving|skeleton|shape/i)
    })

    it('a gesture taken back sends nothing', async () => {
      const el = await feed()
      FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
      await calm(el)
      events.length = 0
      pointer(el, 'pointerdown', 600)
      pointer(el, 'pointermove', 590)
      pointer(el, 'pointermove', 520)
      await wait(100)
      pointer(el, 'pointerup', 520)
      await rest(el)
      expect(sent()).toEqual([])
    })
  })
})
