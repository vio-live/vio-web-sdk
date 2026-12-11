// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import type { CampaignOffer } from '../../core/campaign-offer.js'
import { saleRibbonText } from '../../core/experience.js'
import { resetCommerceShell } from '../commerce-shell.js'
import { resetConnection } from '../../core/connection.js'
import { resetReelPage } from './reel-page.js'
import { VioReel } from './vio-reel.js'

/**
 * What the campaign offers, in the player (design «Player – mobil», Angelo
 * 2026-12-11): a stack of labels over the video, top right, about the product
 * the video shows now — how much lower its price is, «Gratis frakt», the gift
 * — and the countdown to the campaign's end; on the cards, «Salg» as a ribbon
 * across the corner and the free delivery under the price; one card in front
 * and the next one dimmed. The labels and the clock themselves:
 * ../offer-badges.dom.test.ts; what a campaign offers:
 * ../../core/campaign-offer.test.ts.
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
  constructor(readonly cb: (entries: unknown[]) => void) {
    FakeIntersectionObserver.instances.push(this)
  }
  observe(el: Element): void {
    this.observed.push(el)
  }
  unobserve(el: Element): void {
    this.observed = this.observed.filter((o) => o !== el)
  }
  disconnect(): void {}
  show(ratio = 1): void {
    for (const target of this.observed) this.cb([{ target, isIntersecting: ratio > 0, intersectionRatio: ratio }])
  }
}

const media = (n: number) => ({ mediaId: n, provider: 'url', playbackUrl: `https://v.test/${n}.mp4`, dashUrl: null, posterUrl: `https://v.test/${n}.jpg`, durationSeconds: 12, width: 1080, height: 1920 })
const ref = (productId: number) => ({ productId, imageOverrideUrl: null, focal: null })

/**
 * Reel 7, of brand 1338: its first video shows the bronzer from the start and
 * the hair spray from 0:08; its second, the texture spray. Reel 8 is another
 * brand's (1400), with one video. Reel 9 has a video and no products.
 */
const reel = (id: number, over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  id,
  revision: 3,
  publishedAt: '2026-12-01T12:00:00.000Z',
  campaignId: 12,
  sponsorId: id === 8 ? 1400 : 1338,
  campaign: { id: 12, name: 'Faves Reels' },
  title: `Reel ${id}`,
  binding: { slot: null },
  theme: {},
  player: { fullscreen: true, opens: 'view' },
  videos:
    id === 7
      ? [
          { id: 'look', title: 'Look', media: media(1), products: [ref(416052), ref(416053)], cues: [{ productId: 416053, at: 8 }] },
          { id: 'spray', title: 'Spray', media: media(2), products: [ref(416056)], cues: [] },
        ]
      : id === 8
        ? [{ id: 'other', title: 'Other', media: media(3), products: [ref(416057)], cues: [] }]
        : [{ id: 'bare', title: 'Bare', media: media(4), products: [], cues: [] }],
  ...over,
})

const product = (id: number, title: string, price: Record<string, unknown>) => ({ id, brand: 'Faves', title, price: { currency_code: 'NOK', ...price }, images: [{ url: `https://cdn.test/${id}.jpg` }], variants: [], options: [] })
/** The bronzer is 524 → 400 (23.7 % lower); the others have no price before. */
const products = [
  product(416052, 'Bronzing Powder', { amount: 400, compare_at: 524 }),
  product(416053, 'Hair spray', { amount: 299 }),
  product(416056, 'Texture spray', { amount: 199 }),
  product(416057, 'Lip oil', { amount: 150, compare_at: 300 }),
]

const rate = (price: number) => ({ id: `r${price}`, name: 'Posten', price, currency: 'NOK', default: true, description: '', logoUrl: '' })

const apiKey = 'test-surface-key'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>
let ratesByIds: ReturnType<typeof vi.fn>
/** What the service has published, by id. */
let published: Map<number, unknown>
/** What `GET /v2/mobile/config` answers, and when (a test may hold it). */
let bootstrap: () => Promise<unknown>

