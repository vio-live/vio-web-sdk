// @vitest-environment jsdom
/**
 * The brand's promotions in the cart state (ADR-0044): what GetCart says of
 * them — applied (`promotions`), close (`promotion_hints`), per line
 * (`price.promotion_id`) — becomes the sponsor's cart; an answer that does not
 * name them (a mutation's, or an older Commerce: null) says nothing about
 * them. A cart whose brand has live promotions asks for them, also after
 * every change of its lines.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gql = vi.hoisted(() => ({
  getCartGraphQLOptions: vi.fn(async () => ({ sponsorResolved: true })),
  createCart: vi.fn(async () => ({ cart_id: 'cart-1', line_items: [] })),
  addItem: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
  getCart: vi.fn(),
  updateShippingsBySupplier: vi.fn(),
}))

vi.mock('../api/cart-queries.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...gql,
}))

import { CartManager } from './cart-manager.js'
import { ensureLocalStorage } from './storage.testutil.js'
import type { Product, SponsorPromotion } from '../types.js'

const SPONSOR = 1323

const PARTY25: SponsorPromotion = {
  id: '1641234567890',
  title: 'PARTY25',
  percentage: 25,
  startsAt: '2026-12-01T23:00:00Z',
  endsAt: '2099-12-07T01:00:00Z',
  minQuantity: 2,
  minSubtotal: { amount: 699, currency: 'NOK' },
  markets: ['NO'],
  productIds: [422163, 422164],
}

const line = (id: string, productId: number, price: Record<string, unknown>, quantity = 1) => ({
  id,
  product_id: productId,
  title: `Dress ${productId}`,
  quantity,
  price: { amount: 959.2, amount_incl_taxes: 1199, currency_code: 'NOK', ...price },
})

const PRODUCT = (id: number) =>
  ({ id, title: `Dress ${id}`, brand: 'Villoid', price: { amount: 959.2, amount_incl_taxes: 1199, currency_code: 'NOK' }, images: [], variants: [], options: [] }) as unknown as Product

const APPLIED = [{ id: '1641234567890', title: 'PARTY25', percentage: 25, saving: 599.5, currency_code: 'NOK', ends_at: '2099-12-07T01:00:00Z' }]
const HINT = [{ id: '1641234567890', title: 'PARTY25', percentage: 25, items_missing: 1, amount_missing: 0, potential_saving: 599.5, currency_code: 'NOK', ends_at: null }]

/** A cart manager whose sponsor already has a backend cart with one line. */
function managerWithCart(hooks: ConstructorParameters<typeof CartManager>[1] = {}) {
  const m = new CartManager('', hooks)
  // Seed a cart as a page reload would find it.
  ;(m as unknown as { cartsBySponsor: Map<number, unknown> }).cartsBySponsor.set(SPONSOR, {
    sponsorId: SPONSOR,
    cartId: 'cart-1',
    currency: 'NOK',
    items: [
      { id: 'l1', cartItemId: 'l1', productId: 422163, sponsorId: SPONSOR, brand: 'Villoid', name: 'Dress', unitPrice: 1199, currency: 'NOK', imageUrl: '', quantity: 1 },
    ],
  })
  return m
}

