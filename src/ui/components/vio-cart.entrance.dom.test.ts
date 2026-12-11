// @vitest-environment jsdom
/**
 * What comes into the open cart comes in softly (Angelo, 2026-12-11: «que la
 * carga de los cupones o el producto gratis que se agrega al carrito […]
 * entre con un fade in, porque ahora como que salta»): the gift's line,
 * «Dine rabatter» and the discount row open to their height and fade in; a
 * pill beside the others and a line's new price only fade in. What was there
 * stays as it is, and a cart that opens with everything in it is not animated.
 * The piece itself: ../soft-entrance.dom.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { ENTRANCE_SETTLE_MS } from '../soft-entrance.js'

const SPONSOR = 5
const DRESS = { id: 'd', productId: 100, sponsorId: SPONSOR, brand: 'Merke', name: 'Kjole', quantity: 1, unitPrice: 1199, currency: 'NOK', imageUrl: '' }
const GIFT = { id: 'g', productId: 42, sponsorId: SPONSOR, brand: 'Merke', name: 'Veske', quantity: 1, unitPrice: 179, discount: 179, currency: 'NOK', imageUrl: '' }
const MONEY_CODE = { ref: '7', source: 'CAMPAIGN', campaignId: 5, amount: 120, giftProductIds: [], freeShipping: false }
const GIFT_CODE = { ref: '11', source: 'CAMPAIGN', campaignId: 5, amount: 179, giftProductIds: [42], freeShipping: false }

type CartEl = HTMLElement & Record<string, any>
type Asked = { el: Element; frames: Keyframe[] }
let asked: Asked[] = []

function put(el: CartEl, items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) {
  el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items, ...extra }]])
  el.itemCount = items.reduce((n, i) => n + Number(i.quantity), 0)
  el.availableMethods = ['Vipps']
}
/** The answer the server brings a moment later: Lit draws it, and the watcher hears of it. */
async function arrives(el: CartEl) {
  await settle(el)
  await settle(el)
}
const opened = (one: Asked) => 'height' in one.frames[0]!
const of = (selector: string) => asked.filter((one) => one.el.matches(selector))

beforeEach(() => {
  asked = []
  vi.spyOn(Vio.checkout, 'getAvailablePaymentMethods').mockResolvedValue([{ name: 'Vipps' }] as any)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio.cart, 'waitForCartMutations').mockResolvedValue(undefined as any)
  ;(Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, frames: Keyframe[]) {
    asked.push({ el: this, frames })
    return {} as Animation
  }
  // jsdom draws nothing: every element is given a height, so a row has one to open to.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 40, width: 300, top: 0, left: 0, right: 300, bottom: 40, x: 0, y: 0, toJSON() {} } as DOMRect)
})

afterEach(() => {
  unmountAll()
  delete (Element.prototype as unknown as { animate?: unknown }).animate
  vi.restoreAllMocks()
})

async function openCart(items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): Promise<CartEl> {
  const el = await mount<CartEl>('vio-cart')
  put(el, items, extra)
  el.open = true
  await settle(el)
  return el
}
const past = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('what comes into the open cart comes in softly', () => {
  it('the codes arrive: «Dine rabatter» and the discount row open to their height, the line’s new price fades in', async () => {
    const el = await openCart([DRESS])
    await past(ENTRANCE_SETTLE_MS + 20)
    put(el, [{ ...DRESS, discount: 120 }], { discountSource: 'CAMPAIGN', discountCampaignId: 5, appliedCodes: [MONEY_CODE] })
    await arrives(el)
    expect(of('.discount-list').map(opened)).toEqual([true])
    expect(of('.discount-row').map(opened)).toEqual([true])
    expect(of('.net-price').map(opened)).toEqual([false])
    // Its pill came with the list: the list brings it.
    expect(of('.discount-pill')).toHaveLength(0)
    // What was there is not touched: the line, «Sum», the button to pay.
    expect(of('.item')).toHaveLength(0)
    expect(of('.subtotal-row')).toHaveLength(0)
    expect(of('.vipps-btn, .vipps-btn-official')).toHaveLength(0)
  })

  it('the gift arrives: its line opens to its height, its pill fades in beside the one that was there', async () => {
    const el = await openCart([{ ...DRESS, discount: 120 }], { discountSource: 'CAMPAIGN', discountCampaignId: 5, appliedCodes: [MONEY_CODE] })
    await past(ENTRANCE_SETTLE_MS + 20)
    put(el, [{ ...DRESS, discount: 120 }, GIFT], { discountSource: 'CAMPAIGN', discountCampaignId: 5, appliedCodes: [MONEY_CODE, GIFT_CODE] })
    await arrives(el)
    const gift = of('.item.is-gift')
    expect(gift.map(opened)).toEqual([true])
    expect(gift[0]!.frames[0]).toMatchObject({ height: '0px', opacity: 0 })
    expect(gift[0]!.frames[1]).toMatchObject({ opacity: 1 })
    expect(of('.discount-pill').map(opened)).toEqual([false])
    // «Dine rabatter» was there: it does not open again.
    expect(of('.discount-list')).toHaveLength(0)
  })

  it('a cart that opens with everything in it is drawn as it is: the sheet has its own way in', async () => {
    const el = await openCart([{ ...DRESS, discount: 120 }, GIFT], { discountSource: 'CAMPAIGN', discountCampaignId: 5, appliedCodes: [MONEY_CODE, GIFT_CODE] })
    await arrives(el)
    expect(el.shadowRoot!.querySelector('.item.is-gift')).not.toBeNull()
    expect(asked).toHaveLength(0)
  })

  it('closed, nothing is watched; opened again, the first paint counts again', async () => {
    const el = await openCart([DRESS])
    await past(ENTRANCE_SETTLE_MS + 20)
    el.open = false
    await settle(el)
    put(el, [DRESS, GIFT], { appliedCodes: [GIFT_CODE] })
    await arrives(el)
    expect(asked).toHaveLength(0)
    el.open = true
    await arrives(el)
    expect(asked).toHaveLength(0)
  })
})
