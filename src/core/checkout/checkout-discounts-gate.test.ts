/**
 * GetCheckout asks for the promotions and the shipping discounts only when a
 * discount may be on the checkout (round-2 review): a brand without
 * promotions and without ways to pay that take discounts gets the checkout
 * as it always was — an old gateway is never sent a field it would refuse.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Vio } from '../client.js'
import { GET_CHECKOUT_QUERY, GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY } from '../api/cart-queries.js'
import { resetGatewayFeatures } from '../api/gateway-features.js'

const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const manager = Vio.checkout as any

afterEach(() => {
  vi.restoreAllMocks()
  resetGatewayFeatures()
})

async function queryFor(commerce: Record<string, unknown> | null): Promise<string> {
  vi.spyOn(manager, 'gqlOptions').mockResolvedValue({ apiKey: 'k', commerceKey: 'ck', endpoint: 'http://g.test' })
  vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue(commerce ? ({ id: 77, name: 'B', commerce: { apiKey: 'ck', ...commerce } } as any) : null)
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => response({ data: { Checkout: { GetCheckout: { id: 'CHK' } } } }))
  await Vio.checkout.getCheckout('CHK', 77)
  return JSON.parse(String((fetchMock.mock.calls[0]![1] as { body: string }).body)).query
}

describe('CheckoutManager.getCheckout', () => {
  it('a brand no discount can be on (no promotions, no way to pay that takes discounts): the checkout as always', async () => {
    expect(await queryFor({ discountMethods: [], promotions: [] })).toBe(GET_CHECKOUT_QUERY)
  })

  it('a brand paid with Vipps (takes discounts), or with promotions: the discounts are asked', async () => {
    expect(await queryFor({ discountMethods: ['vipps'] })).toBe(GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY)
    vi.restoreAllMocks()
    expect(await queryFor({ discountMethods: [], promotions: [{ id: 'p' }] })).toBe(GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY)
  })

  it('a brand the page does not know (another tab, before the bootstrap): asked, as before', async () => {
    expect(await queryFor(null)).toBe(GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY)
  })
})
