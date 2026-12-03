/**
 * The price before and after (ADR-0046): off unless the brand switches it on;
 * the main price is the promotion's or the sale price; «Opprinnelig» against
 * the compare-at price, «Siste laveste pris» against the lowest of 30 days.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { displayAmount, priceDisplayOf, priceDisplayView } from './price-display.js'
import { createCommerceClient, GET_PRODUCTS_BY_IDS, GET_PRODUCTS_BY_IDS_WITH_LOWEST_PRICE } from './api/commerce.js'
import { resetGatewayFeatures } from './api/gateway-features.js'

const ON = { enabled: true, originalLabel: 'Opprinnelig', showLowest: true, lowestLabel: 'Siste laveste pris', saveType: 'percent', infoNote: true }

describe('priceDisplayOf — off unless the brand switched it on', () => {
  it('null, absent or enabled false: off (prices as always)', () => {
    expect(priceDisplayOf(null)).toBeNull()
    expect(priceDisplayOf(undefined)).toBeNull()
    expect(priceDisplayOf({ ...ON, enabled: false })).toBeNull()
    expect(priceDisplayOf({ ...ON, enabled: 'true' })).toBeNull()
  })

  it('on: its labels, the kind of saving, the lowest and the note', () => {
    expect(priceDisplayOf(ON)).toEqual({ originalLabel: 'Opprinnelig', showLowest: true, lowestLabel: 'Siste laveste pris', saveType: 'percent', infoNote: true })
    expect(priceDisplayOf({ enabled: true, saveType: 'amount' })).toEqual({ showLowest: false, saveType: 'amount', infoNote: false })
  })
})

describe('priceDisplayView — the Hedvig Mini Dress as villoid.no shows it', () => {
  const config = priceDisplayOf(ON)!

  it('with PARTY25 live: the promotion\'s price, «Opprinnelig» −25 % struck; the lowest equal to it (0 %) is not shown — as the brand\'s theme', () => {
    const view = priceDisplayView(config, { unitPrice: 1199, promotionPrice: 899.25, compareAt: 1199, lowest: 899.25 })!
    expect(view.main).toBe(899.25)
    expect(view.reduced).toBe(true)
    expect(view.original).toEqual({ price: 1199, off: -25, saveType: 'percent', struck: true })
    expect(view.lowest).toBeUndefined()
    expect(view.note).toBe('original')
  })

  it('a lowest price under the main price: shown as it is (not struck), with the signed difference', () => {
    const view = priceDisplayView(config, { unitPrice: 999, compareAt: 1299, lowest: 899 })!
    expect(view.lowest).toEqual({ price: 899, off: 11, saveType: 'percent', struck: false })
    // A difference that rounds to nothing: no line.
    expect(priceDisplayView(config, { unitPrice: 999, compareAt: 1299, lowest: 1001 })!.lowest).toBeUndefined()
  })

  it('no promotion, compare-at equal to the price (as the brand keeps it on every product): no «Opprinnelig» line, not red', () => {
    const view = priceDisplayView(config, { unitPrice: 1199, compareAt: 1199 })!
    expect(view).toEqual({ main: 1199, reduced: false, whole: true })
  })

  it('a product not reduced shows no «Siste laveste pris», even with one (villoid.no: W Disquette, 1 599 Kr, lowest 1 199)', () => {
    const view = priceDisplayView(config, { unitPrice: 1599, compareAt: 1599, lowest: 1199 })!
    expect(view.reduced).toBe(false)
    expect(view.lowest).toBeUndefined()
    expect(view.note).toBeUndefined()
    // Reduced by its sale price, the line is back, even above the main price (Astrid: «+11 %»).
    expect(priceDisplayView(config, { unitPrice: 1499, compareAt: 2999, lowest: 1349 })!.lowest).toEqual({ price: 1349, off: 11, saveType: 'percent', struck: false })
  })

  it('a shop priced in whole kroner shows every amount rounded to the krone, half up; the percentages from the exact amounts (villoid.no)', () => {
    // Isabella Wool Maxi Coat: 3 149 Kr, EKSTRA25 → 2 361,75; compare-at 4 499, lowest 3 374,25.
    const view = priceDisplayView(config, { unitPrice: 3149, promotionPrice: 2361.75, compareAt: 4499, lowest: 3374.25 })!
    expect(view.whole).toBe(true)
    expect(displayAmount(view, view.main)).toBe(2362)
    expect(displayAmount(view, view.lowest!.price)).toBe(3374)
    // −47,505 % → −48 (from 2 362 it would be −47,5 → −47).
    expect(view.original!.off).toBe(-48)
    expect(view.lowest!.off).toBe(-30)
    expect(displayAmount(view, 854.25)).toBe(854)
    // A shop with øre keeps them.
    const ore = priceDisplayView(config, { unitPrice: 37.9, promotionPrice: 28.43, compareAt: 45 })!
    expect(ore.whole).toBeUndefined()
    expect(displayAmount(ore, ore.main)).toBe(28.43)
  })

  it('a sale price under the compare-at price: «Opprinnelig» −X %, rounded', () => {
    expect(priceDisplayView(config, { unitPrice: 699, compareAt: 999 })!.original?.off).toBe(-30)
  })

  it('in kroner with saveType amount', () => {
    const view = priceDisplayView(priceDisplayOf({ ...ON, saveType: 'amount' }), { unitPrice: 699, compareAt: 999 })!
    expect(view.original).toEqual({ price: 999, off: -300, saveType: 'amount', struck: true })
  })

  it('the lowest of 30 days: shown when it differs from the compare-at price; with the note «both» when they are the same', () => {
    expect(priceDisplayView(config, { unitPrice: 699, compareAt: 999, lowest: 799 })!.lowest).toEqual({ price: 799, off: -13, saveType: 'percent', struck: true })
    const same = priceDisplayView(config, { unitPrice: 699, compareAt: 999, lowest: 999 })!
    expect(same.lowest).toBeUndefined()
    expect(same.note).toBe('both')
    expect(priceDisplayView(priceDisplayOf({ ...ON, showLowest: false }), { unitPrice: 699, compareAt: 999, lowest: 799 })!.lowest).toBeUndefined()
    expect(priceDisplayView(priceDisplayOf({ ...ON, infoNote: false }), { unitPrice: 699, compareAt: 999 })!.note).toBeUndefined()
  })

  it('off, or no price: nothing', () => {
    expect(priceDisplayView(null, { unitPrice: 699, compareAt: 999 })).toBeNull()
    expect(priceDisplayView(config, { unitPrice: 0 })).toBeNull()
  })
})

describe('lowest_price on the wire: only for a brand that shows it, and once more without it for a gateway that does not know it', () => {
  const response = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  const queryOf = (fetchMock: { mock: { calls: unknown[][] } }, i: number) =>
    JSON.parse(String((fetchMock.mock.calls[i]![1] as { body: string }).body)).query as string

  afterEach(() => {
    vi.restoreAllMocks()
    resetGatewayFeatures()
  })

  it('a brand without it: the products query as always', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Channel: { GetProductsByIds: [] } } }))
    await createCommerceClient({ endpoint: 'http://g.test', apiKey: 'k', wantLowestPrice: () => false }).channel.product.getByIds({ product_ids: [1] })
    expect(queryOf(fetchMock, 0)).toBe(GET_PRODUCTS_BY_IDS)
  })

  it('a brand that shows it: asked; refused by the gateway, asked again without it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(response({ errors: [{ message: 'Cannot query field "lowest_price" on type "Product".' }] }, 400))
      .mockImplementation(async () => response({ data: { Channel: { GetProductsByIds: [{ id: 1, lowest_price: null }] } } }))
    const client = createCommerceClient({ endpoint: 'http://g.test', apiKey: 'k', wantLowestPrice: () => true })
    await client.channel.product.getByIds({ product_ids: [1] })
    expect(queryOf(fetchMock, 0)).toBe(GET_PRODUCTS_BY_IDS_WITH_LOWEST_PRICE)
    expect(queryOf(fetchMock, 1)).toBe(GET_PRODUCTS_BY_IDS)
  })
})
