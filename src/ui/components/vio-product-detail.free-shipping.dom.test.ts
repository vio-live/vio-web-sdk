// @vitest-environment jsdom
/**
 * The cart's free shipping from a code, on the product page (Angelo,
 * 2026-12-04): under the price, after the brand's promotion, as the cart names
 * it — «ALLERFRAKT · Gratis frakt» when the campaign shows its code, just
 * «Gratis frakt» when it does not — and «Frakt fra 39 Kr» says «Gratis frakt»
 * when the code takes the cheapest delivery off. Only once the cart has a line:
 * before, the page knows the campaign's code only by reference.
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

const product = {
  id: 9,
  brand: 'Careless',
  title: 'Vilde',
  quantity: 5,
  price: { amount: 899, currency_code: 'NOK' },
  images: [],
  variants: [],
  options: [],
}

const BOOT: BootstrapResponse = {
  campaign: { id: 10, name: 'Default' },
  primarySponsor: { id: SPONSOR, name: 'Careless', logoUrl: null, avatarUrl: null, commerce: { apiKey: 'key-4' } },
} as never

const facade = () => Vio as unknown as { cachedBootstrap: BootstrapResponse | null }

async function openDetail(): Promise<HTMLElement & { open: boolean; buyWithVipps: () => void }> {
  const el = await mount<HTMLElement & { open: boolean; buyWithVipps: () => void }>('vio-product-detail')
  document.dispatchEvent(
    new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: String(SPONSOR) } }),
  )
  for (let i = 0; i < 5; i++) await settle(el)
  expect(el.open).toBe(true)
  return el
}

type ShippingDiscount = { source: 'CODE' | 'PROMOTION' | 'CAMPAIGN'; code?: string; title?: string; amount: number; currency?: string }

/** The brand's cart with one line and, when given, its free shippings. */
function seedCart(shippingDiscounts?: ShippingDiscount[], items = 1) {
  const carts = (Vio.cart as unknown as { cartsBySponsor: Map<number, unknown> }).cartsBySponsor
  carts.set(SPONSOR, {
    sponsorId: SPONSOR,
    sponsorName: 'Careless',
    currency: 'NOK',
    items: items > 0
      ? [{ id: 'l1', productId: 77, sponsorId: SPONSOR, brand: 'Careless', name: 'Genser', unitPrice: 1299, quantity: 1, currency: 'NOK' }]
      : [],
    ...(shippingDiscounts ? { shippingDiscounts } : {}),
  })
  ;(Vio.cart as unknown as { emit: () => void }).emit()
}

const SHOWN: ShippingDiscount = { source: 'CODE', code: 'ALLERFRAKT', title: 'ALLERFRAKT', amount: 39, currency: 'NOK' }
const HIDDEN: ShippingDiscount = { source: 'CODE', title: 'Gratis frakt', amount: 39, currency: 'NOK' }

const freeNote = (el: HTMLElement) => el.shadowRoot!.querySelector('.free-shipping-note')
const text = (n: Element | null | undefined) => n?.textContent?.replace(/\s+/g, ' ').trim()

