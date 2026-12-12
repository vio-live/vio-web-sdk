// @vitest-environment jsdom
/**
 * `show-offer`: the product page drawn as the offer design — the labels over
 * the photo («−25%», «Gratis frakt», «Kjøp nå og få gave»), the countdown
 * to the campaign's end beside the price, and «Kjøp nå med Vipps» above the
 * quantity row in the pinned bar. A page asks with the attribute; a reel's
 * card asks for the product it opens, with its click. A page that does not
 * ask gets the product page of always.
 *
 * What is true about the delivery is said on every page: «Gratis frakt», in
 * green, under the price, and «Gratis» over the struck price of each delivery
 * the campaign frees — with a code (`Vio.campaignOffer`) or without one
 * (ADR-0051).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gql = vi.hoisted(() => ({
  getCartGraphQLOptions: vi.fn(async () => ({ sponsorResolved: true })),
  createCart: vi.fn(async () => ({ cart_id: 'cart-1', line_items: [] })),
  addItem: vi.fn(async () => ({ cart_id: 'cart-1', currency: 'NOK', line_items: [] })),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
  getCart: vi.fn(),
}))

vi.mock('../../core/api/cart-queries.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...gql,
}))

import { Vio } from '../../core/client.js'
import { VioProductDetail } from './vio-product-detail.js'
import { resetFailedLogos } from '../sponsor-identity.js'
import { ensureLocalStorage } from '../../core/cart/storage.testutil.js'
import { mount, unmountAll, settle } from '../test-harness.js'
import type { BootstrapResponse } from '../../core/types.js'

const SPONSOR = 4
const storage = ensureLocalStorage()
const DAY = 24 * 60 * 60 * 1000

type Detail = HTMLElement & Record<string, any>
type Rate = { id: string; name: string; price: number; currency: string }

const onSale = {
  id: 9,
  brand: 'Faves',
  title: 'Eye Shadow Stick',
  quantity: 10,
  price: { amount: 172, compare_at: 229, currency_code: 'NOK' },
  images: [
    { id: 1, url: 'https://img.test/1.jpg', order: 0 },
    { id: 2, url: 'https://img.test/2.jpg', order: 1 },
  ],
  options: [],
  variants: [],
}
const fullPrice = { ...onSale, price: { amount: 229, currency_code: 'NOK' } }
const variant = (id: number, size: string, amount: number, compare_at?: number) => ({
  id,
  title: size,
  quantity: 5,
  price: { amount, currency_code: 'NOK', ...(compare_at ? { compare_at } : {}) },
  images: [],
})
const sized = {
  ...fullPrice,
  options: [{ id: 1, name: 'Størrelse', order: 0, values: ['S', 'M'] }],
  variants: [variant(101, 'S', 150, 200), variant(102, 'M', 180)],
}

const RATES: Rate[] = [
  { id: 'r1', name: 'Posten - Pakke i postkassen', price: 59, currency: 'NOK' },
  { id: 'r2', name: 'Helthjem - Hentepakke', price: 59, currency: 'NOK' },
  { id: 'r3', name: 'Posten - Pakke til nærmeste hentested', price: 99, currency: 'NOK' },
]

let product: any = onSale
let rates: Rate[] | null = RATES
let methods: string[] = ['Vipps']

const selling = { apiKey: 'key-4', paymentMethods: ['vipps'], discountMethods: ['vipps'] }
/** The page's one campaign, with what its codes give the brand, its free shipping without a code and its end. */
function boot(offer: { discount?: unknown; freeShipping?: unknown; endDate?: string } = {}): BootstrapResponse {
  const block = {
    id: SPONSOR,
    name: 'Faves',
    logoUrl: null,
    avatarUrl: null,
    commerce: { ...selling, ...(offer.freeShipping ? { freeShipping: offer.freeShipping } : {}) },
    ...(offer.discount ? { discount: offer.discount } : {}),
  }
  return {
    campaign: { id: 38, name: 'Faves Reels' },
    primarySponsor: block,
    campaigns: [
      { id: 38, name: 'Faves Reels', status: 'active', isActive: true, isDefault: true, primarySponsor: block, slots: [], ...(offer.endDate ? { endDate: offer.endDate } : {}) },
    ],
  } as never
}
const facade = () => Vio as unknown as { cachedBootstrap: BootstrapResponse | null }