const offer = (over: Partial<CampaignOffer> = {}): CampaignOffer => ({ campaignId: 12, gift: false, freeShipping: false, endsAt: null, ...over })
/** The page's campaign offers `given` to every brand — or, by sponsor, to each its own. */
const offers = (given: CampaignOffer | null | Record<number, CampaignOffer | null>) =>
  vi.spyOn(Vio, 'campaignOffer').mockImplementation((sponsorId) => {
    if (given && !('campaignId' in given)) return (given as Record<number, CampaignOffer | null>)[Number(sponsorId)] ?? null
    return given as CampaignOffer | null
  })

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  resetReelPage()
  resetConnection()
  FakeIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn().mockResolvedValue(undefined) })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  published = new Map<number, unknown>([7, 8, 9].map((id) => [id, reel(id)]))
  bootstrap = async () => ({})
  fetchMock = vi.fn().mockImplementation(async (url: unknown) => {
    const id = Number(/\/v2\/experiences\/(\d+)/.exec(String(url))?.[1])
    if (id) return published.has(id) ? json(published.get(id)) : json({ error: 'not_found' }, 404)
    if (String(url).includes('/v2/mobile/config')) return json(await bootstrap())
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
  Vio.init({ apiKey, eventsBase: 'https://events.test' })
  ratesByIds = vi.fn().mockResolvedValue(new Map<number, unknown>())
  vi.spyOn(Vio, 'commerceFor').mockReturnValue({
    channel: { product: { getByIds: vi.fn().mockImplementation(async ({ product_ids }: { product_ids: number[] }) => products.filter((p) => product_ids.includes(p.id))), getShippingRatesByIds: ratesByIds } },
  } as any)
})

