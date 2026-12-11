// @vitest-environment jsdom
/**
 * «Du sparer» from a cart as the server answers it, mapped by the cart
 * manager — not a cart written by hand: the shop's cut (`compare_at`), the
 * gift's discount (`price.discount`) and the free shipping
 * (`shipping_discounts`) reach the row through the same path as on a page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gql = vi.hoisted(() => ({
  getCartGraphQLOptions: vi.fn(async (_sponsorId?: number): Promise<Record<string, unknown>> => ({ sponsorResolved: true })),
  createCart: vi.fn(async (..._args: unknown[]) => ({ cart_id: 'cart-1', line_items: [] as unknown[] })),
  addItem: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
  getCart: vi.fn(),
  applyDiscount: vi.fn(),
  deleteAppliedDiscount: vi.fn(),
  deleteAppliedCode: vi.fn(),
  applyCampaignDiscount: vi.fn(),
  deleteCartDiscount: vi.fn(),
}))

vi.mock('../../core/api/cart-queries.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...gql,
}))

import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { CartManager } from '../../core/cart/cart-manager.js'
import { syncDiscountParam } from '../../core/cart/discount-code.js'
import { ensureLocalStorage } from '../../core/cart/storage.testutil.js'
import { Configuration } from '../../core/configuration.js'
import { resetStorageMemory } from '../../core/safe-storage.js'

const SPONSOR = 5
/** The QA cart of the mockup: a cut mascara (279 → 209), the campaign's brush given away, free shipping. */
const MASCARA_LINE = {
  id: 'srv-m',
  product_id: 200,
  title: 'Mascara',
  quantity: 1,
  price: { amount: 167.2, amount_incl_taxes: 209, compare_at: 223.2, compare_at_incl_taxes: 279, currency_code: 'NOK' },
}
const BRUSH_LINE = {
  id: 'srv-b',
  product_id: 42,
  title: 'Børste',
  quantity: 1,
  price: { amount: 143.2, amount_incl_taxes: 179, discount: 179, currency_code: 'NOK' },
}
const GIFT_ROW = { ref: '11', source: 'CAMPAIGN', code: null, campaign_id: 5, amount: 179, gift_product_ids: [42], free_shipping: false }
const SHIP_ROW = { ref: '12', source: 'CAMPAIGN', code: null, campaign_id: 5, amount: 0, gift_product_ids: [], free_shipping: true }
const FREE_SHIPPING = { source: 'CODE', code: null, promotion_id: null, title: 'Gratis frakt', amount: 59, currency_code: 'NOK' }

/** What the server holds: its lines and its codes. */
let lines: Array<typeof MASCARA_LINE | typeof BRUSH_LINE>
let codes: Array<typeof GIFT_ROW | typeof SHIP_ROW>
const answer = (extra?: { discountCode?: boolean; shippingDiscounts?: boolean }) => ({
  cart_id: 'cart-1',
  currency: 'NOK',
  line_items: lines.map((l) => ({ ...l, price: { ...l.price } })),
  ...(extra?.discountCode ? { discount_code: null, discount_source: codes.length > 0 ? 'CAMPAIGN' : null } : {}),
  ...(extra?.shippingDiscounts
    ? {
        shipping_discounts: codes.some((c) => c.free_shipping) ? [FREE_SHIPPING] : [],
        applied_codes: codes.length > 0 ? codes.map((c) => ({ ...c })) : null,
      }
    : {}),
})

const tick = () => new Promise<void>((r) => setTimeout(r, 0))
async function idle(m: CartManager) {
  for (let quiet = 0; quiet < 4; ) {
    await m.waitForCartMutations(SPONSOR)
    await tick()
    quiet = m.discountBusy() ? 0 : quiet + 1
  }
}
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()

/** The server's cart, read by a cart manager, in the drawer. */
async function drawerOf(m: CartManager): Promise<HTMLElement & Record<string, any>> {
  m.addManual({ productId: 200, sponsorId: SPONSOR, brand: 'Merke', name: 'Mascara', unitPrice: 209, currency: 'NOK', imageUrl: '' })
  await idle(m)
  await m.refreshFromServer(SPONSOR)
  await idle(m)
  const el = await mount<HTMLElement & Record<string, any>>('vio-cart')
  el.carts = m.getAllCarts()
  el.itemCount = m.itemCount
  el.availableMethods = ['Vipps']
  el.open = true
  await settle(el)
  return el
}

beforeEach(() => {
  lines = []
  codes = []
  ensureLocalStorage().clear()
  resetStorageMemory()
  syncDiscountParam('?vio_discount=')
  Configuration.init({ apiKey: 'surface-key' })
  for (const fn of Object.values(gql)) fn.mockReset()
  gql.getCartGraphQLOptions.mockImplementation(async () => ({ sponsorResolved: true }))
  gql.createCart.mockImplementation(async () => ({ cart_id: 'cart-1', line_items: [] }))
  // The mascara goes in; the campaign's set (the brush, its two codes) is on the cart already.
  gql.addItem.mockImplementation(async () => {
    lines = [MASCARA_LINE, BRUSH_LINE]
    codes = [GIFT_ROW, SHIP_ROW]
    return answer()
  })
  gql.getCart.mockImplementation(async (_cartId: string, _o: unknown, extra?: { discountCode?: boolean; shippingDiscounts?: boolean }) => answer(extra))
  vi.spyOn(Vio.checkout, 'getAvailablePaymentMethods').mockResolvedValue([{ name: 'Vipps' }] as any)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio.cart, 'waitForCartMutations').mockResolvedValue(undefined as any)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  unmountAll()
  Configuration.reset()
  syncDiscountParam('?vio_discount=')
  vi.restoreAllMocks()
})

describe('«Du sparer» from the server\'s cart', () => {
  it('the mockup\'s cart as the server answers it: 70 + 179 + 59 = 308 Kr, and every figure it adds is on screen', async () => {
    const m = new CartManager('', {})
    const el = await drawerOf(m)
    const cart = m.getCart(SPONSOR)!
    // What the manager made of the answer.
    expect(cart.items.map((i) => [i.unitPrice, i.compareAtPrice, i.discount])).toEqual([
      [209, 279, undefined],
      [179, undefined, 179],
    ])
    expect(cart.shippingDiscounts?.map((d) => d.amount)).toEqual([59])
    // What the drawer shows: the struck prices, the pills, and their sum.
    const root = el.shadowRoot!
    expect([...root.querySelectorAll('.item .list-price s')].map((n) => text(n))).toEqual(['279 Kr', '179 Kr'])
    expect([...root.querySelectorAll('.discount-pill')].map((n) => text(n))).toEqual(['Gratis gave −179 Kr', 'Gratis frakt −59 Kr'])
    expect(text(root.querySelector('.savings-row'))).toBe('Du sparer 308 Kr')
  })
})
