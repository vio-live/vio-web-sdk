// @vitest-environment jsdom
/**
 * The codes on a cart one by one (`applied_codes`, behind the gateway
 * feature `cart_applied_codes`): a campaign can put a set of codes on a cart
 * — a gift code and a free-shipping code — and the shopper takes ONE off
 * (`removeAppliedCode`, a pill's ×): the cart is read first, and the ref
 * is sent only when it still lists it; only that one comes off, by its ref
 * — Commerce takes off its row, its free shipping and the units it gave
 * away, in one step — and the cart is read again, whatever the answer; the
 * rest stays. It does not come back by itself — not this page load, not a later
 * one: its ref is kept with the cart, and when the campaign's set goes on
 * again it comes straight off (until the cart is emptied or is another
 * backend cart). A gateway without the field: the cart's code is one, as
 * before.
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

vi.mock('../api/cart-queries.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...gql,
}))

import { CartManager, cartStorageKey } from './cart-manager.js'
import { syncDiscountParam } from './discount-code.js'
import { ensureLocalStorage } from './storage.testutil.js'
import { Configuration } from '../configuration.js'
import { resetStorageMemory } from '../safe-storage.js'

const SPONSOR = 5
const OPTS = { sponsorResolved: true }
const GIFT_PRODUCT = 42

type Line = { id: string; product_id: number; title: string; quantity: number; price: Record<string, unknown> }
const JUMPER: Line = { id: 'srv-1', product_id: 146, title: 'Genser', quantity: 1, price: { amount: 500, amount_incl_taxes: 500, currency_code: 'NOK' } }
const GIFT: Line = {
  id: 'srv-g',
  product_id: GIFT_PRODUCT,
  title: 'Gave',
  quantity: 1,
  price: { amount: 179, amount_incl_taxes: 179, currency_code: 'NOK', discount: 179 },
}
/** The campaign's set: a gift code and a free-shipping code. */
const GIFT_ROW = { ref: '11', source: 'CAMPAIGN', code: null, campaign_id: 5, amount: 179, gift_product_ids: [GIFT_PRODUCT], free_shipping: false }
const SHIP_ROW = { ref: '12', source: 'CAMPAIGN', code: null, campaign_id: 5, amount: 0, gift_product_ids: [], free_shipping: true }
const FREE_SHIPPING = { source: 'CODE', code: null, promotion_id: null, title: 'Gratis frakt', amount: 59, currency_code: 'NOK' }

const tick = () => new Promise<void>((r) => setTimeout(r, 0))
async function idle(m: CartManager) {
  for (let quiet = 0; quiet < 4; ) {
    await m.waitForCartMutations(SPONSOR)
    await tick()
    quiet = m.discountBusy() ? 0 : quiet + 1
  }
}

/** Every backend call, in order. */
let order: string[]
type ServerCart = { lines: Line[]; codes: Array<typeof GIFT_ROW | typeof SHIP_ROW>; campaign: number | null; cannotList?: boolean }
/** The fake server cart: its lines and its codes. */
let server: ServerCart
/** Another brand's cart on the same server (`cart-2`), for the tests with two brands. */
let other: ServerCart
const serverOf = (cartId: string): ServerCart => (cartId === 'cart-2' ? other : server)
/** A second brand, whose backend cart is `cart-2`. */
const OTHER = 6
const SCARF: Line = { id: 'srv-s', product_id: 300, title: 'Skjerf', quantity: 1, price: { amount: 300, amount_incl_taxes: 300, currency_code: 'NOK' } }
/** Whether the gateway has `applied_codes` (a gateway that predates it answers without it). */
let gatewayHasCodes: boolean

/** What the page's campaign gives the sponsor now. */
let campaign: { id: number; ref: string | null }
const hooks = {
  campaignDiscount: () => (campaign.ref ? { ref: campaign.ref, campaignId: campaign.id } : undefined),
  campaignDiscountNow: (_sponsorId: number, campaignId: number) => (campaignId === campaign.id ? campaign.ref : null),
  discountAllowed: () => true,
}

const cartAnswer = (cartId: string, extra?: { discountCode?: boolean; shippingDiscounts?: boolean }) => answerOf(cartId, serverOf(cartId), extra)
const answerOf = (cartId: string, server: ServerCart, extra?: { discountCode?: boolean; shippingDiscounts?: boolean }) => ({
  cart_id: cartId,
  currency: 'NOK',
  line_items: server.lines.map((l) => ({ ...l })),
  ...(extra?.discountCode ? { discount_code: null, discount_source: server.campaign !== null ? 'CAMPAIGN' : null } : {}),
  ...(extra?.shippingDiscounts
    ? {
        shipping_discounts: server.codes.some((c) => c.free_shipping) ? [FREE_SHIPPING] : [],
        // Null when the cart carries none (or the gateway cannot list them).
        ...(gatewayHasCodes ? { applied_codes: server.codes.length > 0 && !server.cannotList ? server.codes.map((c) => ({ ...c })) : null } : {}),
      }
    : {}),
})

function addJumper(m: CartManager) {
  m.addManual({ productId: 146, sponsorId: SPONSOR, brand: 'Merke', name: 'Genser', unitPrice: 500, currency: 'NOK', imageUrl: '' })
}

