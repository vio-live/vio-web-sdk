/**
 * ADR-0045 in the core: free shipping (bootstrap `kind`, the cart's
 * `shipping_discounts`, hints of `kind: "free_shipping"`), badge colours, the
 * banner's promotions and last day, and the unlock suggestions.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Vio } from './client.js'
import {
  badgeColorOf,
  livePromotionFor,
  livePromotionsOf,
  pickUnlockSuggestions,
  promotionHintsOf,
  promotionHintsToShow,
  promotionLastDay,
  shippingDiscountLabel,
  shippingDiscountsOf,
  sponsorPromotionsOf,
} from './promotions.js'
import { rememberChannelProducts, rememberedChannelProducts, resetChannelProducts } from './channel-products.js'
import type { Product } from './types.js'

const NOW = Date.parse('2026-12-03T12:00:00Z')
const PARTY25 = {
  id: 'p25',
  title: 'PARTY25',
  percentage: 25,
  startsAt: '2026-12-01T23:00:00Z',
  endsAt: '2026-12-07T01:00:00Z',
  minQuantity: 2,
  minSubtotal: { amount: 699, currency: 'NOK' },
  markets: ['NO'],
  productIds: [1, 2, 3, 4, 5],
}
const FRIFRAKT = {
  id: 'ff',
  title: 'FRIFRAKT',
  kind: 'free_shipping',
  percentage: null,
  startsAt: '2026-12-01T23:00:00Z',
  endsAt: null,
  minQuantity: null,
  minSubtotal: { amount: 500, currency: 'NOK' },
  markets: ['NO'],
  productIds: [],
  maxShippingPrice: { amount: 99, currency: 'nok' },
}

describe('the bootstrap\'s promotions, ADR-0045', () => {
  it('free shipping: kept without a percentage or products, with its maximum shipping price', () => {
    const [p] = sponsorPromotionsOf([FRIFRAKT])
    expect(p).toMatchObject({ id: 'ff', kind: 'free_shipping', percentage: 0, productIds: [], maxShippingPrice: { amount: 99, currency: 'NOK' } })
  })

  it('…never a badge or a price on a product', () => {
    const list = sponsorPromotionsOf([{ ...FRIFRAKT, productIds: [1] }])
    expect(livePromotionFor(list, 1, { now: NOW })).toBeNull()
  })

  it('badge colours: checked, never anything else into a style', () => {
    const [p] = sponsorPromotionsOf([{ ...PARTY25, badge: { background: 'ff3366', text: '#FFF' } }])
    expect(p!.badge).toEqual({ background: '#ff3366', text: '#FFF' })
    expect(badgeColorOf('black')).toBe('black')
    for (const bad of ['red;background:url(x)', 'rgb(0,0,0)', '#12345', 'expression(alert(1))', '', null]) expect(badgeColorOf(bad)).toBeUndefined()
    expect(sponsorPromotionsOf([{ ...PARTY25, badge: { background: 'x;y', text: '#fff' } }])[0]).not.toHaveProperty('badge')
    expect(sponsorPromotionsOf([{ ...PARTY25, badge: null }])[0]).not.toHaveProperty('badge')
  })

  it('the banner\'s promotions: live, for the market, the percentages first (largest first), then free shipping', () => {
    const list = sponsorPromotionsOf([FRIFRAKT, PARTY25, { ...PARTY25, id: 'e30', title: 'EKSTRA30', percentage: 30 }, { ...PARTY25, id: 'old', endsAt: '2026-12-02T00:00:00Z' }])
    expect(livePromotionsOf(list, { now: NOW, country: 'NO' }).map((p) => p.title)).toEqual(['EKSTRA30', 'PARTY25', 'FRIFRAKT'])
    expect(livePromotionsOf(list, { now: NOW, country: 'SE' })).toEqual([])
  })

  it('the last day, as the brand says it: the Oslo date six hours before the end', () => {
    // PARTY25 as Villoid has it in Shopify: 02:00 Oslo on the 7th — «t.o.m. 06.12», like villoid.no.
    expect(promotionLastDay('2026-12-07T01:00:00Z')).toBe('06.12')
    // Midnight in Oslo: the day before.
    expect(promotionLastDay('2026-12-06T23:00:00Z')).toBe('06.12')
    // 05:59 Oslo still the day before; 06:00 Oslo is its own day.
    expect(promotionLastDay('2026-12-07T04:59:00Z')).toBe('06.12')
    expect(promotionLastDay('2026-12-07T05:00:00Z')).toBe('07.12')
    // 23:59 and midday keep their own day (summer time too).
    expect(promotionLastDay('2026-12-06T22:59:00Z')).toBe('06.12')
    expect(promotionLastDay('2026-12-06T11:00:00Z')).toBe('06.12')
    expect(promotionLastDay('2026-07-01T21:59:00Z')).toBe('01.07')
    expect(promotionLastDay(null)).toBeNull()
  })
})

describe('the cart\'s shipping discounts and hints, ADR-0045', () => {
  it('shipping_discounts → what takes the shipping off', () => {
    expect(
      shippingDiscountsOf([
        { source: 'CODE', code: 'FRIFRAKT', promotion_id: null, title: null, amount: 49, currency_code: 'nok' },
        { source: 'PROMOTION', code: null, promotion_id: 99, title: 'SNAGES', amount: '29.5', currency_code: 'NOK' },
        { source: 'CODE', code: 'X', amount: 0 },
      ]),
    ).toEqual([
      { source: 'CODE', code: 'FRIFRAKT', amount: 49, currency: 'NOK' },
      { source: 'PROMOTION', promotionId: '99', title: 'SNAGES', amount: 29.5, currency: 'NOK' },
    ])
    expect(shippingDiscountsOf(null)).toEqual([])
  })

  it('its name on the row: the code, or the promotion\'s title; none for a campaign\'s code', () => {
    expect(shippingDiscountLabel({ source: 'CODE', code: 'FRIFRAKT' })).toBe('FRIFRAKT')
    expect(shippingDiscountLabel({ source: 'PROMOTION', title: 'SNAGES' })).toBe('SNAGES')
    expect(shippingDiscountLabel({ source: 'CODE' })).toBe('')
  })

  it('a percentage hint without a percentage is dropped; a free-shipping one never needs one', () => {
    expect(
      promotionHintsOf([
        { id: 'a', title: 'A', percentage: 0, items_missing: 1, amount_missing: 0, potential_saving: 1 },
        { id: 'b', title: 'B', percentage: null, items_missing: 1, amount_missing: 0, potential_saving: 1 },
        { id: 'c', title: 'C', kind: 'free_shipping', percentage: null, items_missing: 0, amount_missing: 50, potential_saving: 49 },
      ]).map((h) => h.id),
    ).toEqual(['c'])
  })

  it('hints keep their kind (percentage by default); one of each is shown', () => {
    const hints = promotionHintsOf([
      { id: 'a', title: 'PARTY25', percentage: 25, items_missing: 1, amount_missing: 0, potential_saving: 300 },
      { id: 'b', title: 'FRIFRAKT', kind: 'free_shipping', percentage: 0, items_missing: 0, amount_missing: 120, potential_saving: 49 },
      { id: 'c', title: 'EKSTRA10', kind: 'percentage', percentage: 10, items_missing: 1, amount_missing: 0, potential_saving: 100 },
    ])
    expect(hints.map((h) => h.kind)).toEqual(['percentage', 'free_shipping', 'percentage'])
    expect(promotionHintsToShow(hints, NOW).map((h) => h.id)).toEqual(['a', 'b'])
  })
})

describe('pickUnlockSuggestions — like the brand\'s own cart block', () => {
  const product = (id: number, price: number, extra: Partial<Product> = {}) =>
    ({ id, title: `P${id}`, quantity: 5, price: { amount: price, amount_incl_taxes: price, currency_code: 'NOK' }, images: [], variants: [], options: [], ...extra }) as unknown as Product
  const shelf = [product(1, 1199), product(2, 599), product(3, 249), product(4, 899), product(5, 149), product(6, 99)]

  it('the cheapest that reach the amount missing first, then the closest to it; at most three', () => {
    const picked = pickUnlockSuggestions(shelf, { productIds: [1, 2, 3, 4, 5], inCart: [1], amountMissing: 500 })
    expect(picked.map((p) => p.id)).toEqual([2, 4, 3])
  })

  it('only units missing: the cheapest of the promotion\'s products', () => {
    expect(pickUnlockSuggestions(shelf, { productIds: [1, 2, 3, 4, 5], inCart: [], amountMissing: 0 }).map((p) => p.id)).toEqual([5, 3, 2])
  })

  it('never one in the cart, out of stock, without a price, in another currency or not of the promotion', () => {
    const odd = [
      product(2, 599, { quantity: 0, variants: [{ id: 21, quantity: 0, price: { amount: 599, currency_code: 'NOK' }, images: [] }] }),
      product(3, 0),
      product(4, 899, { price: { amount: 899, currency_code: 'SEK' } }),
      product(6, 999),
      product(5, 149, { quantity: 0, variants: [{ id: 51, quantity: 2, price: { amount: 149, currency_code: 'NOK' }, images: [] }] }),
    ]
    expect(pickUnlockSuggestions(odd, { productIds: [2, 3, 4, 5], inCart: [], amountMissing: 0, currency: 'NOK' }).map((p) => p.id)).toEqual([5])
  })

  it('free shipping without products: any product of the channel', () => {
    expect(pickUnlockSuggestions(shelf, { productIds: [], inCart: [], amountMissing: 100 }).map((p) => p.id)).toEqual([5, 3, 2])
  })
})

describe('the channel\'s products the page already has', () => {
  afterEach(() => resetChannelProducts())
  it('what a channel\'s client loaded is kept by its key, the latest copy of each', () => {
    rememberChannelProducts('key-a', [{ id: 1, price: { amount: 1 } }, { id: 2, price: { amount: 2 } }, { id: 'x' }, null])
    rememberChannelProducts('key-a', [{ id: 1, price: { amount: 10 } }])
    expect(rememberedChannelProducts('key-a').map((p) => [p.id, p.price.amount])).toEqual([[2, 2], [1, 10]])
    expect(rememberedChannelProducts('key-b')).toEqual([])
  })
})

describe('Vio.channelProducts — what the suggestions are chosen from', () => {
  afterEach(() => {
    resetChannelProducts()
    vi.restoreAllMocks()
  })

  it('the products the channel\'s key loaded on this page; none for a sponsor without a block; never a request', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    vi.spyOn(Vio, 'sponsorCommerce').mockImplementation(((id: number) =>
      id === 1323 ? { id: 1323, name: 'Villoid', commerce: { apiKey: 'key-villoid' } } : null) as any)
    rememberChannelProducts('key-villoid', [{ id: 7, title: 'Top', price: { amount: 599, currency_code: 'NOK' } }])
    rememberChannelProducts('key-other', [{ id: 8, title: 'Other', price: { amount: 1, currency_code: 'NOK' } }])
    expect(Vio.channelProducts(1323).map((p) => p.id)).toEqual([7])
    expect(Vio.channelProducts(99)).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