afterEach(() => {
  resetCommerceShell()
  resetConnection()
  unmountAll()
  resetReelPage()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

type Reel = HTMLElement & { expanded: boolean }

const root = (el: HTMLElement) => (el as unknown as { renderRoot: ShadowRoot }).renderRoot
const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim()
const cards = (el: HTMLElement) => Array.from(root(el).querySelectorAll<HTMLElement>('.card'))
const rest = async (el: HTMLElement, times = 4) => {
  for (let i = 0; i < times; i++) await settle(el)
}

/** A reel the reader has got to, its video with frames: the product it shows is marked, and its cards asked for their rates. */
async function watching(id = 7, props: Record<string, unknown> = {}): Promise<Reel> {
  const el = await mount<Reel>('vio-reel', { experienceId: id, noShell: true, ...props } as any)
  await rest(el, 5)
  FakeIntersectionObserver.instances.filter((o) => o.observed.includes(el)).forEach((o) => o.show(1))
  await rest(el)
  root(el).querySelector('video')?.dispatchEvent(new Event('loadeddata'))
  await rest(el)
  return el
}

/** The video on screen plays on to second `at`. */
async function playsTo(el: HTMLElement, at: number): Promise<void> {
  const video = root(el).querySelector('video[data-slot="active"]') as HTMLVideoElement
  Object.defineProperty(video, 'duration', { configurable: true, value: 12 })
  Object.defineProperty(video, 'currentTime', { configurable: true, get: () => at, set: () => {} })
  video.dispatchEvent(new Event('timeupdate'))
  await rest(el)
}

/** What the stack over the video says, label by label; null when there is no stack at all. */
const stack = (el: HTMLElement) => {
  const box = root(el).querySelector('.offers')
  return box ? Array.from(box.querySelectorAll('.offer-badge')).map((label) => `${label.getAttribute('data-offer')}: ${text(label)}`) : null
}
const countdown = (el: HTMLElement) => root(el).querySelector('.offers .offer-countdown')
const figures = (el: HTMLElement) => Array.from(root(el).querySelectorAll('.offers .oc-n')).map((n) => n.textContent)

/** Every style of the reel, as one text, without its comments. */
const css = (VioReel.styles as unknown as Array<{ cssText: string }>)
  .map((sheet) => sheet.cssText)
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')
/** The declarations of the rule(s) whose selector list names `selector`. */
const says = (selector: string) =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors!.split(',').some((s) => s.trim() === selector))
    .map(([, , body]) => body!.replace(/\s+/g, ' ').trim())
    .join(' ')

describe('vio-reel — what the campaign offers, over the video', () => {
  it('speaks of the product the video shows now: how much lower its price is, the free delivery and the gift of the campaign', async () => {
    const asked = offers(offer({ gift: true, freeShipping: true }))
    const el = await watching()
    expect(cards(el)[0]!.classList.contains('current')).toBe(true)
    // 524 → 400 is 23.7 % lower.
    expect(stack(el)).toEqual(['percent: Rabatt −24%', 'free-shipping: Gratis frakt', 'gift: Kjøp nå og få en gave'])
    // The campaign is the page's for the brand of the reel.
    expect(asked).toHaveBeenCalledWith(1338)
    // Under the buttons, on the surface — not on the strip the finger moves, nor in the header's own row.
    const box = root(el).querySelector('.offers')!
    expect(box.parentElement!.classList.contains('surface')).toBe(true)
    expect(box.closest('.track, .top, .bottom')).toBeNull()
  })

  it('follows the video: at another product the percentage is that product’s, or none', async () => {
    offers(offer({ gift: true }))
    const el = await watching()
    expect(stack(el)).toEqual(['percent: Rabatt −24%', 'gift: Kjøp nå og få en gave'])
    // 0:08 — the hair spray, which has no price before.
    await playsTo(el, 8.5)
    expect(cards(el).map((c) => c.classList.contains('current'))).toEqual([false, true])
    expect(stack(el)).toEqual(['gift: Kjøp nå og få en gave'])
  })

  it('a delivery that is free by the product’s own rates is said too, with no code of the campaign', async () => {
    ratesByIds.mockResolvedValue(new Map<number, unknown>([[416052, [rate(0)]], [416053, [rate(59)]]]))
    offers(offer())
    const el = await watching()
    expect(ratesByIds).toHaveBeenCalledTimes(1)
    expect(stack(el)).toEqual(['percent: Rabatt −24%', 'free-shipping: Gratis frakt'])
    // The hair spray's delivery costs.
    await playsTo(el, 8.5)
    expect(stack(el)).toBeNull()
  })

  it('says nothing when nothing is true — no stack at all', async () => {
    offers(null)
    const el = await watching()
    await playsTo(el, 8.5)
    expect(root(el).querySelector('.offers')).toBeNull()
    expect(root(el).querySelector('.offer-badge, .offer-countdown')).toBeNull()
  })

  it('only the percentage, for a page whose campaign offers nothing', async () => {
    offers(offer())
    const el = await watching()
    expect(stack(el)).toEqual(['percent: Rabatt −24%'])
    expect(countdown(el)).toBeNull()
  })

  it('a video that shows no product says only what is the campaign’s', async () => {
    offers(offer({ gift: true, freeShipping: true }))
    const el = await watching(9)
    expect(cards(el)).toHaveLength(0)
    expect(stack(el)).toEqual(['free-shipping: Gratis frakt', 'gift: Kjøp nå og få en gave'])
  })

  it('the percentage is the brand’s live promotion’s when the card shows one, and that card keeps its tag — no ribbon', async () => {
    offers(offer())
    vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({
      id: 1338,
      name: 'Faves',
      commerce: { apiKey: 'k', promotions: [{ id: 'promo-1', title: 'Julesalg', percentage: 50, startsAt: '2026-01-01T00:00:00Z', endsAt: '2099-01-01T00:00:00Z', markets: null, productIds: [416052] }] },
    } as any)
    const el = await watching()
    const first = cards(el)[0]!
    expect(first.querySelector('.tags .sale.promo')).not.toBeNull()
    expect(first.querySelector('.ribbon')).toBeNull()
    // The card's own two prices: half of 400, against the 524 it strikes — 61.8 % lower.
    expect(text(first.querySelector('.p'))).toContain('200')
    expect(text(first.querySelector('.was'))).toContain('524')
    expect(stack(el)).toEqual(['percent: Rabatt −62%'])
  })

  it('in the page’s player the offer is the brand’s of the video on screen', async () => {
    const asked = offers({ 1338: offer({ gift: true }), 1400: offer({ freeShipping: true }) })
    const seven = await mount<Reel>('vio-reel', { experienceId: 7, noShell: true } as any)
    const eight = await mount<Reel>('vio-reel', { experienceId: 8, noShell: true } as any)
    for (let i = 0; i < 6; i++) for (const tag of [seven, eight]) await settle(tag)
    seven.expanded = true
    for (let i = 0; i < 4; i++) for (const tag of [seven, eight]) await settle(tag)
    expect(stack(seven)).toEqual(['percent: Rabatt −24%', 'gift: Kjøp nå og få en gave'])
    // Two videos on, the other reel's: its brand, its product (300 → 150), its tag's products.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    for (let i = 0; i < 2; i++) {
      ;(root(seven).querySelector('.ctrl.next') as HTMLButtonElement).click()
      await vi.advanceTimersByTimeAsync(600)
    }
    vi.useRealTimers()
    for (let i = 0; i < 4; i++) for (const tag of [seven, eight]) await settle(tag)
    expect(text(root(seven).querySelector('.title'))).toBe('Other')
    expect(asked).toHaveBeenLastCalledWith(1400)
    expect(stack(seven)).toEqual(['percent: Rabatt −50%', 'free-shipping: Gratis frakt'])
  })

  it('one below the other, only the video that plays has a product it shows now; the others say what is the campaign’s', async () => {
    offers(offer({ gift: true }))
    published.set(7, reel(7, { player: { fullscreen: false, opens: 'load' } }))
    const el = await watching()
    const blocks = Array.from(root(el).querySelectorAll<HTMLElement>('.surface'))
    expect(blocks).toHaveLength(2)
    // The reader is at the first block: its video is the one that plays.
    for (const o of FakeIntersectionObserver.instances.filter((o) => o.observed.includes(blocks[0]!))) o.cb([{ target: blocks[0], isIntersecting: true, intersectionRatio: 1 }])
    await rest(el)
    expect(cards(el)[0]!.classList.contains('current')).toBe(true)
    const said = (block: HTMLElement) => Array.from(block.querySelectorAll('.offers .offer-badge')).map((label) => label.getAttribute('data-offer'))
    expect(said(blocks[0]!)).toEqual(['percent', 'gift'])
    expect(said(blocks[1]!)).toEqual(['gift'])
  })
})