beforeEach(() => {
  order = []
  server = { lines: [], codes: [], campaign: null }
  other = { lines: [], codes: [], campaign: null }
  gatewayHasCodes = true
  campaign = { id: 5, ref: 'ref-a' }
  ensureLocalStorage().clear()
  resetStorageMemory()
  syncDiscountParam('?vio_discount=')
  Configuration.init({ apiKey: 'surface-key' })
  for (const fn of Object.values(gql)) fn.mockReset()
  gql.getCartGraphQLOptions.mockImplementation(async (sponsorId?: number) => (sponsorId === OTHER ? { sponsorResolved: true, brand: OTHER } : { sponsorResolved: true }))
  gql.createCart.mockImplementation(async (...args: unknown[]) => {
    order.push('CreateCart')
    const opts = args[3] as { brand?: number } | undefined
    return { cart_id: opts?.brand === OTHER ? 'cart-2' : 'cart-1', line_items: [] }
  })
  gql.addItem.mockImplementation(async (cartId: string, input: Array<{ product_id: number }>) => {
    for (const item of input) {
      order.push(item.product_id === GIFT_PRODUCT ? 'AddItem(gift)' : 'AddItem')
      serverOf(cartId).lines.push(item.product_id === GIFT_PRODUCT ? GIFT : item.product_id === SCARF.product_id ? SCARF : JUMPER)
    }
    return cartAnswer(cartId)
  })
  gql.getCart.mockImplementation(async (cartId: string, _o: unknown, extra?: { discountCode?: boolean; shippingDiscounts?: boolean }) => {
    order.push(extra?.discountCode ? 'GetCart+code' : 'GetCart')
    return cartAnswer(cartId, extra)
  })
  gql.applyCampaignDiscount.mockImplementation(async (cartId: string, campaignId: number) => {
    order.push(cartId === 'cart-2' ? `ApplyDiscount(campaign ${campaignId}, other brand)` : `ApplyDiscount(campaign ${campaignId})`)
    const server = serverOf(cartId)
    server.campaign = campaignId
    server.codes = cartId === 'cart-2' ? [{ ...GIFT_ROW, ref: '21' }, { ...SHIP_ROW, ref: '22' }] : [GIFT_ROW, SHIP_ROW]
    return { executed: true, message: '', gifts: [{ product_id: GIFT_PRODUCT, variant_id: null, quantity: 1 }] }
  })
  // As Commerce does it by ref, in one step: the units the code gave away come off their line — the line
  // goes only when nothing paid is left on it, and stays as it is when another code left gives the product.
  const takeGiftUnitsOff = (server: ServerCart, row: { gift_product_ids: number[] }) => {
    for (const product of row.gift_product_ids) {
      if (server.codes.some((c) => c.gift_product_ids.includes(product as never))) continue
      server.lines = server.lines.flatMap((l) => {
        if (l.product_id !== product) return [l]
        const left = l.quantity - 1
        return left > 0 ? [{ ...l, quantity: left, price: { ...l.price, discount: 0 } }] : []
      })
    }
  }
  // Remove-all («Fjern»), as today: the code goes; its gift line stays — at full price.
  const giftAtFullPrice = (rows: Array<{ gift_product_ids: number[] }>) => {
    const given = new Set(rows.flatMap((r) => r.gift_product_ids))
    server.lines = server.lines.map((l) => (given.has(l.product_id) ? { ...l, price: { ...l.price, discount: 0 } } : l))
  }
  gql.deleteAppliedCode.mockImplementation(async (cartId: string, ref: string) => {
    order.push(`DeleteAppliedDiscount(ref ${ref})`)
    const server = serverOf(cartId)
    const row = server.codes.find((c) => c.ref === ref)
    if (!row) return { executed: false, message: 'COUPON_NOT_APPLIED' }
    server.codes = server.codes.filter((c) => c.ref !== ref)
    takeGiftUnitsOff(server, row)
    if (server.codes.length === 0) server.campaign = null
    return { executed: true, message: '' }
  })
  gql.deleteCartDiscount.mockImplementation(async () => {
    order.push('DeleteAppliedDiscount(cart)')
    giftAtFullPrice(server.codes)
    server.codes = []
    server.campaign = null
    return { executed: true, message: '' }
  })
  gql.deleteItem.mockImplementation(async (cartId: string, cartItemId: string) => {
    order.push(`DeleteItem(${cartItemId})`)
    const server = serverOf(cartId)
    server.lines = server.lines.filter((l) => l.id !== cartItemId)
    return cartAnswer(cartId)
  })
  gql.deleteAppliedDiscount.mockImplementation(async () => (order.push('DeleteAppliedDiscount(code)'), { executed: true, message: '' }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  Configuration.reset()
  syncDiscountParam('?vio_discount=')
  vi.restoreAllMocks()
})

async function idleFor(m: CartManager, sponsorId: number) {
  for (let quiet = 0; quiet < 4; ) {
    await m.waitForCartMutations(sponsorId)
    await tick()
    quiet = m.discountBusy() ? 0 : quiet + 1
  }
}

/** A cart with the campaign's set on it: the jumper, the gift line, two codes. */
async function cartWithTheSet(): Promise<CartManager> {
  const m = new CartManager('', hooks)
  addJumper(m)
  await idle(m)
  return m
}

describe('the codes one by one, as the cart reads them', () => {
  it('each code with its ref, its gifts and whether the free shipping is its own', async () => {
    const m = await cartWithTheSet()
    expect(order).toContain('ApplyDiscount(campaign 5)')
    expect(order).toContain('AddItem(gift)')
    expect(m.getCart(SPONSOR)?.appliedCodes).toEqual([
      { ref: '11', source: 'CAMPAIGN', campaignId: 5, amount: 179, giftProductIds: [GIFT_PRODUCT], freeShipping: false },
      { ref: '12', source: 'CAMPAIGN', campaignId: 5, amount: 0, giftProductIds: [], freeShipping: true },
    ])
    expect(m.getCart(SPONSOR)?.items.map((i) => i.productId)).toEqual([146, GIFT_PRODUCT])
  })

  it('a gateway without them: none listed — the cart\'s code is one, as before', async () => {
    gatewayHasCodes = false
    const m = await cartWithTheSet()
    expect(m.getCart(SPONSOR)).not.toHaveProperty('appliedCodes')
    expect(m.getCart(SPONSOR)).toMatchObject({ discountSource: 'CAMPAIGN', discountCampaignId: 5 })
  })

  it('null: none, on a cart that carries none; on one that carries a code, a gateway that cannot list them — one code, as before', async () => {
    const m = await cartWithTheSet()
    server.cannotList = true
    await m.refreshFromServer(SPONSOR)
    expect(m.getCart(SPONSOR)).not.toHaveProperty('appliedCodes')
    expect(m.hasDiscountCode(SPONSOR)).toBe(true)

    server.cannotList = false
    server.codes = []
    server.campaign = null
    await m.refreshFromServer(SPONSOR)
    expect(m.getCart(SPONSOR)?.appliedCodes).toEqual([])
  })

  it('a read of the discount without them (the gateway went back to one without) forgets what was listed', async () => {
    const m = await cartWithTheSet()
    expect(m.getCart(SPONSOR)?.appliedCodes).toHaveLength(2)
    gatewayHasCodes = false
    await m.refreshFromServer(SPONSOR)
    expect(m.getCart(SPONSOR)).not.toHaveProperty('appliedCodes')
  })
})

describe('removeAppliedCode — one code off, the rest stays', () => {
  it('only that code, by its ref: Commerce takes its row and its gift line off, the SDK reads the cart again; the free-shipping code stays', async () => {
    const m = await cartWithTheSet()
    order = []

    const result = await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)

    expect(result).toMatchObject({ removed: true, status: 'removed' })
    expect(gql.deleteAppliedCode).toHaveBeenCalledWith('cart-1', '11', OPTS)
    expect(gql.deleteCartDiscount).not.toHaveBeenCalled()
    expect(gql.deleteAppliedDiscount).not.toHaveBeenCalled()
    // The cart as it is, one step on the server, then the cart as it has it: the SDK takes no line out itself.
    expect(order.slice(0, 3)).toEqual(['GetCart+code', 'DeleteAppliedDiscount(ref 11)', 'GetCart+code'])
    expect(gql.deleteItem).not.toHaveBeenCalled()
    expect(server.lines.map((l) => l.product_id)).toEqual([146])
    const cart = m.getCart(SPONSOR)!
    expect(cart.appliedCodes?.map((c) => c.ref)).toEqual(['12'])
    expect(cart.items.map((i) => i.productId)).toEqual([146])
    expect(cart.shippingDiscounts).toEqual([expect.objectContaining({ source: 'CODE', amount: 59 })])
    expect(cart.gifts).toEqual([{ productId: GIFT_PRODUCT, declined: true }])
    // Still the campaign's cart: its other code is on it.
    expect(cart).toMatchObject({ discountSource: 'CAMPAIGN', discountCampaignId: 5, discountRef: 'ref-a' })
  })

  it('the free-shipping code alone: its free shipping goes, the gift code and its line stay', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '12')
    await idle(m)
    expect(gql.deleteItem).not.toHaveBeenCalled()
    const cart = m.getCart(SPONSOR)!
    expect(cart.appliedCodes?.map((c) => c.ref)).toEqual(['11'])
    expect(cart.shippingDiscounts).toBeUndefined()
    expect(cart.items.map((i) => i.productId)).toEqual([146, GIFT_PRODUCT])
    expect(cart.gifts).toEqual([{ productId: GIFT_PRODUCT, added: true }])
  })

  it('a gift product the shopper also pays for: Commerce lowers the line by the gift unit and the cart shows the paid one — nothing taken out by the SDK', async () => {
    const m = await cartWithTheSet()
    // The shopper has one more of the gift product, paid: two units on the line, one of them given.
    server.lines = server.lines.map((l) => (l.product_id === GIFT_PRODUCT ? { ...l, quantity: 2, price: { ...l.price, discount: 179 } } : l))
    await m.refreshFromServer(SPONSOR)
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    expect(gql.deleteItem).not.toHaveBeenCalled()
    expect(gql.updateItem).not.toHaveBeenCalled()
    const gift = m.getCart(SPONSOR)!.items.find((i) => i.productId === GIFT_PRODUCT)!
    expect(gift.quantity).toBe(1)
    expect(gift.discount ?? 0).toBe(0)
  })

  it('the answer is lost on the way back but Commerce took it off: the cart is read again and says so — no stale pill, no stale «Gratis»', async () => {
    const m = await cartWithTheSet()
    const real = gql.deleteAppliedCode.getMockImplementation()!
    gql.deleteAppliedCode.mockImplementationOnce(async (...args: unknown[]) => {
      await real(...(args as [string, string]))
      throw new Error('socket hang up')
    })
    order = []
    const result = await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    expect(result).toMatchObject({ removed: true, status: 'removed' })
    expect(m.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['12'])
    expect(m.getCart(SPONSOR)?.items.map((i) => i.productId)).toEqual([146])
    // Not put back by the SDK either.
    expect(m.getCart(SPONSOR)?.gifts).toEqual([{ productId: GIFT_PRODUCT, declined: true }])
    expect(order).not.toContain('AddItem(gift)')
  })

  it('it does not come back by itself this page load — a line changed, the cart settled, the codes ensured', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    order = []

    gql.updateItem.mockImplementationOnce(async (cartId: string) => {
      order.push('UpdateItem')
      server.lines = server.lines.map((l) => (l.product_id === 146 ? { ...l, quantity: 2 } : l))
      return cartAnswer(cartId)
    })
    m.adjustQuantity('srv-1', SPONSOR, +1)
    m.ensureDiscountCodes()
    await m.settleDiscountCode(SPONSOR)
    await idle(m)

    expect(order).not.toContain('ApplyDiscount(campaign 5)')
    expect(order).not.toContain('AddItem(gift)')
    expect(m.getCart(SPONSOR)?.items.map((i) => i.productId)).toEqual([146])
  })

  it('nor on a later page load while the cart still carries the other code of the set', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    order = []

    const next = new CartManager('', hooks)
    next.ensureDiscountCodes()
    await next.refreshFromServer(SPONSOR)
    await next.settleDiscountCode(SPONSOR)
    await idle(next)

    expect(order).not.toContain('ApplyDiscount(campaign 5)')
    expect(order).not.toContain('AddItem(gift)')
    expect(next.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['12'])
    expect(next.getCart(SPONSOR)?.gifts).toEqual([{ productId: GIFT_PRODUCT, declined: true }])
  })

  it('nor when the cart\'s fields no longer name a code and only the list does', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    // The gateway names no source for what is left (a code that only frees the shipping), and the
    // cart was kept so: nothing but its list says it carries a code.
    server.campaign = null
    const stored = JSON.parse(localStorage.getItem(cartStorageKey(''))!)
    for (const field of ['discountSource', 'discountCampaignId', 'discountRef']) delete stored[SPONSOR][field]
    localStorage.setItem(cartStorageKey(''), JSON.stringify(stored))
    order = []

    const next = new CartManager('', hooks)
    expect(next.hasDiscountCode(SPONSOR)).toBe(false)
    await next.refreshFromServer(SPONSOR)
    next.ensureDiscountCodes()
    await next.settleDiscountCode(SPONSOR)
    await idle(next)
    expect(order).not.toContain('ApplyDiscount(campaign 5)')
    expect(next.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['12'])
  })

  it('the last code comes off by its ref too — never the whole discount — and none goes on again this page load', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    order = []

    const result = await m.removeAppliedCode(SPONSOR, '12')
    await idle(m)
    m.ensureDiscountCodes()
    await idle(m)

    expect(result).toMatchObject({ removed: true, status: 'removed' })
    expect(order.slice(0, 3)).toEqual(['GetCart+code', 'DeleteAppliedDiscount(ref 12)', 'GetCart+code'])
    expect(gql.deleteCartDiscount).not.toHaveBeenCalled()
    expect(server.lines.map((l) => l.product_id)).toEqual([146])
    expect(order).not.toContain('ApplyDiscount(campaign 5)')
    expect(m.getCart(SPONSOR)?.appliedCodes).toEqual([])
    expect(m.hasDiscountCode(SPONSOR)).toBe(false)
  })

  it('the last code a gift code: Commerce takes its gift line off with it — the SDK deletes nothing', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '12')
    await idle(m)
    order = []
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    expect(order.slice(0, 2)).toEqual(['GetCart+code', 'DeleteAppliedDiscount(ref 11)'])
    expect(order).not.toContain('DeleteAppliedDiscount(cart)')
    expect(gql.deleteItem).not.toHaveBeenCalled()
    expect(server.lines.map((l) => l.product_id)).toEqual([146])
    expect(m.getCart(SPONSOR)?.items.map((i) => i.productId)).toEqual([146])
    expect(m.hasDiscountCode(SPONSOR)).toBe(false)
  })

  it('the last code a gift code on a line with a paid unit too: the paid unit stays, at its price', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '12')
    await idle(m)
    server.lines = server.lines.map((l) => (l.product_id === GIFT_PRODUCT ? { ...l, quantity: 2 } : l))
    await m.refreshFromServer(SPONSOR)
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    expect(gql.deleteItem).not.toHaveBeenCalled()
    const gift = m.getCart(SPONSOR)!.items.find((i) => i.productId === GIFT_PRODUCT)
    expect(gift?.quantity).toBe(1)
    expect(server.lines.find((l) => l.product_id === GIFT_PRODUCT)?.quantity).toBe(1)
  })

  it('after a ×, no code goes on by itself this page load — not even on a cart that no longer carries one', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    // The rest of the set went away by other means (another tab, the shop).
    server.codes = []
    server.campaign = null
    await m.refreshFromServer(SPONSOR)
    // And the dashboard gives the campaign another code meanwhile: still nothing by itself.
    campaign.ref = 'ref-b'
    order = []
    m.ensureDiscountCodes()
    await m.settleDiscountCode(SPONSOR)
    await idle(m)
    expect(m.hasDiscountCode(SPONSOR)).toBe(false)
    expect(order).not.toContain('ApplyDiscount(campaign 5)')
  })

  it('the campaign\'s reference changes after a ×: the codes the shopper kept stay — nothing is swapped', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    campaign.ref = 'ref-b'
    order = []
    m.ensureDiscountCodes()
    await m.settleDiscountCode(SPONSOR)
    await idle(m)
    expect(order).not.toContain('DeleteAppliedDiscount(cart)')
    expect(order).not.toContain('ApplyDiscount(campaign 5)')
    expect(server.codes.map((c) => c.ref)).toEqual(['12'])
    const cart = m.getCart(SPONSOR)!
    expect(cart.appliedCodes?.map((c) => c.ref)).toEqual(['12'])
    expect(cart.shippingDiscounts).toEqual([expect.objectContaining({ source: 'CODE', amount: 59 })])
  })

  it('…while a × on another brand leaves this brand following its campaign\'s new reference', async () => {
    const m = await cartWithTheSet()
    m.addManual({ productId: SCARF.product_id, sponsorId: OTHER, brand: 'Annet', name: 'Skjerf', unitPrice: 300, currency: 'NOK', imageUrl: '' })
    await idleFor(m, OTHER)
    await idle(m)
    await m.removeAppliedCode(OTHER, '21')
    await idleFor(m, OTHER)
    campaign.ref = 'ref-b'
    order = []
    m.ensureDiscountCodes()
    await m.settleDiscountCode(SPONSOR)
    await idle(m)
    // This brand's code is swapped for the new one, as always; the other brand's kept code stays.
    expect(order).toContain('DeleteAppliedDiscount(cart)')
    expect(order).toContain('ApplyDiscount(campaign 5)')
    expect(other.codes.map((c) => c.ref)).toEqual(['22'])
  })

  it('a campaign that gives no code any more after a ×: what the shopper kept goes with it, as before', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    campaign.ref = null
    order = []
    m.ensureDiscountCodes()
    await m.settleDiscountCode(SPONSOR)
    await idle(m)
    expect(order).toContain('DeleteAppliedDiscount(cart)')
    expect(server.codes).toEqual([])
  })

  it('a × on one brand stops only that brand\'s codes: another brand\'s campaign code still goes on this page load', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    order = []
    m.addManual({ productId: SCARF.product_id, sponsorId: OTHER, brand: 'Annet', name: 'Skjerf', unitPrice: 300, currency: 'NOK', imageUrl: '' })
    await idleFor(m, OTHER)
    await idle(m)
    expect(order).toContain('ApplyDiscount(campaign 5, other brand)')
    expect(m.getCart(OTHER)?.appliedCodes?.map((c) => c.ref)).toEqual(['21', '22'])
    // The brand the shopper took one off still gets none by itself.
    expect(order).not.toContain('ApplyDiscount(campaign 5)')
  })

  it('the switch is set only once the code came off: a refused × leaves the brand following its campaign', async () => {
    const m = await cartWithTheSet()
    gql.deleteAppliedCode.mockImplementationOnce(async () => ({ executed: false, message: 'nope' }))
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    // The set went away by other means, and the campaign gives another code now: it goes on by itself.
    server.codes = []
    server.campaign = null
    campaign.ref = 'ref-b'
    await m.refreshFromServer(SPONSOR)
    order = []
    m.ensureDiscountCodes()
    await m.settleDiscountCode(SPONSOR)
    await idle(m)
    expect(order).toContain('ApplyDiscount(campaign 5)')
  })

  it('while the last code comes off, nothing goes on by itself — not even a new code of the campaign the read after it would see', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '12')
    await idle(m)
    const real = gql.deleteAppliedCode.getMockImplementation()!
    gql.deleteAppliedCode.mockImplementationOnce(async (...args: unknown[]) => {
      // The dashboard gives the campaign another code just then.
      campaign.ref = 'ref-b'
      return real(...(args as [string, string]))
    })
    order = []
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    expect(order).not.toContain('ApplyDiscount(campaign 5)')
    expect(m.hasDiscountCode(SPONSOR)).toBe(false)
  })

  it('a code the shopper types for that brand afterwards lifts it: a new cart of the brand gets that code', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    gql.applyDiscount.mockImplementation(async () => (order.push('ApplyDiscount(code)'), { executed: true, message: '' }))
    await m.applyDiscountCode('SOMMER', SPONSOR)
    await idle(m)
    // The brand's cart goes and a new one is born: the typed code goes on it by itself.
    m.clearSponsorCart(SPONSOR)
    server = { lines: [], codes: [], campaign: null }
    order = []
    addJumper(m)
    await idle(m)
    expect(order).toContain('ApplyDiscount(code)')
  })

  it('a typed code Commerce refuses leaves the switch on: a new cart of the brand gets none by itself', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    gql.applyDiscount.mockImplementation(async () => (order.push('ApplyDiscount(code)'), { executed: false, message: 'COUPON_NOT_FOUND' }))
    await m.applyDiscountCode('SOMMER', SPONSOR)
    await idle(m)
    m.clearSponsorCart(SPONSOR)
    server = { lines: [], codes: [], campaign: null }
    order = []
    addJumper(m)
    await idle(m)
    expect(order).not.toContain('ApplyDiscount(code)')
    expect(order).not.toContain('ApplyDiscount(campaign 5)')
  })

  it('Commerce does not take it off (executed false): refused, the cart read again, it is still listed, its gift line stays', async () => {
    const m = await cartWithTheSet()
    gql.deleteAppliedCode.mockImplementationOnce(async () => ({ executed: false, message: 'nope' }))
    order = []
    const result = await m.removeAppliedCode(SPONSOR, '11')
    expect(result).toMatchObject({ removed: false, status: 'refused', message: 'nope' })
    expect(order).toEqual(['GetCart+code', 'GetCart+code'])
    expect(gql.deleteItem).not.toHaveBeenCalled()
    expect(m.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['11', '12'])
    expect(m.getCart(SPONSOR)?.gifts).toEqual([{ productId: GIFT_PRODUCT, added: true }])
  })

  it('it could not be asked (network): failed — the cart read again says it is still there', async () => {
    const m = await cartWithTheSet()
    gql.deleteAppliedCode.mockImplementationOnce(async () => {
      throw new Error('offline')
    })
    order = []
    const result = await m.removeAppliedCode(SPONSOR, '11')
    expect(result).toMatchObject({ removed: false, status: 'failed' })
    expect(order).toEqual(['GetCart+code', 'GetCart+code'])
    expect(m.getCart(SPONSOR)?.appliedCodes).toHaveLength(2)
  })

  it('a ref the cart does not list: nothing is asked — it is not on the cart', async () => {
    const m = await cartWithTheSet()
    const result = await m.removeAppliedCode(SPONSOR, '99')
    expect(result).toMatchObject({ removed: true, status: 'removed' })
    expect(gql.deleteAppliedCode).not.toHaveBeenCalled()
    expect(m.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['11', '12'])
  })

  it('the list this tab remembers is old (another tab took the code off): the cart is read first, nothing is asked, the pill and its line go', async () => {
    const m = await cartWithTheSet()
    // Another tab took the gift code off: the server has it so; this tab still remembers both.
    server.codes = [SHIP_ROW]
    server.lines = server.lines.filter((l) => l.product_id !== GIFT_PRODUCT)
    expect(m.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['11', '12'])
    order = []
    const result = await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    expect(order[0]).toBe('GetCart+code')
    expect(gql.deleteAppliedCode).not.toHaveBeenCalled()
    expect(result).toMatchObject({ removed: true, status: 'removed' })
    expect(m.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['12'])
    expect(m.getCart(SPONSOR)?.items.map((i) => i.productId)).toEqual([146])
  })

  it('the list this tab remembers lacks a ref the server has: the fresh one is acted on', async () => {
    const m = await cartWithTheSet()
    // What storage holds (and every tab shares) says only the free-shipping code; the server has both.
    const cart = m.getCart(SPONSOR)!
    cart.appliedCodes = cart.appliedCodes!.filter((c) => c.ref === '12')
    const result = await m.removeAppliedCode(SPONSOR, '11')
    expect(result).toMatchObject({ removed: true, status: 'removed' })
    expect(gql.deleteAppliedCode).toHaveBeenCalledWith('cart-1', '11', OPTS)
  })

  it('the cart cannot be read first: nothing is asked — failed, the pill stays', async () => {
    const m = await cartWithTheSet()
    gql.getCart.mockImplementationOnce(async () => {
      throw new Error('offline')
    })
    const result = await m.removeAppliedCode(SPONSOR, '11')
    expect(result).toMatchObject({ removed: false, status: 'failed' })
    expect(gql.deleteAppliedCode).not.toHaveBeenCalled()
    expect(gql.deleteCartDiscount).not.toHaveBeenCalled()
    expect(m.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['11', '12'])
  })

  it('the cart, read first, does not list its codes (a gateway that cannot): nothing is asked — never the whole discount', async () => {
    const m = await cartWithTheSet()
    server.cannotList = true
    const result = await m.removeAppliedCode(SPONSOR, '11')
    expect(result).toMatchObject({ removed: false, status: 'refused' })
    expect(gql.deleteAppliedCode).not.toHaveBeenCalled()
    expect(gql.deleteCartDiscount).not.toHaveBeenCalled()
  })

  it('while it comes off the cart says a removal is in flight, with no code shown', async () => {
    const m = await cartWithTheSet()
    let answer!: (v: { executed: boolean; message: string }) => void
    gql.deleteAppliedCode.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    const removal = m.removeAppliedCode(SPONSOR, '11')
    await vi.waitFor(() => expect(gql.deleteAppliedCode).toHaveBeenCalled())
    expect(m.discountBusy(SPONSOR)).toEqual({ kind: 'removing', code: '', sponsorId: SPONSOR, asked: true })
    server.codes = [SHIP_ROW]
    server.lines = server.lines.filter((l) => l.product_id !== GIFT_PRODUCT)
    answer({ executed: true, message: '' })
    await removal
    await idle(m)
    expect(m.discountBusy()).toBeUndefined()
  })
})