/** The brand's cart with one line, and the free shippings it has. */
function seedCart(shippingDiscounts: Array<{ source: string; title?: string; code?: string; amount: number; currency?: string }> = []) {
  const carts = (Vio.cart as unknown as { cartsBySponsor: Map<number, unknown> }).cartsBySponsor
  carts.set(SPONSOR, {
    sponsorId: SPONSOR,
    sponsorName: 'Faves',
    currency: 'NOK',
    items: [{ id: 'l1', productId: 77, sponsorId: SPONSOR, brand: 'Faves', name: 'Mascara', unitPrice: 209, quantity: 1, currency: 'NOK' }],
    shippingDiscounts,
  })
  ;(Vio.cart as unknown as { emit: () => void }).emit()
}

beforeEach(() => {
  product = onSale
  rates = RATES
  methods = ['Vipps']
  storage.clear()
  Vio.cart.clearAllCarts()
  resetFailedLogos()
  facade().cachedBootstrap = boot()
  const proto = VioProductDetail.prototype as any
  vi.spyOn(proto, 'loadVippsButton').mockResolvedValue(undefined)
  vi.spyOn(proto, 'loadAvailablePaymentMethods').mockImplementation(async function (this: any) {
    this.availableMethods = methods
    // Express is on for the brand: the Vipps button opens the app, and says so under it.
    this.vippsExpress = methods.includes('Vipps')
  })
  vi.spyOn(Vio.checkout, 'prepareApplePayFor').mockResolvedValue({ available: false, show: async () => {} } as any)
  vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true)
  vi.spyOn(Vio, 'commerceFor').mockImplementation(
    () =>
      ({
        channel: {
          product: {
            getByIds: vi.fn().mockImplementation(async () => [product]),
            getSellerCompany: vi.fn().mockResolvedValue('Faves AS'),
            getShippingRates: vi.fn().mockImplementation(async () => rates),
          },
        },
      }) as any,
  )
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(async () => {
  await Vio.cart.waitForCartMutations(SPONSOR)
  unmountAll()
  Vio.cart.clearAllCarts()
  facade().cachedBootstrap = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const root = (el: HTMLElement) => el.shadowRoot!
const text = (n: Element | null | undefined) => n?.textContent?.replace(/\s+/g, ' ').trim()
const labels = (el: HTMLElement) => [...root(el).querySelectorAll('.gallery-offer .offer-badge')].map((b) => b.getAttribute('data-offer'))
const countdown = (el: HTMLElement) => root(el).querySelector('.offer-countdown')
const shipping = (el: HTMLElement) => root(el).querySelector('[part="delivery-shipping"]')
const bar = (el: HTMLElement) => root(el).querySelector<HTMLElement>('.buy-bar')
const barOrder = (el: HTMLElement) =>
  [...(bar(el)?.children ?? [])].map((c) => (c.classList.contains('qty-cta-row') ? 'row' : c.getAttribute('data-vio-cta') ?? c.className))
/** Each delivery of «Frakt & retur»: what its price cell reads, and whether it is drawn as free. */
const deliveries = (el: HTMLElement) =>
  [...root(el).querySelectorAll('.sr-rates li')].map((li) => ({
    price: text(li.querySelector('.sr-price')),
    free: li.classList.contains('sr-free'),
    tag: text(li.querySelector('.sr-free-tag')) ?? null,
  }))

async function click(el: Detail, card: Record<string, unknown> = {}) {
  document.dispatchEvent(new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: String(SPONSOR), ...card } }))
  for (let i = 0; i < 6; i++) await settle(el)
}
async function open(card: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  const el = await mount<Detail>('vio-product-detail', props as any)
  await click(el, card)
  expect(el.open).toBe(true)
  return el
}

const CODES_GIVE_ALL = { ref: 'abc', gift: true, freeShipping: true }
const inDays = (days: number) => new Date(Date.now() + days * DAY + 5000).toISOString()