beforeEach(() => {
  ensureLocalStorage().clear()
  gql.getCartGraphQLOptions.mockReset().mockImplementation(async () => ({ sponsorResolved: true }))
  gql.createCart.mockReset().mockImplementation(async () => ({ cart_id: 'cart-1', line_items: [] }))
  for (const fn of [gql.addItem, gql.updateItem, gql.deleteItem, gql.getCart, gql.updateShippingsBySupplier]) fn.mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('updateFromBackendCart — the new fields', () => {
  it('applied promotions, close ones and each line\'s promotion become the cart\'s', () => {
    const m = managerWithCart()
    m.updateFromBackendCart(SPONSOR, {
      cart_id: 'cart-1',
      line_items: [line('l1', 422163, { discount: 299.75, promotion_id: '1641234567890' }), line('l2', 422164, { discount: 299.75, promotion_id: 1641234567890 })],
      promotions: APPLIED,
      promotion_hints: [],
    })
    const cart = m.getCart(SPONSOR)!
    expect(cart.promotions).toEqual([
      { id: '1641234567890', title: 'PARTY25', percentage: 25, saving: 599.5, currency: 'NOK', endsAt: '2099-12-07T01:00:00Z' },
    ])
    expect(cart.promotionHints).toBeUndefined()
    expect(cart.items.map((i) => [i.discount, i.promotionId])).toEqual([
      [299.75, '1641234567890'],
      [299.75, '1641234567890'],
    ])
  })

  it('a hint: what the cart still lacks', () => {
    const m = managerWithCart()
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, { promotion_id: null })], promotions: [], promotion_hints: HINT })
    const cart = m.getCart(SPONSOR)!
    expect(cart.promotions).toBeUndefined()
    expect(cart.promotionHints).toEqual([
      { id: '1641234567890', title: 'PARTY25', kind: 'percentage', percentage: 25, itemsMissing: 1, amountMissing: 0, potentialSaving: 599.5, currency: 'NOK' },
    ])
    expect(cart.items[0]!.promotionId).toBeUndefined()
  })

  it('an answer that does not name them (a mutation\'s) keeps them, and a line keeps its promotion while it has a discount', () => {
    const m = managerWithCart()
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, { discount: 299.75, promotion_id: 'p' }), line('l2', 422164, { discount: 299.75, promotion_id: 'p' })],
      promotions: [{ ...APPLIED[0], id: 'p' }],
    })
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, { discount: 449.63 }, 2), line('l2', 422164, { discount: 299.75 })],
    })
    const cart = m.getCart(SPONSOR)!
    expect(cart.promotions?.map((p) => p.id)).toEqual(['p'])
    expect(cart.items.map((i) => i.promotionId)).toEqual(['p', 'p'])
  })

  it('…but once no line takes anything off, no promotion is on (and a line without a discount has none)', () => {
    const m = managerWithCart()
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, { discount: 299.75, promotion_id: 'p' }), line('l2', 422164, { discount: 299.75, promotion_id: 'p' })],
      promotions: [{ ...APPLIED[0], id: 'p' }],
    })
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, { discount: 0 })] })
    const cart = m.getCart(SPONSOR)!
    expect(cart.promotions).toBeUndefined()
    expect(cart.items[0]!.promotionId).toBeUndefined()
  })

  it('null — an older Commerce, or one that could not say — leaves what the cart knew; [] clears it', () => {
    const m = managerWithCart()
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})], promotion_hints: HINT })
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})], promotions: null, promotion_hints: null })
    expect(m.getCart(SPONSOR)!.promotionHints).toHaveLength(1)
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})], promotions: [], promotion_hints: [] })
    expect(m.getCart(SPONSOR)!.promotionHints).toBeUndefined()
  })

  it('they are kept with the cart (a reload of the page finds them)', () => {
    const m = managerWithCart()
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})], promotion_hints: HINT })
    const again = new CartManager('')
    expect(again.getCart(SPONSOR)?.promotionHints?.[0]?.title).toBe('PARTY25')
  })
})