describe('a code the shopper took off stays off — on a later page load too (Angelo, 2026-12-11)', () => {
  /** What the cart keeps, as the next page load finds it. */
  const stored = () => JSON.parse(localStorage.getItem(cartStorageKey(''))!)[SPONSOR]
  /** The next page load: a new manager over what the last one kept, settled. */
  async function reload(): Promise<CartManager> {
    const next = new CartManager('', hooks)
    next.ensureDiscountCodes()
    await next.refreshFromServer(SPONSOR)
    await next.settleDiscountCode(SPONSOR)
    await idle(next)
    return next
  }
  /** The campaign's set as the dashboard has it now: Commerce puts these on, every one. */
  function theSetIs(rows: Array<typeof GIFT_ROW | typeof SHIP_ROW>) {
    gql.applyCampaignDiscount.mockImplementation(async (cartId: string, campaignId: number) => {
      order.push(`ApplyDiscount(campaign ${campaignId})`)
      serverOf(cartId).campaign = campaignId
      serverOf(cartId).codes = rows.map((row) => ({ ...row }))
      const gifts = rows.flatMap((row) => row.gift_product_ids.map((id) => ({ product_id: id, variant_id: null, quantity: 1 })))
      return { executed: true, message: '', gifts }
    })
  }
  /** A third code of the set, added in the dashboard: 50 kr off. */
  const NEW_ROW = { ref: '13', source: 'CAMPAIGN', code: null, campaign_id: 5, amount: 50, gift_product_ids: [], free_shipping: false }

  it('a ×: its ref is kept with the cart, for that backend cart', async () => {
    const m = await cartWithTheSet()
    await m.removeAppliedCode(SPONSOR, '11')
    await idle(m)
    expect(stored().removedCodes).toEqual({ cartId: 'cart-1', refs: ['11'] })
    await m.removeAppliedCode(SPONSOR, '12')
    await idle(m)
    expect(stored().removedCodes).toEqual({ cartId: 'cart-1', refs: ['11', '12'] })
  })

  it('remove → reload, the set put on again (its reference changed): the code taken off comes straight off by its ref, its gift not put in; the other code stays', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    campaign.ref = 'ref-b'
    order = []

    const next = await reload()
    // The campaign's new reference is followed: off with the old, on with the new — the whole set.
    expect(order).toContain('DeleteAppliedDiscount(cart)')
    expect(order).toContain('ApplyDiscount(campaign 5)')
    // …and the one the shopper took off comes straight back off, before its gift goes in.
    expect(order).toContain('DeleteAppliedDiscount(ref 11)')
    expect(order).not.toContain('DeleteAppliedDiscount(ref 12)')
    expect(order).not.toContain('AddItem(gift)')
    expect(server.codes.map((c) => c.ref)).toEqual(['12'])
    const cart = next.getCart(SPONSOR)!
    expect(cart.appliedCodes?.map((c) => c.ref)).toEqual(['12'])
    expect(cart.shippingDiscounts).toEqual([expect.objectContaining({ source: 'CODE', amount: 59 })])
    expect(cart.items.map((i) => i.productId)).toEqual([146])
    expect(cart.gifts).toEqual([{ productId: GIFT_PRODUCT, declined: true }])
    expect(cart.removedCodes).toEqual({ cartId: 'cart-1', refs: ['11'] })
  })

  it('every code off → reload: the set goes on once, both come straight off, no gift — and it is not put on again that page load', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    await first.removeAppliedCode(SPONSOR, '12')
    await idle(first)
    order = []

    const next = await reload()
    next.ensureDiscountCodes()
    await next.settleDiscountCode(SPONSOR)
    await idle(next)
    expect(order.filter((call) => call === 'ApplyDiscount(campaign 5)')).toHaveLength(1)
    expect(order).toContain('DeleteAppliedDiscount(ref 11)')
    expect(order).toContain('DeleteAppliedDiscount(ref 12)')
    expect(order).not.toContain('AddItem(gift)')
    expect(server.codes).toEqual([])
    expect(next.hasDiscountCode(SPONSOR)).toBe(false)
    expect(next.getCart(SPONSOR)?.items.map((i) => i.productId)).toEqual([146])
  })

  it('a new code in the set goes on: the ones taken off come straight off, the new one stays', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    await first.removeAppliedCode(SPONSOR, '12')
    await idle(first)
    theSetIs([GIFT_ROW, SHIP_ROW, NEW_ROW])
    order = []

    const next = await reload()
    expect(order).toContain('ApplyDiscount(campaign 5)')
    expect(order).not.toContain('DeleteAppliedDiscount(ref 13)')
    expect(server.codes.map((c) => c.ref)).toEqual(['13'])
    expect(next.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['13'])
    expect(order).not.toContain('AddItem(gift)')
  })

  it('a gift that a code still on the cart also gives goes in', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    await first.removeAppliedCode(SPONSOR, '12')
    await idle(first)
    // The new code gives the same product away.
    theSetIs([GIFT_ROW, SHIP_ROW, { ...NEW_ROW, gift_product_ids: [GIFT_PRODUCT as never] }])
    order = []

    const next = await reload()
    expect(server.codes.map((c) => c.ref)).toEqual(['13'])
    expect(order).toContain('AddItem(gift)')
    expect(next.getCart(SPONSOR)?.items.map((i) => i.productId)).toEqual([146, GIFT_PRODUCT])
  })

  it('a cart emptied (the server says no lines): what was taken off is forgotten — the next load puts the whole set on, gift included', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    // Emptied elsewhere (another tab, the shop): no lines, no codes.
    server.lines = []
    server.codes = []
    server.campaign = null
    await first.refreshFromServer(SPONSOR)
    await idle(first)
    expect(first.getCart(SPONSOR)?.items).toEqual([])
    expect(first.getCart(SPONSOR)).not.toHaveProperty('removedCodes')
    expect(stored()).not.toHaveProperty('removedCodes')
    order = []

    // The next load, on the same backend cart: the shopper adds again.
    const next = new CartManager('', hooks)
    next.ensureDiscountCodes()
    addJumper(next)
    await idle(next)
    expect(order).toContain('ApplyDiscount(campaign 5)')
    expect(order).not.toContain('DeleteAppliedDiscount(ref 11)')
    expect(server.codes.map((c) => c.ref)).toEqual(['11', '12'])
    expect(order).toContain('AddItem(gift)')
  })

  it('a cart the shopper empties goes with what it kept: a new cart on the next load gets the whole set', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    first.removeItem('srv-1', SPONSOR)
    await idle(first)
    expect(first.getCart(SPONSOR)).toBeUndefined()
    expect(localStorage.getItem(cartStorageKey(''))).not.toContain('removedCodes')
    server = { lines: [], codes: [], campaign: null }
    order = []

    const next = new CartManager('', hooks)
    next.ensureDiscountCodes()
    addJumper(next)
    await idle(next)
    expect(order).toContain('ApplyDiscount(campaign 5)')
    expect(order).not.toContain('DeleteAppliedDiscount(ref 11)')
    expect(next.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['11', '12'])
    expect(order).toContain('AddItem(gift)')
  })

  it('a new backend cart (its channel went away): what was taken off was off the old one — the set goes on whole, gift included', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    order = []

    // The next load finds the cart's channel gone: a new backend cart with the same lines.
    gql.getCartGraphQLOptions.mockResolvedValueOnce({ sponsorResolved: true, channelMissing: true })
    gql.createCart.mockImplementationOnce(async () => {
      order.push('CreateCart')
      server = { lines: [], codes: [], campaign: null }
      return { cart_id: 'cart-3', line_items: [] }
    })
    const next = await reload()
    expect(order).toContain('CreateCart')
    expect(next.getCart(SPONSOR)?.cartId).toBe('cart-3')
    expect(order).toContain('ApplyDiscount(campaign 5)')
    expect(order).not.toContain('DeleteAppliedDiscount(ref 11)')
    expect(next.getCart(SPONSOR)?.appliedCodes?.map((c) => c.ref)).toEqual(['11', '12'])
    expect(order).toContain('AddItem(gift)')
    expect(next.getCart(SPONSOR)).not.toHaveProperty('removedCodes')
  })

  it('what was kept for another backend cart is not acted on', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    await first.removeAppliedCode(SPONSOR, '12')
    await idle(first)
    const kept = JSON.parse(localStorage.getItem(cartStorageKey(''))!)
    kept[SPONSOR].removedCodes.cartId = 'cart-0'
    localStorage.setItem(cartStorageKey(''), JSON.stringify(kept))
    order = []

    await reload()
    expect(order).toContain('ApplyDiscount(campaign 5)')
    expect(order).not.toContain('DeleteAppliedDiscount(ref 11)')
    expect(server.codes.map((c) => c.ref)).toEqual(['11', '12'])
  })

  it('a removal without a ref (every code at once): every ref the cart listed is kept, and none comes back on the next load', async () => {
    const first = await cartWithTheSet()
    await first.removeDiscountCode(SPONSOR)
    await idle(first)
    expect(stored().removedCodes).toEqual({ cartId: 'cart-1', refs: ['11', '12'] })
    order = []

    const next = await reload()
    expect(order).toContain('ApplyDiscount(campaign 5)')
    expect(order).toContain('DeleteAppliedDiscount(ref 11)')
    expect(order).toContain('DeleteAppliedDiscount(ref 12)')
    expect(order).not.toContain('AddItem(gift)')
    expect(server.codes).toEqual([])
    expect(next.hasDiscountCode(SPONSOR)).toBe(false)
  })

  it('«Fjern» on a gateway that does not list the codes: the campaign\'s code does not go on that cart by itself again — a new reference of it does', async () => {
    gatewayHasCodes = false
    const first = await cartWithTheSet()
    await first.removeDiscountCode(SPONSOR)
    await idle(first)
    expect(stored().removedCodes).toEqual({ cartId: 'cart-1', refs: [], campaignRefs: ['ref-a'] })
    order = []

    const next = await reload()
    expect(order).not.toContain('ApplyDiscount(campaign 5)')
    expect(next.hasDiscountCode(SPONSOR)).toBe(false)

    campaign.ref = 'ref-b'
    order = []
    await reload()
    expect(order).toContain('ApplyDiscount(campaign 5)')
  })

  it('«Fjern» of the page\'s own code on such a gateway: it does not go on that cart by itself again', async () => {
    gatewayHasCodes = false
    campaign.ref = null
    Configuration.reset()
    Configuration.init({ apiKey: 'surface-key', discountCode: 'SOMMER' })
    // The code on the server cart, by its text (a gateway of one code per cart).
    let onCart: string | null = null
    gql.applyDiscount.mockImplementation(async (_cartId: string, code: string) => {
      order.push('ApplyDiscount(code)')
      onCart = code
      return { executed: true, message: '' }
    })
    gql.deleteAppliedDiscount.mockImplementation(async () => {
      order.push('DeleteAppliedDiscount(code)')
      onCart = null
      return { executed: true, message: '' }
    })
    gql.getCart.mockImplementation(async (cartId: string, _o: unknown, extra?: { discountCode?: boolean; shippingDiscounts?: boolean }) => {
      order.push(extra?.discountCode ? 'GetCart+code' : 'GetCart')
      return { ...cartAnswer(cartId, extra), ...(extra?.discountCode ? { discount_code: onCart, discount_source: onCart ? 'CODE' : null } : {}) }
    })
    const first = new CartManager('', hooks)
    addJumper(first)
    await idle(first)
    expect(order).toContain('ApplyDiscount(code)')
    await first.removeDiscountCode(SPONSOR)
    await idle(first)
    expect(stored().removedCodes).toEqual({ cartId: 'cart-1', refs: [], codes: ['SOMMER'] })
    order = []

    await reload()
    expect(order).not.toContain('ApplyDiscount(code)')
  })

  it('a code the shopper types goes on, even one they took off before', async () => {
    const first = await cartWithTheSet()
    await first.removeAppliedCode(SPONSOR, '11')
    await idle(first)
    const next = new CartManager('', hooks)
    await next.refreshFromServer(SPONSOR)
    await idle(next)
    gql.applyDiscount.mockImplementation(async () => {
      order.push('ApplyDiscount(code)')
      server.codes = [...server.codes, { ...GIFT_ROW }]
      return { executed: true, message: '', gifts: [{ product_id: GIFT_PRODUCT, variant_id: null, quantity: 1 }] }
    })
    order = []
    const result = await next.applyDiscountCode('GAVE', SPONSOR)
    await idle(next)
    expect(result.status).toBe('applied')
    expect(order).toContain('ApplyDiscount(code)')
    expect(order).not.toContain('DeleteAppliedDiscount(ref 11)')
    expect(server.codes.map((c) => c.ref)).toEqual(['12', '11'])
  })
})
