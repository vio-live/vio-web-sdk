/**
 * The brand's promotions on the wire (ADR-0044): GetCart asks them only for a
 * cart whose brand has some; GetCheckout asks them for the receipt; a gateway
 * that predates the fields refuses the whole query at validation, so it is
 * sent once more without them and, for the rest of the page load, straight
 * without them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GET_CART_QUERY,
  GET_CART_WITH_DISCOUNT_SOURCE_QUERY,
  GET_CART_WITH_PROMOTIONS_QUERY,
  GET_CHECKOUT_QUERY,
  GET_CHECKOUT_WITH_PROMOTIONS_QUERY,
  GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY,
  cartQueryWith,
  getCart,
  getCheckout,
} from './cart-queries.js'
import { gatewayHas, resetGatewayFeatures } from './gateway-features.js'

const OPTS = { apiKey: 'k', commerceKey: 'ck', endpoint: 'http://commerce.test' }

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const sent = (fetchMock: { mock: { calls: unknown[][] } }, i = 0) =>
  JSON.parse((fetchMock.mock.calls[i]![1] as { body: string }).body) as { query: string; variables: Record<string, unknown> }

const CART = {
  cart_id: 'cart-1',
  line_items: [],
  promotions: [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 599.5, currency_code: 'NOK', ends_at: null }],
  promotion_hints: [],
}

const refusal = (field: string, type: string) =>
  response({ errors: [{ message: `Cannot query field "${field}" on type "${type}".`, locations: [{ line: 1, column: 1 }] }] }, 400)

beforeEach(() => {
  resetGatewayFeatures()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  resetGatewayFeatures()
})

describe('GetCart and the brand\'s promotions', () => {
  it('a cart without promotions in play sends exactly the query it always did', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Cart: { GetCart: { cart_id: 'c' } } } }))
    await getCart('cart-1', OPTS)
    expect(sent(fetchMock).query).toBe(GET_CART_QUERY)
    expect(GET_CART_QUERY).not.toMatch(/promotion/)
  })

  it('with promotions in play: the applied ones, the close ones and each line\'s promotion — and the answer as it is', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Cart: { GetCart: CART } } }))
    await expect(getCart('cart-1', OPTS, { promotions: true })).resolves.toEqual(CART)
    expect(sent(fetchMock).query).toBe(GET_CART_WITH_PROMOTIONS_QUERY)
    for (const field of ['promotions {', 'promotion_hints {', 'promotion_id', 'items_missing', 'amount_missing', 'potential_saving']) {
      expect(sent(fetchMock).query).toContain(field)
    }
  })

  it('with a code in play too: one query with both', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Cart: { GetCart: CART } } }))
    await getCart('cart-1', OPTS, { discountCode: true, promotions: true })
    expect(sent(fetchMock).query).toBe(cartQueryWith({ discountCode: true, discountSource: true, promotions: true }))
    expect(sent(fetchMock).query).toContain('discount_source')
    expect(sent(fetchMock).query).toContain('promotion_hints')
  })

  it('a gateway that predates them refuses the query (nothing ran): sent once more without them, and from then on straight without', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(refusal('promotions', 'GetCartDTO'))
      .mockImplementation(async () => response({ data: { Cart: { GetCart: { cart_id: 'cart-1', line_items: [] } } } }))
    await expect(getCart('cart-1', OPTS, { promotions: true })).resolves.toEqual({ cart_id: 'cart-1', line_items: [] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sent(fetchMock, 1).query).toBe(GET_CART_QUERY)
    expect(gatewayHas('cart_promotions')).toBe(false)
    await getCart('cart-1', OPTS, { promotions: true })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(sent(fetchMock, 2).query).toBe(GET_CART_QUERY)
  })

  it('a refusal of the line field or of the types counts too', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(refusal('promotion_id', 'PriceDataDTO'))
      .mockImplementation(async () => response({ data: { Cart: { GetCart: { cart_id: 'cart-1' } } } }))
    await getCart('cart-1', OPTS, { promotions: true })
    expect(sent(fetchMock, 1).query).toBe(GET_CART_QUERY)
  })

  it('refused for its promotions but not its code: the code\'s fields stay', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(refusal('promotion_hints', 'GetCartDTO'))
      .mockImplementation(async () => response({ data: { Cart: { GetCart: { cart_id: 'cart-1' } } } }))
    await getCart('cart-1', OPTS, { discountCode: true, promotions: true })
    expect(sent(fetchMock, 1).query).toBe(GET_CART_WITH_DISCOUNT_SOURCE_QUERY)
    expect(gatewayHas('cart_discount_source')).toBe(true)
  })

  it('an error of something that ran is never sent again', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(response({ data: null, errors: [{ message: 'promotions exploded', path: ['Cart', 'GetCart'] }] }))
    await expect(getCart('cart-1', OPTS, { promotions: true })).rejects.toThrow('promotions exploded')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(gatewayHas('cart_promotions')).toBe(true)
  })
})

describe('GetCheckout and the brand\'s promotions (the receipt)', () => {
  it('asks the promotions it was paid with, and what they and its shipping discount took off', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Checkout: { GetCheckout: { id: 'CHK' } } } }))
    await expect(getCheckout('CHK', OPTS)).resolves.toEqual({ id: 'CHK' })
    expect(sent(fetchMock).query).toBe(GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY)
    for (const field of ['shipping_discounts {', 'shipping_discount\n']) expect(sent(fetchMock).query).toContain(field)
    for (const field of ['promotions {', 'promotion_discounts', 'promotion_id']) expect(sent(fetchMock).query).toContain(field)
  })

  it('a gateway that predates them: the checkout as before, once more and from then on', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(refusal('promotion_discounts', 'TotalsDTO'))
      .mockImplementation(async () => response({ data: { Checkout: { GetCheckout: { id: 'CHK' } } } }))
    await expect(getCheckout('CHK', OPTS)).resolves.toEqual({ id: 'CHK' })
    expect(sent(fetchMock, 1).query).toBe(GET_CHECKOUT_QUERY)
    await getCheckout('CHK', OPTS)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(sent(fetchMock, 2).query).toBe(GET_CHECKOUT_QUERY)
    // The cart's own feature is not the checkout's: GetCart still asks them.
    expect(gatewayHas('cart_promotions')).toBe(true)
  })
})

describe('GetCart and what takes the shipping off (ADR-0045)', () => {
  it('asked with a code or a promotion in play: shipping_discounts, and each hint\'s kind', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Cart: { GetCart: CART } } }))
    await getCart('cart-1', OPTS, { promotions: true, shippingDiscounts: true })
    expect(sent(fetchMock).query).toBe(cartQueryWith({ promotions: true, shippingDiscounts: true }))
    expect(sent(fetchMock).query).toContain('shipping_discounts {')
    expect(sent(fetchMock).query).toMatch(/promotion_hints \{[^}]*\n\s+kind\n/)
  })

  it('a gateway with the promotions but not free shipping refuses `kind` on PromotionHintDTO: only free shipping goes, the promotions stay', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(refusal('kind', 'PromotionHintDTO'))
      .mockImplementation(async () => response({ data: { Cart: { GetCart: CART } } }))
    await getCart('cart-1', OPTS, { promotions: true, shippingDiscounts: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(sent(fetchMock, 1).query).toBe(GET_CART_WITH_PROMOTIONS_QUERY)
    expect(gatewayHas('cart_shipping_discounts')).toBe(false)
    expect(gatewayHas('cart_promotions')).toBe(true)
  })

  it('GetCheckout: refused for shipping_discount, the promotions stay', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(refusal('shipping_discount', 'TotalsDTO'))
      .mockImplementation(async () => response({ data: { Checkout: { GetCheckout: { id: 'CHK' } } } }))
    await getCheckout('CHK', OPTS)
    expect(sent(fetchMock, 1).query).toBe(GET_CHECKOUT_WITH_PROMOTIONS_QUERY)
    expect(gatewayHas('checkout_promotions')).toBe(true)
  })
})

describe('GetCheckout for a brand no discount can be on', () => {
  it('extra.discounts false: the checkout as always — an old gateway is never sent a field it refuses', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Checkout: { GetCheckout: { id: 'CHK' } } } }))
    await getCheckout('CHK', OPTS, { discounts: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(sent(fetchMock).query).toBe(GET_CHECKOUT_QUERY)
  })
})