describe('asking Commerce about them', () => {
  it('a brand without promotions: GetCart as it always was', async () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})] })
    await m.refreshFromServer(SPONSOR)
    expect(gql.getCart).toHaveBeenCalledTimes(1)
    expect(gql.getCart.mock.calls[0]!.length).toBe(2)
  })

  it('a brand with a promotion not over: GetCart asks for them, and the answer lands on the cart', async () => {
    const m = managerWithCart({ promotionsFor: () => [PARTY25] })
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})], promotions: [], promotion_hints: HINT })
    await m.refreshFromServer(SPONSOR)
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ promotions: true, shippingDiscounts: true })
    expect(m.getCart(SPONSOR)!.promotionHints?.[0]?.itemsMissing).toBe(1)
  })

  it('a promotion that ended is not asked about', async () => {
    const m = managerWithCart({ promotionsFor: () => [{ ...PARTY25, endsAt: '2020-01-01T00:00:00Z' }] })
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})] })
    await m.refreshFromServer(SPONSOR)
    expect(gql.getCart.mock.calls[0]!.length).toBe(2)
  })

  it('after a change of the lines: one GetCart for what the promotion makes of them (the mutation\'s answer does not say)', async () => {
    const m = managerWithCart({ promotionsFor: () => [PARTY25] })
    gql.addItem.mockResolvedValueOnce({
      cart_id: 'cart-1',
      line_items: [line('l1', 422163, { discount: 299.75 }), line('l2', 422164, { discount: 299.75 })],
    })
    gql.getCart.mockResolvedValue({
      cart_id: 'cart-1',
      line_items: [line('l1', 422163, { discount: 299.75, promotion_id: 'p' }), line('l2', 422164, { discount: 299.75, promotion_id: 'p' })],
      promotions: [{ ...APPLIED[0], id: 'p' }],
      promotion_hints: [],
    })
    m.addProduct({ product: PRODUCT(422164), sponsorId: SPONSOR })
    await m.waitForCartMutations(SPONSOR)
    await vi.waitFor(() => expect(m.getCart(SPONSOR)!.promotions?.[0]?.title).toBe('PARTY25'))
    expect(gql.getCart).toHaveBeenCalledTimes(1)
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ promotions: true, shippingDiscounts: true })
    expect(m.getCart(SPONSOR)!.items.map((i) => i.promotionId)).toEqual(['p', 'p'])
  })

  it('a brand without promotions: no extra GetCart after a change', async () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    gql.addItem.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {}), line('l2', 422164, {})] })
    m.addProduct({ product: PRODUCT(422164), sponsorId: SPONSOR })
    await m.waitForCartMutations(SPONSOR)
    await new Promise((r) => setTimeout(r, 0))
    expect(gql.getCart).not.toHaveBeenCalled()
  })
})

describe('a promotion the bootstrap did not list', () => {
  it('a discounted line and no code: GetCart asks for the promotions all the same', async () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    ;(m.getCart(SPONSOR)!.items[0] as { discount?: number }).discount = 299.75
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, { discount: 299.75, promotion_id: 'p' })], promotions: APPLIED })
    await m.refreshFromServer(SPONSOR)
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ promotions: true, shippingDiscounts: true })
  })

  it('…but not for a discount that is a code\'s', async () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    const cart = m.getCart(SPONSOR)!
    ;(cart.items[0] as { discount?: number }).discount = 119.9
    ;(cart as { discountCode?: string }).discountCode = 'VELKOMMEN10'
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, { discount: 119.9 })], discount_code: 'VELKOMMEN10' })
    await m.refreshFromServer(SPONSOR)
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ discountCode: true, shippingDiscounts: true })
  })
})

describe('a cart open past the end of its promotion', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is read again a moment after the earliest end, so the totals on screen are the ones paid', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const now = Date.parse('2026-12-07T00:59:00Z')
    vi.setSystemTime(now)
    const m = managerWithCart({ promotionsFor: () => [] })
    gql.getCart.mockResolvedValue({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})], promotions: [], promotion_hints: [] })
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, { discount: 299.75, promotion_id: 'p' }), line('l2', 422164, { discount: 299.75, promotion_id: 'p' })],
      promotions: [{ ...APPLIED[0], id: 'p', ends_at: '2026-12-07T01:00:00Z' }],
    })
    await vi.advanceTimersByTimeAsync(59_000)
    expect(gql.getCart).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2_000)
    await vi.waitFor(() => expect(gql.getCart).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(m.getCart(SPONSOR)!.promotions).toBeUndefined())
  })

  it('a tab that comes back after the end reads it again', async () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, { discount: 299.75, promotion_id: 'p' })],
      promotions: [{ ...APPLIED[0], id: 'p', ends_at: new Date(Date.now() + 3_600_000).toISOString() }],
    })
    gql.getCart.mockResolvedValue({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})], promotions: [] })
    // Hidden for two hours: the promotion ended meanwhile.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 3_600_000)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(gql.getCart).toHaveBeenCalledTimes(1))
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ promotions: true, shippingDiscounts: true })
  })

  it('a cart whose promotions have no end sets no timer', () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, { discount: 299.75, promotion_id: 'p' })],
      promotions: [{ ...APPLIED[0], id: 'p', ends_at: null }],
    })
    expect(m.getCart(SPONSOR)!.promotions).toHaveLength(1)
    expect((m as unknown as { promotionExpiryTimer?: unknown }).promotionExpiryTimer).toBeUndefined()
  })
})