describe('vio-reel — the countdown to the campaign’s end', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    vi.setSystemTime(new Date('2026-12-11T21:22:55.000Z'))
  })

  it('counts down under the labels, each second, without the reel being drawn again', async () => {
    offers(offer({ gift: true, endsAt: '2026-12-14T12:00:00.000Z' }))
    const el = await watching()
    const box = root(el).querySelector('.offers')!
    expect(Array.from(box.children).map((c) => c.className)).toEqual(['offer-badges', 'offer-countdown light'])
    expect(countdown(el)!.getAttribute('role')).toBe('timer')
    expect(figures(el)).toEqual(['02', '14', '37', '05'])
    const drawn = vi.spyOn(el as unknown as { render: () => unknown }, 'render')
    vi.advanceTimersByTime(5000)
    expect(figures(el)).toEqual(['02', '14', '37', '00'])
    expect(drawn).not.toHaveBeenCalled()
  })

  it('stands alone when no label is true, and goes when the time is up', async () => {
    offers(offer({ endsAt: '2026-12-11T21:22:58.000Z' }))
    const el = await watching(9)
    expect(stack(el)).toEqual([])
    expect(figures(el)).toEqual(['00', '00', '00', '03'])
    vi.advanceTimersByTime(3000)
    await rest(el)
    expect(root(el).querySelector('.offers')).toBeNull()
  })

  it('a campaign with no end, one that has ended or one a hundred days away has no countdown', async () => {
    const given = offers(offer({ gift: true }))
    const el = await watching()
    for (const endsAt of [null, '2026-12-11T21:00:00.000Z', '2027-06-01T00:00:00.000Z']) {
      given.mockReturnValue(offer({ gift: true, endsAt }))
      ;(el as unknown as { requestUpdate: () => void }).requestUpdate()
      await rest(el)
      expect(stack(el)).toEqual(['percent: Rabatt −24%', 'gift: Kjøp nå og få en gave'])
      expect(countdown(el)).toBeNull()
    }
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops with the reel', async () => {
    offers(offer({ endsAt: '2026-12-14T12:00:00.000Z' }))
    const el = await watching()
    expect(vi.getTimerCount()).toBe(1)
    el.remove()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('vio-reel — the offer comes with the page’s bootstrap', () => {
  const brand = { id: 1338, name: 'Faves', commerce: { apiKey: 'k', channelId: '9', paymentMethods: ['vipps'], discountMethods: ['vipps'] }, discount: { ref: 'abc', gift: true, freeShipping: true } }
  const page = { campaign: null, campaigns: [{ id: 12, name: 'Faves Reels', isActive: true, status: 'active', endDate: '2099-01-01T00:00:00.000Z', primarySponsor: brand }] }

  it('reads it from the bootstrap: what the campaign’s codes give the reel’s brand', async () => {
    bootstrap = async () => page
    Vio.init({ apiKey, eventsBase: 'https://events.test', campaignId: 12 })
    const el = await watching()
    expect(stack(el)).toEqual(['percent: Rabatt −24%', 'free-shipping: Gratis frakt', 'gift: Kjøp nå og få en gave'])
    // And each card says the delivery is free.
    expect(cards(el).map((c) => text(c.querySelector('.free')))).toEqual(['Gratis frakt', 'Gratis frakt'])
  })

  it('a reel drawn before the bootstrap is in is drawn again when it arrives — also one with no products to wait for', async () => {
    let arrive!: () => void
    const held = new Promise<void>((resolve) => (arrive = resolve))
    bootstrap = async () => {
      await held
      return page
    }
    Vio.init({ apiKey, eventsBase: 'https://events.test', campaignId: 12 })
    const el = await watching(9)
    expect(root(el).querySelector('.surface video')).not.toBeNull()
    expect(root(el).querySelector('.offers')).toBeNull()
    arrive()
    await rest(el, 6)
    expect(stack(el)).toEqual(['free-shipping: Gratis frakt', 'gift: Kjøp nå og få en gave'])
  })
})

describe('vio-reel — the stack is a drawing over the video, and comes and goes with what is the video’s own', () => {
  it('takes no touch, and lies under the count of videos and the cards', () => {
    expect(says('.offers')).toContain('pointer-events: none')
    expect(says('.offers')).toContain('position: absolute')
    const z = (selector: string) => Number(/z-index: (\d+)/.exec(says(selector))?.[1])
    expect(z('.offers')).toBeLessThan(z('.nav'))
    expect(z('.offers')).toBeLessThan(z('.bottom'))
    // In the reel's own colour, its labels set to the right.
    expect(says('.offers')).toContain('--vio-offer-accent: var(--_mark)')
    expect(says('.offers')).toContain('--vio-offer-align: flex-end')
  })

  it('gives way with the title while the videos move under the frame, and comes in with it at another video', () => {
    expect(says('.surface[data-moving] .offers')).toContain('opacity: 0')
    expect(says('.surface[data-moving] .offers')).toBe(says('.surface[data-moving] .head'))
    expect(says('.surface[data-ease] .offers')).toBe(says('.surface[data-ease] .head'))
    expect(says('.offers')).toContain('animation: vio-reel-in-a 220ms')
    expect(says('.surface[data-arrive="b"] .offers')).toContain('animation-name: vio-reel-in-b')
  })

  it('in a block too short for all of it the countdown goes first', () => {
    expect(css).toMatch(/@container \(max-width: \d+px\) \{\s*\.offers \.offer-countdown \{ display: none; \}/)
    expect(css).toMatch(/@media \(max-height: \d+px\) \{\s*:host\(\[data-expanded\]\) \.offers \.offer-countdown \{ display: none; \}/)
  })
})

describe('vio-reel — «Salg» is a ribbon across the card’s corner', () => {
  it('a card whose price is lowered has the ribbon, and no sale tag under the price', async () => {
    offers(null)
    const el = await watching()
    const [first, second] = cards(el)
    expect(text(first!.querySelector('.ribbon'))).toBe('Salg')
    expect(first!.querySelector('.sale')).toBeNull()
    expect(first!.querySelector('.tags')).toBeNull()
    expect(first!.querySelector('.p')!.classList.contains('reduced')).toBe(true)
    // A card at its usual price has neither.
    expect(second!.querySelector('.ribbon, .sale')).toBeNull()
  })

  it('its word is the reel’s sale text without the discount, «Salg» when nothing else is left; none for an empty text', () => {
    expect(saleRibbonText('Salg')).toBe('Salg')
    expect(saleRibbonText(' Tilbud ')).toBe('Tilbud')
    expect(saleRibbonText('Kupp −{percent} %')).toBe('Kupp')
    expect(saleRibbonText('{percent}% rabatt')).toBe('rabatt')
    expect(saleRibbonText('−{percent} %')).toBe('Salg')
    expect(saleRibbonText('({percent})')).toBe('Salg')
    expect(saleRibbonText('')).toBe('')
    expect(saleRibbonText(null)).toBe('')
    // Too long for the corner: not a ribbon (the card keeps it as a tag).
    expect(saleRibbonText('Spar {percent} % i dag')).toBe('')
    expect(saleRibbonText('Kampanjepris')).toBe('')
  })

  it('takes no tap from its card', () => {
    expect(says('.card .ribbon')).toContain('pointer-events: none')
    expect(says('.card .ribbon')).toContain('overflow: hidden')
    expect(says('.card .ribbon b')).toContain('rotate(-45deg)')
  })
})

describe('vio-reel — «Gratis frakt» on the cards, from the campaign’s code', () => {
  it('every card says it when a code of the campaign frees the delivery, in the reel’s own words', async () => {
    offers(offer({ freeShipping: true }))
    const el = await watching()
    expect(cards(el).map((c) => text(c.querySelector('.tags .free')))).toEqual(['Gratis frakt', 'Gratis frakt'])
    unmountAll()
    resetReelPage()
    const worded = await watching(7, { freeShippingLabel: 'Fri frakt i dag' })
    expect(cards(worded).map((c) => text(c.querySelector('.tags .free')))).toEqual(['Fri frakt i dag', 'Fri frakt i dag'])
  })

  it('a reel that says no such text has no tag; a campaign that frees nothing leaves the cards to their rates', async () => {
    offers(offer({ freeShipping: true }))
    const silent = await watching(7, { freeShippingLabel: '' })
    expect(root(silent).querySelector('.card .free')).toBeNull()
    unmountAll()
    resetReelPage()
    offers(offer())
    const el = await watching()
    expect(root(el).querySelector('.card .free')).toBeNull()
  })
})

describe('vio-reel — one card in front, the next one dimmed', () => {
  /** jsdom lays nothing out: the row gets a phone's measures — 390 wide, cards 345 wide and 9 apart, 14 in from each end. */
  const row = (el: HTMLElement) => {
    const rail = root(el).querySelector('.rail') as HTMLElement
    cards(el).forEach((card, i) => Object.defineProperty(card, 'offsetLeft', { configurable: true, value: 14 + i * 354 }))
    let left = 0
    Object.defineProperty(rail, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => (left = v) })
    Object.defineProperty(rail, 'clientWidth', { configurable: true, value: 390 })
    Object.defineProperty(rail, 'scrollWidth', { configurable: true, value: 14 + cards(el).length * 354 - 9 + 14 })
    return {
      rail,
      slidesTo: (to: number) => {
        left = to
        rail.dispatchEvent(new Event('scroll'))
      },
    }
  }
  const front = (el: HTMLElement) => cards(el).map((c) => c.hasAttribute('data-front'))

  it('the row says which card it stands on, by hand, as it moves — nothing is drawn again', async () => {
    offers(null)
    const el = await watching()
    const { rail, slidesTo } = row(el)
    expect(rail.hasAttribute('data-fronted')).toBe(true)
    expect(front(el)).toEqual([true, false])
    const drawn = vi.spyOn(el as unknown as { render: () => unknown }, 'render')
    // Past half the way to the second card.
    slidesTo(200)
    expect(front(el)).toEqual([false, true])
    slidesTo(40)
    expect(front(el)).toEqual([true, false])
    expect(drawn).not.toHaveBeenCalled()
  })

  it('the cards that are neither in front nor the one the video shows are dimmed; the styles say so only for a row that has said which is in front', () => {
    expect(says('.rail[data-fronted] .card:not([data-front]):not(.current):not(:focus-visible)')).toBe('opacity: .4;')
    expect(says('.card')).not.toContain('opacity')
    // The shapes of a row on its way are dimmed the same, all but the one the row will stand on.
    expect(says('.coming-card')).toContain('opacity: .4')
    expect(says('.coming-card.front')).toBe('opacity: 1;')
  })

  it('a card fills the row but for the next one’s edge', () => {
    expect(says('.card')).toContain('width: var(--vio-reel-card-width, 95.3%)')
    expect(says('.rail')).toContain('gap: 9px')
    expect(says('.rail')).toContain('padding: 0 14px')
  })
})

describe('vio-reel — a card opens the product page with the offer', () => {
  it('asks the product page to say what the campaign offers', async () => {
    offers(offer({ gift: true }))
    const el = await watching()
    const opened: Array<Record<string, unknown>> = []
    document.addEventListener('vio:product-click', (e) => opened.push((e as CustomEvent).detail), { once: true })
    cards(el)[0]!.click()
    expect(opened).toHaveLength(1)
    expect(opened[0]).toMatchObject({ productId: '416052', sponsorId: '1338', campaignId: 12, pinnedBuy: true, showOffer: true })
  })
})
