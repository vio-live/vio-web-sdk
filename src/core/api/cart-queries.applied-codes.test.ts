/**
 * The codes on a cart one by one on the wire: GetCart asks `applied_codes`
 * together with what takes the shipping off; a gateway that predates the
 * field refuses the query at validation, so it is sent once more without it
 * (the code's own fields and the shipping discounts stay) and, for the rest
 * of the page load, straight without it. One code comes off by its `ref`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DELETE_APPLIED_CODE_MUTATION, cartQueryWith, deleteAppliedCode, getCart } from './cart-queries.js'
import { gatewayHas, resetGatewayFeatures } from './gateway-features.js'

const OPTS = { apiKey: 'k', commerceKey: 'ck', endpoint: 'http://commerce.test' }

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const sent = (fetchMock: { mock: { calls: unknown[][] } }, i = 0) =>
  JSON.parse((fetchMock.mock.calls[i]![1] as { body: string }).body) as { query: string; variables: Record<string, unknown> }

const refusal = (field: string, type: string) =>
  response({ errors: [{ message: `Cannot query field "${field}" on type "${type}".`, locations: [{ line: 1, column: 1 }] }] }, 400)

const CART = {
  cart_id: 'cart-1',
  line_items: [],
  discount_code: null,
  discount_source: 'CAMPAIGN',
  shipping_discounts: [],
  applied_codes: [
    { ref: '11', source: 'CAMPAIGN', code: null, campaign_id: 5, amount: 179, gift_product_ids: [42], free_shipping: false },
    { ref: '12', source: 'CAMPAIGN', code: null, campaign_id: 5, amount: 0, gift_product_ids: [], free_shipping: true },
  ],
}

beforeEach(() => {
  resetGatewayFeatures()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  resetGatewayFeatures()
})

describe('GetCart and the codes one by one', () => {
  it('asked with what takes the shipping off: each code with its ref, its gifts and whether the free shipping is its own', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Cart: { GetCart: CART } } }))
    await expect(getCart('cart-1', OPTS, { discountCode: true, shippingDiscounts: true })).resolves.toEqual(CART)
    const query = sent(fetchMock).query
    expect(query).toBe(cartQueryWith({ discountCode: true, discountSource: true, shippingDiscounts: true, appliedCodes: true }))
    expect(query).toMatch(/applied_codes \{\n\s+ref\n\s+source\n\s+code\n\s+campaign_id\n\s+amount\n\s+gift_product_ids\n\s+free_shipping\n\s+\}/)
    expect(query).toContain('shipping_discounts {')
    expect(query).toContain('discount_source')
  })

  it('never without what takes the shipping off: a read that does not ask that does not ask these', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Cart: { GetCart: CART } } }))
    await getCart('cart-1', OPTS, { discountCode: true })
    await getCart('cart-1', OPTS)
    expect(sent(fetchMock, 0).query).not.toMatch(/applied_codes/)
    expect(sent(fetchMock, 1).query).not.toMatch(/applied_codes/)
  })

  it('a gateway that predates them refuses the query (nothing ran): sent once more without them — the code and the shipping stay — and from then on straight without', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(refusal('applied_codes', 'GetCartDTO'))
      .mockImplementation(async () => response({ data: { Cart: { GetCart: { cart_id: 'cart-1', line_items: [] } } } }))
    await getCart('cart-1', OPTS, { discountCode: true, promotions: true, shippingDiscounts: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const without = cartQueryWith({ discountCode: true, discountSource: true, promotions: true, shippingDiscounts: true, appliedCodes: false })
    expect(sent(fetchMock, 1).query).toBe(without)
    expect(without).not.toMatch(/applied_codes/)
    expect(without).toContain('shipping_discounts {')
    expect(gatewayHas('cart_applied_codes')).toBe(false)
    expect(gatewayHas('cart_shipping_discounts')).toBe(true)
    expect(gatewayHas('cart_promotions')).toBe(true)
    expect(gatewayHas('cart_discount_source')).toBe(true)

    await getCart('cart-1', OPTS, { discountCode: true, promotions: true, shippingDiscounts: true })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(sent(fetchMock, 2).query).toBe(without)
  })

  it('a refusal of the shipping discounts takes these with them (they are asked together)', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(refusal('shipping_discounts', 'GetCartDTO'))
      .mockImplementation(async () => response({ data: { Cart: { GetCart: { cart_id: 'cart-1', line_items: [] } } } }))
    await getCart('cart-1', OPTS, { discountCode: true, shippingDiscounts: true })
    expect(sent(fetchMock, 1).query).not.toMatch(/applied_codes|shipping_discounts/)
    expect(gatewayHas('cart_shipping_discounts')).toBe(false)
  })
})

describe('DeleteAppliedDiscount by ref', () => {
  it('one code off by its ref — never the code nor the whole cart\'s', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => response({ data: { Discounts: { DeleteAppliedDiscount: { executed: true, message: 'ok' } } } }))
    await expect(deleteAppliedCode('cart-1', '11', OPTS)).resolves.toMatchObject({ executed: true })
    expect(sent(fetchMock).query).toBe(DELETE_APPLIED_CODE_MUTATION)
    expect(sent(fetchMock).query).toMatch(/DeleteAppliedDiscount\(cart_id: \$cartId, ref: \$ref\)/)
    expect(sent(fetchMock).variables).toEqual({ cartId: 'cart-1', ref: '11' })
  })

  it('a ref the cart does not carry: executed false, as Commerce says it', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      response({ data: { Discounts: { DeleteAppliedDiscount: { executed: false, message: 'not on the cart' } } } }),
    )
    await expect(deleteAppliedCode('cart-1', '99', OPTS)).resolves.toMatchObject({ executed: false, message: 'not on the cart' })
  })
})