describe('vio-product-detail — the cart\'s free shipping from a code', () => {
  beforeEach(() => {
    storage.clear()
    Vio.cart.clearAllCarts()
    resetFailedLogos()
    facade().cachedBootstrap = BOOT
    const proto = VioProductDetail.prototype as unknown as Record<string, unknown>
    for (const m of ['loadAvailablePaymentMethods', 'loadVippsButton']) {
      if (typeof proto[m] === 'function') vi.spyOn(proto as never, m as never).mockResolvedValue(undefined as never)
    }
    vi.spyOn(Vio.checkout, 'prepareApplePayFor').mockResolvedValue({ available: false, show: async () => {} } as never)
    vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true)
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({
      channel: {
        product: {
          getByIds: vi.fn().mockResolvedValue([product]),
          getSellerCompany: vi.fn().mockResolvedValue('Careless AS'),
        },
      },
    } as never)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(async () => {
    await Vio.cart.waitForCartMutations(SPONSOR)
    unmountAll()
    Vio.cart.clearAllCarts()
    facade().cachedBootstrap = null
    vi.restoreAllMocks()
  })

  it('a campaign that shows its code: «ALLERFRAKT · Gratis frakt» under the price', async () => {
    seedCart([SHOWN])
    const el = await openDetail()
    expect(text(freeNote(el))).toBe('ALLERFRAKT Gratis frakt')
    expect(freeNote(el)?.closest('.headline')).toBeTruthy()
  })

  it('a campaign that hides its code: just «Gratis frakt», the code nowhere', async () => {
    seedCart([HIDDEN])
    const el = await openDetail()
    expect(text(freeNote(el))).toBe('Gratis frakt')
    expect(el.shadowRoot!.textContent).not.toContain('ALLERFRAKT')
  })

  it('nothing without a free shipping from a code, nor with an empty cart', async () => {
    seedCart()
    const el = await openDetail()
    expect(freeNote(el)).toBeNull()
    unmountAll()
    seedCart([SHOWN], 0)
    const empty = await openDetail()
    expect(freeNote(empty)).toBeNull()
  })

  it('the brand\'s own free shipping (a promotion) is not this note', async () => {
    seedCart([{ source: 'PROMOTION', title: 'Fri frakt', amount: 39, currency: 'NOK' }])
    const el = await openDetail()
    expect(freeNote(el)).toBeNull()
  })

  it('shows up when the cart gets it while the page is open', async () => {
    const el = await openDetail()
    expect(freeNote(el)).toBeNull()
    seedCart([SHOWN])
    await settle(el)
    expect(text(freeNote(el))).toBe('ALLERFRAKT Gratis frakt')
  })

  it('«Frakt fra 39 Kr» says «Gratis frakt» when the code takes the cheapest delivery off', async () => {
    const el = await openDetail()
    ;(el as unknown as { shippingFrom: { price: number; currency: string } }).shippingFrom = { price: 39, currency: 'NOK' }
    await settle(el)
    const shipping = () => text(el.shadowRoot!.querySelector('[part="delivery-shipping"]'))
    expect(shipping()).toBe('Frakt fra 39 Kr')
    seedCart([SHOWN])
    await settle(el)
    expect(shipping()).toBe('Gratis frakt')
  })
})

describe('vio-product-detail — the campaign\'s free shipping (ADR-0051)', () => {
  const POSTEN = { shippingId: 'ship-posten', name: 'Posten', countries: ['NO'] }
  const CAMPAIGN_FREE: ShippingDiscount = { source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39, currency: 'NOK' }
  const CODE_FREE: ShippingDiscount = { source: 'CODE', code: 'FRIFRAKT', title: 'FRIFRAKT', amount: 39, currency: 'NOK' }
  const block = (freeShipping?: unknown) => ({
    id: SPONSOR,
    name: 'Brand',
    logoUrl: null,
    avatarUrl: null,
    commerce: { apiKey: 'key-4', ...(freeShipping !== undefined ? { freeShipping } : {}) },
  })
  /** The default campaign 10 without it; campaign 11 of the same brand with it, when given. */
  const bootWith = (freeShipping: unknown, onDefault = true): BootstrapResponse =>
    ({
      campaign: { id: 10, name: 'Default' },
      primarySponsor: block(onDefault ? freeShipping : undefined),
      campaigns: [
        { id: 10, name: 'Default', status: 'active', isDefault: true, primarySponsor: block(onDefault ? freeShipping : undefined), slots: [] },
        { id: 11, name: 'Article', status: 'active', primarySponsor: block(onDefault ? undefined : freeShipping), slots: [] },
      ],
    }) as never

  async function openIn(campaignId?: number) {
    const el = await mount<HTMLElement & { open: boolean }>('vio-product-detail')
    document.dispatchEvent(
      new CustomEvent('vio:product-click', {
        detail: { productId: '9', sponsorId: String(SPONSOR), ...(campaignId !== undefined ? { campaignId } : {}) },
      }),
    )
    for (let i = 0; i < 5; i++) await settle(el)
    expect(el.open).toBe(true)
    return el
  }

  const g = globalThis as { __VIO_COUNTRY__?: string }

  beforeEach(() => {
    storage.clear()
    Vio.cart.clearAllCarts()
    resetFailedLogos()
    const proto = VioProductDetail.prototype as unknown as Record<string, unknown>
    for (const m of ['loadAvailablePaymentMethods', 'loadVippsButton']) {
      if (typeof proto[m] === 'function') vi.spyOn(proto as never, m as never).mockResolvedValue(undefined as never)
    }
    vi.spyOn(Vio.checkout, 'prepareApplePayFor').mockResolvedValue({ available: false, show: async () => {} } as never)
    vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true)
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({
      channel: {
        product: {
          getByIds: vi.fn().mockResolvedValue([product]),
          getSellerCompany: vi.fn().mockResolvedValue('Brand AS'),
        },
      },
    } as never)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(async () => {
    await Vio.cart.waitForCartMutations(SPONSOR)
    unmountAll()
    Vio.cart.clearAllCarts()
    facade().cachedBootstrap = null
    delete g.__VIO_COUNTRY__
    vi.restoreAllMocks()
  })

  it('in the cart: just «Gratis frakt», and «Frakt fra 39 Kr» says «Gratis frakt»', async () => {
    facade().cachedBootstrap = BOOT
    const el = await openDetail()
    ;(el as unknown as { shippingFrom: { price: number; currency: string } }).shippingFrom = { price: 39, currency: 'NOK' }
    seedCart([CAMPAIGN_FREE])
    await settle(el)
    expect(text(freeNote(el))).toBe('Gratis frakt')
    expect(freeNote(el)?.closest('.headline')).toBeTruthy()
    expect(text(el.shadowRoot!.querySelector('[part="delivery-shipping"]'))).toBe('Gratis frakt')
  })

  it('a code\'s free shipping beside it: the code\'s note, as before («FRIFRAKT · Gratis frakt»)', async () => {
    facade().cachedBootstrap = BOOT
    seedCart([CAMPAIGN_FREE, CODE_FREE])
    const el = await openDetail()
    expect(text(freeNote(el))).toBe('FRIFRAKT Gratis frakt')
  })

  it('before the cart has a line: from the bootstrap, for the sponsor in the page\'s campaign', async () => {
    facade().cachedBootstrap = bootWith(POSTEN)
    const el = await openDetail()
    expect(text(freeNote(el))).toBe('Gratis frakt')
    unmountAll()
    seedCart([], 0)
    const empty = await openDetail()
    expect(text(freeNote(empty))).toBe('Gratis frakt')
  })

  it('only the page\'s campaign counts: the brand\'s other campaign that gives it is not this page\'s', async () => {
    facade().cachedBootstrap = bootWith(POSTEN, false)
    const inDefault = await openIn(10)
    expect(freeNote(inDefault)).toBeNull()
    unmountAll()
    const inArticle = await openIn(11)
    expect(text(freeNote(inArticle))).toBe('Gratis frakt')
  })

  it('not for the page\'s country, malformed or absent: nothing', async () => {
    facade().cachedBootstrap = bootWith(POSTEN)
    g.__VIO_COUNTRY__ = 'SE'
    const abroad = await openDetail()
    expect(freeNote(abroad)).toBeNull()
    unmountAll()
    delete g.__VIO_COUNTRY__
    for (const broken of [{ shippingId: '', name: 'Posten', countries: ['NO'] }, { shippingId: 'x', countries: 'NO' }, null]) {
      facade().cachedBootstrap = bootWith(broken)
      const el = await openDetail()
      expect(freeNote(el)).toBeNull()
      unmountAll()
    }
    facade().cachedBootstrap = BOOT
    const none = await openDetail()
    expect(freeNote(none)).toBeNull()
  })

  it('once the cart has a line its answer counts: no free shipping in it, no note — whatever the bootstrap says', async () => {
    facade().cachedBootstrap = bootWith(POSTEN)
    seedCart()
    const el = await openDetail()
    expect(freeNote(el)).toBeNull()
    seedCart([CAMPAIGN_FREE])
    await settle(el)
    expect(text(freeNote(el))).toBe('Gratis frakt')
  })

  it('before a line, «Frakt fra 39 Kr» says «Gratis frakt» when the free method is among the product\'s rates; not otherwise', async () => {
    facade().cachedBootstrap = bootWith(POSTEN)
    const el = await openDetail()
    const set = (rates: Array<{ id: string; name: string; price: number }>) => {
      const host = el as unknown as { shippingFrom: unknown; shippingRates: unknown }
      host.shippingRates = rates.map((r) => ({ ...r, currency: 'NOK', description: '', logoUrl: '' }))
      host.shippingFrom = rates[0] ? { price: rates[0].price, currency: 'NOK' } : null
    }
    const shipping = () => text(el.shadowRoot!.querySelector('[part="delivery-shipping"]'))
    set([{ id: 'ship-pickup', name: 'Hent i butikk', price: 29 }, { id: 'ship-posten', name: 'Posten', price: 39 }, { id: 'ship-home', name: 'Hjem', price: 99 }])
    await settle(el)
    expect(shipping()).toBe('Gratis frakt')
    set([{ id: 'other-id', name: 'posten', price: 39 }])
    await settle(el)
    expect(shipping()).toBe('Gratis frakt')
    set([{ id: 'ship-home', name: 'Hjem', price: 99 }])
    await settle(el)
    expect(shipping()).toBe('Frakt fra 99 Kr')
  })
})

describe('vio-product-detail — «Frakt & retur» with the campaign\'s free shipping (ADR-0051)', () => {
  const POSTEN = { shippingId: 'ship-posten', name: 'Posten - Til postkasse', countries: ['NO'] }
  const block = (freeShipping?: unknown) => ({
    id: SPONSOR,
    name: 'Brand',
    logoUrl: null,
    avatarUrl: null,
    commerce: { apiKey: 'key-4', ...(freeShipping !== undefined ? { freeShipping } : {}) },
  })
  /** The default campaign 10 without it; campaign 11 of the same brand with it. */
  const BOOT_FREE_IN_11: BootstrapResponse = {
    campaign: { id: 10, name: 'Default' },
    primarySponsor: block(),
    campaigns: [
      { id: 10, name: 'Default', status: 'active', isDefault: true, primarySponsor: block(), slots: [] },
      { id: 11, name: 'Article', status: 'active', primarySponsor: block(POSTEN), slots: [] },
    ],
  } as never
  const RATES = [
    { id: 'ship-pickup', name: 'Hent i butikk', price: 19 },
    { id: 'ship-posten', name: 'Posten - Til postkasse', price: 29 },
    { id: 'ship-helthjem', name: 'Helthjem - Til dørmatte', price: 39 },
  ]

  async function openIn(campaignId: number) {
    const el = await mount<HTMLElement & { open: boolean }>('vio-product-detail')
    document.dispatchEvent(
      new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: String(SPONSOR), campaignId } }),
    )
    for (let i = 0; i < 5; i++) await settle(el)
    expect(el.open).toBe(true)
    const host = el as unknown as { shippingRates: unknown }
    host.shippingRates = RATES.map((r) => ({ ...r, currency: 'NOK', description: '', logoUrl: '' }))
    await settle(el)
    return el
  }

  /** Each row of the list: its carrier, what its price reads, whether it is free here and its pill. */
  const rows = (el: HTMLElement) =>
    [...el.shadowRoot!.querySelectorAll('.sr-rates li')].map((li) => ({
      carrier: text(li.querySelector('.sr-carrier')),
      price: text(li.querySelector('.sr-price')),
      free: li.classList.contains('sr-free'),
      tag: text(li.querySelector('.sr-free-tag')) ?? null,
    }))

  beforeEach(() => {
    storage.clear()
    Vio.cart.clearAllCarts()
    resetFailedLogos()
    const proto = VioProductDetail.prototype as unknown as Record<string, unknown>
    for (const m of ['loadAvailablePaymentMethods', 'loadVippsButton', 'loadShippingFrom']) {
      if (typeof proto[m] === 'function') vi.spyOn(proto as never, m as never).mockResolvedValue(undefined as never)
    }
    vi.spyOn(Vio.checkout, 'prepareApplePayFor').mockResolvedValue({ available: false, show: async () => {} } as never)
    vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true)
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({
      channel: {
        product: {
          getByIds: vi.fn().mockResolvedValue([product]),
          getSellerCompany: vi.fn().mockResolvedValue('Brand AS'),
        },
      },
    } as never)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    facade().cachedBootstrap = BOOT_FREE_IN_11
  })
  afterEach(async () => {
    await Vio.cart.waitForCartMutations(SPONSOR)
    unmountAll()
    Vio.cart.clearAllCarts()
    facade().cachedBootstrap = null
    vi.restoreAllMocks()
  })

  it('in the campaign that gives it: its delivery reads «29 Kr Gratis» with the pill, a cheaper one too, a dearer one its price', async () => {
    const el = await openIn(11)
    expect(rows(el)).toEqual([
      { carrier: 'Hent i butikk', price: 'Ordinær pris 19 Kr Gratis', free: true, tag: 'Bare i artikkelen' },
      { carrier: 'Posten', price: 'Ordinær pris 29 Kr Gratis', free: true, tag: 'Bare i artikkelen' },
      { carrier: 'Helthjem', price: '39 Kr', free: false, tag: null },
    ])
    expect(el.shadowRoot!.querySelector('.sr-free .sr-was')?.tagName).toBe('S')
  })

  it('with lines in the cart too, whatever delivery it has chosen (the product bought here comes from the campaign)', async () => {
    seedCart()
    const el = await openIn(11)
    expect(rows(el).map((r) => r.free)).toEqual([true, true, false])
  })

  it('in another campaign of the brand, without it: every delivery its price, no pill', async () => {
    const el = await openIn(10)
    expect(rows(el)).toEqual([
      { carrier: 'Hent i butikk', price: '19 Kr', free: false, tag: null },
      { carrier: 'Posten', price: '29 Kr', free: false, tag: null },
      { carrier: 'Helthjem', price: '39 Kr', free: false, tag: null },
    ])
  })

  it('a code\'s free shipping in the cart: «Gratis» up to what it takes off, without the campaign\'s pill', async () => {
    seedCart([{ source: 'CODE', code: 'FRIFRAKT', title: 'FRIFRAKT', amount: 29, currency: 'NOK' }])
    const el = await openIn(10)
    expect(rows(el)).toEqual([
      { carrier: 'Hent i butikk', price: 'Ordinær pris 19 Kr Gratis', free: true, tag: null },
      { carrier: 'Posten', price: 'Ordinær pris 29 Kr Gratis', free: true, tag: null },
      { carrier: 'Helthjem', price: '39 Kr', free: false, tag: null },
    ])
  })

  it('the campaign\'s free shipping in the cart counts too, even where the bootstrap does not say it', async () => {
    seedCart([{ source: 'CAMPAIGN', title: 'Gratis frakt', amount: 29, currency: 'NOK' }])
    const el = await openIn(10)
    expect(rows(el).map((r) => [r.free, r.tag])).toEqual([
      [true, 'Bare i artikkelen'],
      [true, 'Bare i artikkelen'],
      [false, null],
    ])
  })

  it('its method not among the product\'s rates: nothing marked', async () => {
    facade().cachedBootstrap = {
      ...BOOT_FREE_IN_11,
      campaigns: [
        BOOT_FREE_IN_11.campaigns![0],
        { ...BOOT_FREE_IN_11.campaigns![1], primarySponsor: block({ shippingId: 'gone', name: 'Bring', countries: ['NO'] }) },
      ],
    } as never
    const el = await openIn(11)
    expect(rows(el).map((r) => r.free)).toEqual([false, false, false])
  })
})