describe('what takes the shipping off (ADR-0045)', () => {
  it('shipping_discounts become the cart\'s; [] clears them', () => {
    const m = managerWithCart()
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, {})],
      shipping_discounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency_code: 'NOK' }],
    })
    expect(m.getCart(SPONSOR)!.shippingDiscounts).toEqual([{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency: 'NOK' }])
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})], shipping_discounts: [] })
    expect(m.getCart(SPONSOR)!.shippingDiscounts).toBeUndefined()
  })

  it('an answer about the cart that does not name them (null, or absent — a mutation\'s) drops them until the cart is read again', () => {
    const m = managerWithCart()
    const withFree = () =>
      m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})], shipping_discounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49 }] })
    withFree()
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})], shipping_discounts: null })
    expect(m.getCart(SPONSOR)!.shippingDiscounts).toBeUndefined()
    withFree()
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})] })
    expect(m.getCart(SPONSOR)!.shippingDiscounts).toBeUndefined()
  })

  it('FRIFRAKT capped at 99 kr: from 49 kr pickup to 149 kr home delivery — dropped at once, the cart read again, no free shipping left', async () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    ;(m.getCart(SPONSOR) as { discountCode?: string }).discountCode = 'FRIFRAKT'
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, {})],
      shipping_discounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency_code: 'NOK' }],
    })
    gql.updateShippingsBySupplier.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})] })
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})], discount_code: 'FRIFRAKT', shipping_discounts: [] })
    await m.updateShippingsBySupplier(SPONSOR, [{ shipping_id: 'home', supplier_id: 9 }])
    // Never «Gratis» for the 149 kr rate while the cart is being read again.
    expect(m.getCart(SPONSOR)!.shippingDiscounts).toBeUndefined()
    await vi.waitFor(() => expect(gql.getCart).toHaveBeenCalledTimes(1))
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ discountCode: true, shippingDiscounts: true })
    await vi.waitFor(() => expect(m.getCart(SPONSOR)!.shippingDiscounts).toBeUndefined())
    expect(m.getCart(SPONSOR)!.discountCode).toBe('FRIFRAKT')
  })

  it('…and back to a rate under the cap: the code\'s cart is read again after a shipping change, and the free shipping is back', async () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    ;(m.getCart(SPONSOR) as { discountCode?: string }).discountCode = 'FRIFRAKT'
    gql.updateShippingsBySupplier.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})] })
    gql.getCart.mockResolvedValueOnce({
      cart_id: 'cart-1',
      line_items: [line('l1', 422163, {})],
      discount_code: 'FRIFRAKT',
      shipping_discounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency_code: 'NOK' }],
    })
    await m.updateShippingsBySupplier(SPONSOR, [{ shipping_id: 'pickup', supplier_id: 9 }])
    await vi.waitFor(() => expect(m.getCart(SPONSOR)!.shippingDiscounts?.[0]?.amount).toBe(49))
  })

  it('a line change on a cart with free shipping: dropped by the mutation\'s answer, read again', async () => {
    const m = managerWithCart({ promotionsFor: () => [] })
    m.updateFromBackendCart(SPONSOR, {
      line_items: [line('l1', 422163, {})],
      shipping_discounts: [{ source: 'PROMOTION', promotion_id: 'ff', title: 'FRIFRAKT', amount: 49 }],
    })
    gql.addItem.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {}), line('l2', 422164, {})] })
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {}), line('l2', 422164, {})], shipping_discounts: [{ source: 'PROMOTION', promotion_id: 'ff', title: 'FRIFRAKT', amount: 49 }] })
    m.addProduct({ product: PRODUCT(422164), sponsorId: SPONSOR })
    await m.waitForCartMutations(SPONSOR)
    await vi.waitFor(() => expect(gql.getCart).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(m.getCart(SPONSOR)!.shippingDiscounts?.[0]?.title).toBe('FRIFRAKT'))
  })

  it('a brand with only a free-shipping promotion: GetCart asks for it', async () => {
    const m = managerWithCart({
      promotionsFor: () => [{ ...PARTY25, id: 'ff', kind: 'free_shipping', percentage: 0, productIds: [], endsAt: null }],
    })
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})] })
    await m.refreshFromServer(SPONSOR)
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ promotions: true, shippingDiscounts: true })
  })
})