describe('vio-product-detail — the offer design (`show-offer`)', () => {
  it('opened by a card of the page, from a campaign that says nothing now: the product page of always — even with a lower price', async () => {
    // A code that promises nothing, and an end too far away to count down to.
    facade().cachedBootstrap = boot({ discount: { ref: 'abc' }, endDate: inDays(150) })
    const el = await open()
    expect(el.hasAttribute('show-offer')).toBe(false)
    expect(root(el).querySelector('.modal')!.className).toBe('modal')
    expect(root(el).querySelector('.gallery-offer')).toBeNull()
    expect(root(el).querySelector('.offer-badge')).toBeNull()
    expect(countdown(el)).toBeNull()
    expect(root(el).querySelector('.price-figures')).toBeNull()
    expect(bar(el)).toBeNull()
    // Vipps, then the row, in the buy zone.
    const vipps = root(el).querySelector('.buy [data-vio-cta="vipps"]')!
    const row = root(el).querySelector('.buy .qty-cta-row')!
    expect(vipps.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('opened by a card of the page, from a campaign that says something now: the offer design all the same (Faves, 2026-12-12)', async () => {
    // What the video promises, the product page says whichever card opened it: the reel's or the page's own.
    facade().cachedBootstrap = boot({ discount: CODES_GIVE_ALL, endDate: inDays(2) })
    const el = await open()
    expect(el.hasAttribute('show-offer')).toBe(false)
    expect(root(el).querySelector('.modal')!.className).toBe('modal offer')
    expect(labels(el)).toEqual(['percent', 'free-shipping', 'gift'])
    expect(countdown(el)!.querySelector('[data-unit="days"]')!.textContent).toBe('02')
    unmountAll()

    // Any one of them is enough: the countdown alone…
    facade().cachedBootstrap = boot({ endDate: inDays(2) })
    const ending = await open()
    expect(root(ending).querySelector('.modal')!.className).toBe('modal offer')
    expect(countdown(ending)).not.toBeNull()
    unmountAll()

    // …or the gift alone.
    facade().cachedBootstrap = boot({ discount: { ref: 'abc', gift: true } })
    const gift = await open()
    expect(root(gift).querySelector('.modal')!.className).toBe('modal offer')
    expect(labels(gift)).toEqual(['percent', 'gift'])
    expect(countdown(gift)).toBeNull()
  })

  it('a page asks with the attribute: the labels are part of the gallery, top of the photo, and take the page\'s offer', async () => {
    facade().cachedBootstrap = boot({ discount: CODES_GIVE_ALL })
    const el = await open({}, { showOffer: true })
    expect(el.hasAttribute('show-offer')).toBe(true)
    expect(root(el).querySelector('.modal')!.classList.contains('offer')).toBe(true)
    const over = root(el).querySelector('.gallery-offer')!
    expect(over.getAttribute('part')).toBe('offer-badges')
    expect(over.closest('.gallery')).not.toBeNull()
    expect(labels(el)).toEqual(['percent', 'free-shipping', 'gift'])
    expect(text(over.querySelector('[data-offer="percent"]'))).toBe('Rabatt −25%')
  })

  it('the percentage at the top left; «Gratis frakt» and the gift a stack at the bottom left, above the dots (Faves, 2026-12-12)', async () => {
    facade().cachedBootstrap = boot({ discount: CODES_GIVE_ALL })
    const el = await open({}, { showOffer: true })
    const top = root(el).querySelector('.gallery-offer:not(.bottom)')!
    const bottom = root(el).querySelector('.gallery-offer.bottom')!
    expect([...top.querySelectorAll('.offer-badge')].map((b) => b.getAttribute('data-offer'))).toEqual(['percent'])
    expect([...bottom.querySelectorAll('.offer-badge')].map((b) => b.getAttribute('data-offer'))).toEqual(['free-shipping', 'gift'])
    expect(bottom.getAttribute('part')).toBe('offer-badges offer-badges-bottom')
    expect(text(bottom.querySelector('[data-offer="gift"]'))).toBe('Kjøp nå og få gave')
    expect(bottom.classList.contains('over-dots')).toBe(!!root(el).querySelector('.carousel-dots'))
    const css = [(VioProductDetail as any).styles].flat(Infinity).map((s: any) => s.cssText).join('\n') as string
    expect(css).toContain('.gallery-offer.bottom { top: auto; bottom: 12px; }')
    expect(css).toContain('.gallery-offer.bottom.over-dots { bottom: 34px; }')
  })

  it('no percentage: only the bottom stack; nothing the campaign gives: only the top one', async () => {
    product = fullPrice
    facade().cachedBootstrap = boot({ discount: CODES_GIVE_ALL })
    const el = await open({}, { showOffer: true })
    expect(root(el).querySelector('.gallery-offer:not(.bottom)')).toBeNull()
    expect(labels(el)).toEqual(['free-shipping', 'gift'])
    unmountAll()

    product = onSale
    facade().cachedBootstrap = boot({ discount: { ref: 'abc' } })
    const pct = await open({}, { showOffer: true })
    expect(root(pct).querySelector('.gallery-offer.bottom')).toBeNull()
    expect(labels(pct)).toEqual(['percent'])
  })

  it('the thumbnails gallery carries them too, over its main photo', async () => {
    const el = await open({}, { showOffer: true, gallery: 'thumbs' })
    expect(root(el).querySelector('.gallery-main .gallery-offer')).not.toBeNull()
    expect(labels(el)).toEqual(['percent'])
  })

  it('the percentage is the price shown against the struck price beside it; no struck price, no label', async () => {
    const el = await open({}, { showOffer: true })
    expect(labels(el)).toEqual(['percent'])
    unmountAll()

    product = fullPrice
    const plain = await open({}, { showOffer: true })
    expect(root(plain).querySelector('.gallery-offer')).toBeNull()
  })

  it('…and it is the chosen variant\'s', async () => {
    product = sized
    const el = await open({}, { showOffer: true })
    const pick = (value: string) =>
      [...root(el).querySelectorAll<HTMLButtonElement>('.option-group button')].find((b) => text(b) === value)!.click()
    pick('S')
    await settle(el)
    expect(text(root(el).querySelector('[data-offer="percent"]'))).toBe('Rabatt −25%')
    pick('M')
    await settle(el)
    expect(root(el).querySelector('[data-offer="percent"]')).toBeNull()
  })

  it('the gift a code of the campaign adds to any cart of the brand', async () => {
    product = fullPrice
    facade().cachedBootstrap = boot({ discount: { ref: 'abc', gift: true } })
    const el = await open({}, { showOffer: true })
    expect(labels(el)).toEqual(['gift'])
    unmountAll()

    // Only the reference: nothing is promised.
    facade().cachedBootstrap = boot({ discount: { ref: 'abc' } })
    const none = await open({}, { showOffer: true })
    expect(root(none).querySelector('.gallery-offer')).toBeNull()
  })

  it('the countdown to the campaign\'s end, at the end of the price row', async () => {
    facade().cachedBootstrap = boot({ endDate: inDays(2) })
    const el = await open({}, { showOffer: true })
    const row = root(el).querySelector('.headline .price-row')!
    expect(row.querySelector('.price-figures')).not.toBeNull()
    expect(row.lastElementChild).toBe(countdown(el))
    expect(countdown(el)!.classList.contains('dark')).toBe(true)
    expect(countdown(el)!.querySelector('[data-unit="days"]')!.textContent).toBe('02')
    expect(text(countdown(el)!.querySelector('.oc-label'))).toBe('Kampanjen slutter om')
  })

  it('a lowered price is red, as its label over the photo; a full price keeps the page’s colour (Angelo, 2026-12-11)', async () => {
    const el = await open({}, { showOffer: true })
    expect(root(el).querySelector('.price-row .price')!.classList.contains('reduced')).toBe(true)
    unmountAll()
    product = fullPrice
    const full = await open({}, { showOffer: true })
    expect(root(full).querySelector('.price-row .price')!.classList.contains('reduced')).toBe(false)
    // The red: the page's own for such a price, or villoid.no's — only in this design.
    const css = [(VioProductDetail as any).styles].flat(Infinity).map((s: any) => s.cssText).join('\n') as string
    expect(css).toContain('--_sale: var(--vio-promo-price-color, #c40000);')
    expect(css).toContain('.modal.offer .price.reduced, .modal.offer .price .price-main.reduced { color: var(--_sale); }')
    expect(css).toContain('.offer-badge.percent { padding: 5px 9px; font-size: 12px; letter-spacing: .04em; background: var(--vio-offer-accent, var(--vio-promo-price-color, #c40000)); color: #fff; }')
    expect(css).not.toMatch(/(?<!\.modal\.offer )\.price\.reduced/)
  })

  it('a campaign without an end, or one that has ended: the price row has no countdown', async () => {
    const el = await open({}, { showOffer: true })
    expect(countdown(el)).toBeNull()
    expect(root(el).querySelector('.price-row .price-figures')).not.toBeNull()
    unmountAll()

    facade().cachedBootstrap = boot({ endDate: new Date(Date.now() - DAY).toISOString() })
    const ended = await open({}, { showOffer: true })
    expect(countdown(ended)).toBeNull()
  })

  it('a card asks for the product it opens (`showOffer` in its click), and the next click says again', async () => {
    // A campaign that says nothing now: only the card's ask draws the offer design.
    facade().cachedBootstrap = boot({ discount: { ref: 'abc' } })
    const el = await open({ showOffer: true, pinnedBuy: true })
    expect(el.hasAttribute('show-offer')).toBe(false)
    expect(root(el).querySelector('.modal')!.className).toBe('modal offer')
    expect(labels(el)).toEqual(['percent'])
    expect(barOrder(el)).toEqual(['vipps', 'row'])

    // Another card of the page, that does not ask: the product page of always.
    await click(el)
    expect(root(el).querySelector('.modal')!.className).toBe('modal')
    expect(root(el).querySelector('.gallery-offer')).toBeNull()
    expect(countdown(el)).toBeNull()
    expect(bar(el)).toBeNull()
  })

  it('every photo has a dot that brings it', async () => {
    const el = await open({}, { showOffer: true, gallery: 'carousel' })
    const dots = [...root(el).querySelectorAll<HTMLButtonElement>('.carousel-dots .carousel-dot-hit')]
    expect(dots).toHaveLength(2)
    expect(dots[0]!.getAttribute('aria-current')).toBe('true')
    dots[1]!.click()
    await settle(el)
    expect(el.activeImageIndex).toBe(1)
    unmountAll()

    // Not asked for: the dots of always, which only show where the photos are.
    const plain = await open({}, { gallery: 'carousel' })
    expect(root(plain).querySelector('.carousel-dot-hit')).toBeNull()
    expect(root(plain).querySelectorAll('.carousel-dots .carousel-dot')).toHaveLength(2)
  })
})

describe('vio-product-detail — the buy block of the offer design', () => {
  it('pinned: «Kjøp nå med Vipps» first, then quantity + «Legg i handlekurv»; without `show-offer` the row comes first', async () => {
    const el = await open({}, { showOffer: true, pinnedBuy: true })
    expect(barOrder(el)).toEqual(['vipps', 'row'])
    expect(root(el).querySelectorAll('[data-vio-cta="vipps"]')).toHaveLength(1)
    expect(root(el).querySelectorAll('.qty-cta-row')).toHaveLength(1)
    // What it says about Vipps stays in the page: in the bar it took the price out of the first view.
    expect(root(el).querySelector('.buy-bar .vipps-note')).toBeNull()
    expect(root(el).querySelector('.buy .vipps-note')).not.toBeNull()
    unmountAll()

    const plain = await open({}, { pinnedBuy: true })
    expect(barOrder(plain)).toEqual(['row', 'vipps'])
  })

  it('a brand without Vipps: the bar is the row alone; while the ways to pay load, the room of the button is held above it', async () => {
    methods = ['Klarna']
    const el = await open({}, { showOffer: true, pinnedBuy: true })
    expect(barOrder(el)).toEqual(['row'])
    expect(root(el).querySelector('.vipps-note')).toBeNull()

    el.availableMethods = null
    el.methodsLoading = true
    el.requestUpdate()
    await settle(el)
    expect(bar(el)!.firstElementChild!.classList.contains('buy-pending')).toBe(true)
    expect(bar(el)!.lastElementChild!.classList.contains('qty-cta-row')).toBe(true)
  })

  it('out of stock: no Vipps button, the row says so', async () => {
    product = { ...onSale, quantity: 0 }
    const el = await open({}, { showOffer: true, pinnedBuy: true })
    expect(barOrder(el)).toEqual(['row'])
    expect(bar(el)!.querySelector<HTMLButtonElement>('.add-to-cart')!.disabled).toBe(true)
  })

  it('not pinned: the same order, in the buy zone, with the note under the Vipps button', async () => {
    const el = await open({}, { showOffer: true })
    expect(bar(el)).toBeNull()
    const zone = root(el).querySelector('.buy')!
    const vipps = zone.querySelector('[data-vio-cta="vipps"]')!
    const note = zone.querySelector('.vipps-note')!
    const row = zone.querySelector('.qty-cta-row')!
    expect(vipps.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(note.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('vio-product-detail — a delivery the campaign frees', () => {
  it('with a code of the campaign: «Gratis frakt» under the price, «Gratis» on the cheapest delivery and those that cost no more — a dearer one keeps its price', async () => {
    facade().cachedBootstrap = boot({ discount: { ref: 'abc', freeShipping: true } })
    const el = await open({}, { showOffer: true })
    expect(labels(el)).toEqual(['percent', 'free-shipping'])
    expect(text(shipping(el))).toBe('Gratis frakt')
    expect(shipping(el)!.classList.contains('delivery-free')).toBe(true)
    expect(deliveries(el)).toEqual([
      { price: 'Ordinær pris 59 Kr Gratis', free: true, tag: null },
      { price: 'Ordinær pris 59 Kr Gratis', free: true, tag: null },
      { price: '99 Kr', free: false, tag: null },
    ])
    // The price it had is struck, under «Gratis».
    const cell = root(el).querySelector('.sr-rates li.sr-free .sr-price')!
    expect(cell.classList.contains('sr-price-free')).toBe(true)
    expect(cell.querySelector('.sr-was')!.tagName).toBe('S')
    expect(text(cell.querySelector('.sr-gratis'))).toBe('Gratis')
    // The label over the photo says it: no second «Gratis frakt» under the price.
    expect(root(el).querySelector('.free-shipping-note')).toBeNull()
  })

  it('…and a card that does not ask gets it too: the campaign frees the delivery, so the page draws the offer design by itself', async () => {
    facade().cachedBootstrap = boot({ discount: { ref: 'abc', freeShipping: true } })
    const el = await open()
    expect(root(el).querySelector('.modal')!.className).toBe('modal offer')
    expect(labels(el)).toEqual(['percent', 'free-shipping'])
    expect(text(shipping(el))).toBe('Gratis frakt')
    expect(shipping(el)!.classList.contains('delivery-free')).toBe(true)
    expect(deliveries(el).map((d) => d.price)).toEqual(['Ordinær pris 59 Kr Gratis', 'Ordinær pris 59 Kr Gratis', '99 Kr'])
  })

  it('a pick-up is not the delivery the code frees: the cheapest delivery sets what is free', async () => {
    rates = [{ id: 'r0', name: 'Hent i butikk', price: 19, currency: 'NOK' }, ...RATES]
    facade().cachedBootstrap = boot({ discount: { ref: 'abc', freeShipping: true } })
    const el = await open({}, { showOffer: true })
    expect(deliveries(el).map((d) => d.free)).toEqual([true, true, true, false])
  })

  it('nothing the campaign frees: «Frakt fra 59 Kr», every delivery at its price, no label', async () => {
    facade().cachedBootstrap = boot({ discount: { ref: 'abc' } })
    const el = await open({}, { showOffer: true })
    expect(labels(el)).toEqual(['percent'])
    expect(text(shipping(el))).toBe('Frakt fra 59 Kr')
    expect(shipping(el)!.classList.contains('delivery-free')).toBe(false)
    expect(deliveries(el).map((d) => d.price)).toEqual(['59 Kr', '59 Kr', '99 Kr'])
  })

  it('without a code (ADR-0051): the same label, line and «Gratis», up to the campaign\'s method', async () => {
    facade().cachedBootstrap = boot({ freeShipping: { shippingId: 'r1', name: 'Posten - Pakke i postkassen', countries: ['NO'] } })
    const el = await open({}, { showOffer: true })
    expect(labels(el)).toEqual(['percent', 'free-shipping'])
    expect(text(shipping(el))).toBe('Gratis frakt')
    expect(shipping(el)!.classList.contains('delivery-free')).toBe(true)
    expect(deliveries(el)).toEqual([
      { price: 'Ordinær pris 59 Kr Gratis', free: true, tag: null },
      { price: 'Ordinær pris 59 Kr Gratis', free: true, tag: null },
      { price: '99 Kr', free: false, tag: null },
    ])
    expect(root(el).querySelector('.free-shipping-note')).toBeNull()
    unmountAll()

    // Not asked for: as the page said it before — its own note under the price and the pill on each row.
    const plain = await open()
    expect(text(root(plain).querySelector('.free-shipping-note'))).toBe('Gratis frakt')
    expect(deliveries(plain).map((d) => d.tag)).toEqual(['Bare i artikkelen', 'Bare i artikkelen', null])
    expect(text(shipping(plain))).toBe('Gratis frakt')
  })

  it('a delivery that costs nothing by itself reads «Gratis», with no price struck', async () => {
    rates = [{ id: 'r0', name: 'Posten - Pakke i postkassen', price: 0, currency: 'NOK' }, RATES[2]!]
    const el = await open({}, { showOffer: true })
    expect(labels(el)).toEqual(['percent', 'free-shipping'])
    expect(text(shipping(el))).toBe('Gratis frakt')
    expect(deliveries(el)).toEqual([
      { price: 'Gratis', free: false, tag: null },
      { price: '99 Kr', free: false, tag: null },
    ])
  })

  it('once the cart has a line its answer counts: a code the cart did not get frees nothing', async () => {
    facade().cachedBootstrap = boot({ discount: { ref: 'abc', freeShipping: true } })
    seedCart()
    const el = await open({}, { showOffer: true })
    expect(labels(el)).toEqual(['percent'])
    expect(text(shipping(el))).toBe('Frakt fra 59 Kr')
    expect(deliveries(el).map((d) => d.price)).toEqual(['59 Kr', '59 Kr', '99 Kr'])

    // …and the one it got does, up to what it takes off — named under the price, as the cart names it.
    seedCart([{ source: 'CODE', code: 'FAVESFRAKT', title: 'FAVESFRAKT', amount: 59, currency: 'NOK' }])
    await settle(el)
    expect(labels(el)).toEqual(['percent', 'free-shipping'])
    expect(text(shipping(el))).toBe('Gratis frakt')
    expect(deliveries(el).map((d) => d.free)).toEqual([true, true, false])
    expect(text(root(el).querySelector('.free-shipping-note'))).toBe('FAVESFRAKT Gratis frakt')
  })

  it('a brand whose checkout picks the delivery: nothing is said to be free', async () => {
    facade().cachedBootstrap = boot({ discount: { ref: 'abc', freeShipping: true } })
    const el = await open({}, { showOffer: true })
    el.shippingAtCheckout = true
    el.shippingFrom = null
    el.shippingRates = []
    await settle(el)
    expect(labels(el)).toEqual(['percent'])
    expect(text(shipping(el))).toBe('Frakt beregnes i kassen')
    expect(shipping(el)!.classList.contains('delivery-free')).toBe(false)
  })
})

describe('vio-product-detail — the offer design with the pinned row: the price is in the first view', () => {
  const panel = (el: HTMLElement) => root(el).querySelector<HTMLElement>('.modal')!
  const under = (el: HTMLElement) => panel(el).style.getPropertyValue('--_offer-under')
  const styles = () => [(VioProductDetail as any).styles].flat(Infinity).map((s: any) => s.cssText).join('\n') as string
  const rect = (bottom: number) => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect
  /** Where the photo ends and where the line about the delivery ends, as a browser would lay them out. */
  function layOut(photoEnds: number, lineEnds: number) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('carousel-track') || this.classList.contains('gallery-main')) return rect(photoEnds)
      if (this.classList.contains('delivery-note')) return rect(lineEnds)
      return rect(0)
    })
  }
  async function draw(el: Detail) {
    el.requestUpdate()
    await settle(el)
  }

  it('what stands under the photo is written on the panel with every draw: the photo takes what is left above the row', async () => {
    const el = await open({}, { showOffer: true, pinnedBuy: true })
    // A name of three lines, the price row and the line about the delivery: 190.5 px.
    layOut(514, 704.5)
    await draw(el)
    expect(under(el)).toBe('191px')
    // A name of one line leaves the photo more.
    layOut(571.5, 704.4)
    await draw(el)
    expect(under(el)).toBe('133px')
    // Closed: nothing is kept for the next product.
    el.open = false
    await settle(el)
    expect(under(el)).toBe('')
  })

  it('…and again when the name wraps anew', async () => {
    let wraps: () => void = () => {}
    const watched: Element[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(tell: () => void) {
          wraps = tell
        }
        observe(el: Element) {
          watched.push(el)
        }
        unobserve() {}
        disconnect() {}
      },
    )
    const el = await open({}, { showOffer: true, pinnedBuy: true })
    expect(watched.at(-1)).toBe(root(el).querySelector('.headline'))
    layOut(500, 720)
    wraps()
    expect(under(el)).toBe('220px')
  })

  it('only with both: not without `show-offer`, nor with it when the row is not pinned', async () => {
    layOut(514, 704.5)
    const pinned = await open({}, { pinnedBuy: true })
    expect(under(pinned)).toBe('')
    expect(panel(pinned).classList.contains('offer')).toBe(false)
    unmountAll()

    const offer = await open({}, { showOffer: true })
    expect(under(offer)).toBe('')
    expect(root(offer).querySelector('.body')!.classList.contains('pins-buy')).toBe(false)
    unmountAll()

    const both = await open({ showOffer: true, pinnedBuy: true })
    expect(under(both)).toBe('191px')
    expect(root(both).querySelector('.modal.offer .body.pins-buy .gallery')).not.toBeNull()
  })

  it('the photo is as tall as the sheet leaves it — in the small-viewport unit, `vh` behind it —, never under 240 px, and shown whole', () => {
    const css = styles()
    expect(css).toMatch(/\.modal\.offer \{\s*--_offer-sheet: 92vh;\s*--_offer-top: 69px;\s*--_offer-under: 191px;/)
    expect(css).toMatch(/@supports \(height: 1svh\) \{\s*\.modal\.offer \{ --_offer-sheet: 92svh; \}/)
    const rule = css.match(/\.modal\.offer \.body\.pins-buy \.carousel-slide,\s*\.modal\.offer \.body\.pins-buy \.gallery-main \{([^}]*)\}/)?.[1] ?? ''
    // Never taller than the page lets a photo be, never under the minimum.
    expect(rule).toMatch(/max-height: min\(\s*var\(--vio-detail-image-max-height, 85vh\),\s*max\(\s*240px,/)
    expect(rule).toContain('var(--_offer-sheet) - var(--_offer-top)')
    expect(rule).toContain('env(safe-area-inset-bottom, 0px)')
    expect(rule).toContain('var(--_offer-under)')
    expect(css).toMatch(/\.modal\.offer \.body\.pins-buy \{ --vio-detail-image-fit: contain; \}/)
  })

  it('the first-time hint: its text above the whole bar when «Kjøp nå med Vipps» is above the row, the hand on the row', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /pointer: coarse/.test(q), addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal('IntersectionObserver', undefined)
    const el = await open({ showOffer: true, pinnedBuy: true, cartHint: true })
    await new Promise((done) => setTimeout(done, 400))
    await settle(el)
    const hint = bar(el)!.querySelector('.qty-cta-row.hinted .cart-hint')!
    expect(hint.querySelector('i')).not.toBeNull()
    // The row comes after the Vipps button: what lifts the text over the bar.
    expect(root(el).querySelector('.modal.offer .buy-bar > * + .qty-cta-row .cart-hint b')).toBe(hint.querySelector('b'))
    expect(styles()).toMatch(
      /\.modal\.offer \.buy-bar > \* \+ \.qty-cta-row \.cart-hint b \{\s*bottom: calc\(100% \+ var\(--vio-detail-button-height, 48px\) \+ 37px\);/,
    )
    // It takes no touch, wherever it is drawn.
    expect(styles()).toMatch(/\.cart-hint \{[^}]*pointer-events: none;/)
  })

  it('…and right above the row, as always, when nothing is above it: without `show-offer`, or a brand without Vipps', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /pointer: coarse/.test(q), addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal('IntersectionObserver', undefined)
    const lifted = '.modal.offer .buy-bar > * + .qty-cta-row .cart-hint b'
    const plain = await open({ pinnedBuy: true, cartHint: true })
    await new Promise((done) => setTimeout(done, 400))
    await settle(plain)
    expect(bar(plain)!.querySelector('.qty-cta-row.hinted .cart-hint b')).not.toBeNull()
    expect(root(plain).querySelector(lifted)).toBeNull()
    unmountAll()

    methods = ['Klarna']
    const noVipps = await open({ showOffer: true, pinnedBuy: true, cartHint: true })
    await new Promise((done) => setTimeout(done, 400))
    await settle(noVipps)
    expect(bar(noVipps)!.querySelector('.qty-cta-row.hinted .cart-hint b')).not.toBeNull()
    expect(root(noVipps).querySelector(lifted)).toBeNull()
  })
})