describe('the campaign\'s free shipping (ADR-0051)', () => {
  const CAMPAIGN_FREE = { source: 'CAMPAIGN', code: null, promotion_id: null, title: 'Gratis frakt', amount: 39, currency_code: 'NOK' }

  it('a campaign that gives the brand free shipping: GetCart asks what takes the shipping off, and it lands on the cart without a code', async () => {
    const m = managerWithCart({ promotionsFor: () => [], freeShippingFor: () => true })
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})], shipping_discounts: [CAMPAIGN_FREE] })
    await m.refreshFromServer(SPONSOR)
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ shippingDiscounts: true })
    expect(m.getCart(SPONSOR)!.shippingDiscounts).toEqual([{ source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39, currency: 'NOK' }])
  })

  it('after a change of the lines: one GetCart for it (the mutation\'s answer does not say)', async () => {
    const m = managerWithCart({ promotionsFor: () => [], freeShippingFor: () => true })
    gql.addItem.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {}), line('l2', 422164, {})] })
    gql.getCart.mockResolvedValue({
      cart_id: 'cart-1',
      line_items: [line('l1', 422163, {}), line('l2', 422164, {})],
      shipping_discounts: [CAMPAIGN_FREE],
    })
    m.addProduct({ product: PRODUCT(422164), sponsorId: SPONSOR })
    await m.waitForCartMutations(SPONSOR)
    await vi.waitFor(() => expect(m.getCart(SPONSOR)!.shippingDiscounts?.[0]?.source).toBe('CAMPAIGN'))
    expect(gql.getCart).toHaveBeenCalledTimes(1)
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ shippingDiscounts: true })
  })

  it('no campaign gives it (or no bootstrap yet): GetCart as it always was, and no extra GetCart after a change', async () => {
    for (const freeShippingFor of [() => false, () => undefined]) {
      gql.getCart.mockReset()
      gql.addItem.mockReset()
      const m = managerWithCart({ promotionsFor: () => [], freeShippingFor })
      gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})] })
      await m.refreshFromServer(SPONSOR)
      expect(gql.getCart.mock.calls[0]!.length).toBe(2)
      gql.getCart.mockReset()
      gql.addItem.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {}), line('l2', 422164, {})] })
      m.addProduct({ product: PRODUCT(422164), sponsorId: SPONSOR })
      await m.waitForCartMutations(SPONSOR)
      await new Promise((r) => setTimeout(r, 0))
      expect(gql.getCart).not.toHaveBeenCalled()
    }
  })

  it('a cart that has it, after the campaign stops giving it: the next read still asks, and it is gone', async () => {
    let gives = true
    const m = managerWithCart({ promotionsFor: () => [], freeShippingFor: () => gives })
    m.updateFromBackendCart(SPONSOR, { line_items: [line('l1', 422163, {})], shipping_discounts: [CAMPAIGN_FREE] })
    gives = false
    gql.getCart.mockResolvedValueOnce({ cart_id: 'cart-1', line_items: [line('l1', 422163, {})], shipping_discounts: [] })
    await m.refreshFromServer(SPONSOR)
    expect(gql.getCart.mock.calls[0]![2]).toEqual({ shippingDiscounts: true })
    expect(m.getCart(SPONSOR)!.shippingDiscounts).toBeUndefined()
  })
})
