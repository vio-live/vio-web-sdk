// @vitest-environment jsdom
/**
 * What comes into the open checkout comes in softly, as in the cart (Angelo,
 * 2026-12-11: «cualquier cosa que entre en el checkout entre con un fade in»):
 * the gift's line and the discount row of the summary, and an error, open to
 * their height and fade in. A checkout that opens with everything in it is
 * drawn as it is. The piece itself: ../soft-entrance.dom.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioCheckout } from './vio-checkout.js'
import { ENTRANCE_SETTLE_MS } from '../soft-entrance.js'

const SPONSOR = 5
const manager = Vio.checkout as any
const RATE = { id: 'p', supplierId: '9', name: 'Posten', method: 'Posten', price: 4900, priceMajor: 49, currency: 'NOK' }
const CREAM = { id: 'c', productId: 100, name: 'Krem', brand: 'Faves', quantity: 1, unitPrice: 349, currency: 'NOK' }
const MASK = { id: 'm', productId: 421306, name: 'Face mask', brand: 'Faves', quantity: 1, unitPrice: 52, discount: 52, currency: 'NOK' }

type Asked = { el: Element; frames: Keyframe[] }
let asked: Asked[] = []
let items: any[]
let state: Record<string, unknown>
let code: string | undefined

const opened = (one: Asked) => 'height' in one.frames[0]!
const of = (selector: string) => asked.filter((one) => one.el.matches(selector))
const past = (ms: number) => new Promise((r) => setTimeout(r, ms))

beforeEach(() => {
  asked = []
  items = [CREAM]
  state = { subtotal: 349, discount: 0 }
  code = undefined
  vi.spyOn(manager, 'getOrderReference').mockResolvedValue({ orderNumber: 1, buyerRef: null })
  vi.spyOn(manager, 'getOrderNumber').mockResolvedValue(null)
  const proto = VioCheckout.prototype as any
  for (const m of ['refreshApplePay', 'refreshKlarna']) vi.spyOn(proto, m).mockResolvedValue(undefined)
  vi.spyOn(proto, 'loadAvailableShippings').mockImplementation(async function (this: any) {
    this.availableShippingsList = [RATE]
    this.selectedShipping = RATE.id
    this.shippingsReadyFor = this.embedSession()
  })
  vi.spyOn(manager, 'items', 'get').mockImplementation(() => items)
  vi.spyOn(manager, 'resumeKlarnaReturn').mockResolvedValue(undefined)
  vi.spyOn(manager, 'getAvailablePaymentMethods').mockResolvedValue([{ name: 'Vipps' }])
  vi.spyOn(manager, 'getVippsExpressEnabled').mockResolvedValue(false)
  vi.spyOn(Vio.cart, 'getAllCarts').mockReturnValue(new Map([[SPONSOR, {} as any]]))
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio.cart, 'discountCodeForSponsor').mockImplementation(() => code)
  vi.spyOn(manager, 'open').mockImplementation((...args: unknown[]) => {
    manager.state = { sponsorId: args[0], session: 1, currency: 'NOK', ...state }
    manager.emit()
    return manager.state
  })
  ;(Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, frames: Keyframe[]) {
    asked.push({ el: this, frames })
    return {} as Animation
  }
  // jsdom draws nothing: every element is given a height, so a row has one to open to.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 40, width: 300, top: 0, left: 0, right: 300, bottom: 40, x: 0, y: 0, toJSON() {} } as DOMRect)
  window.history.replaceState({}, '', '/')
})

afterEach(() => {
  unmountAll()
  document.querySelectorAll('.vio-redirect-overlay').forEach((n) => n.remove())
  manager.state = null
  delete (Element.prototype as unknown as { animate?: unknown }).animate
  window.history.replaceState({}, '', '/')
  vi.restoreAllMocks()
})

async function cycles(el: HTMLElement, n = 6) {
  for (let i = 0; i < n; i++) await settle(el)
}

async function openCheckout() {
  const el = await mount<HTMLElement & Record<string, any>>('vio-checkout')
  manager.open(SPONSOR)
  el.show()
  await cycles(el)
  return el
}

/** The server's answer to a code that gives a gift: the gift's line, and what the code takes off. */
function giftArrives() {
  code = 'gratis_face_mask'
  items = [CREAM, MASK]
  manager.state = { ...manager.state, subtotal: 401, discount: 52 }
  manager.emit()
}

describe('what comes into the open checkout comes in softly', () => {
  it('the gift arrives: its line and the discount row of the summary open to their height and fade in', async () => {
    const el = await openCheckout()
    await past(ENTRANCE_SETTLE_MS + 20)
    const before = el.shadowRoot!.querySelectorAll('.order-summary .order-line').length
    asked = []
    giftArrives()
    await cycles(el)
    const lines = [...el.shadowRoot!.querySelectorAll('.order-summary .order-line')]
    expect(lines).toHaveLength(before + 1)
    // The new line, not the one that was there.
    expect(of('.order-line').map((one) => [one.el === lines.at(-1), opened(one)])).toEqual([[true, true]])
    const discount = of('.order-row.discount')
    expect(discount.map(opened)).toEqual([true])
    expect(discount[0]!.frames[0]).toMatchObject({ height: '0px', opacity: 0 })
    // «Totalt» was there: it only moves with what opens over it.
    expect(of('.order-row.total')).toHaveLength(0)
  })

  it('an error over the ways to pay opens to its height', async () => {
    const el = await openCheckout()
    await past(ENTRANCE_SETTLE_MS + 20)
    asked = []
    el.paymentError = 'Betalingen gikk ikke gjennom.'
    await cycles(el)
    expect(of('.payment-error').map(opened)).toEqual([true])
  })

  it('a checkout that opens with everything in it is drawn as it is', async () => {
    code = 'gratis_face_mask'
    items = [CREAM, MASK]
    state = { subtotal: 401, discount: 52 }
    const el = await openCheckout()
    expect(el.shadowRoot!.querySelector('.order-row.discount')).not.toBeNull()
    expect(asked).toHaveLength(0)
  })

  it('the shipping options are a block of their own, so they come in as one', async () => {
    const el = await openCheckout()
    manager.state = { ...manager.state, paymentMethod: 'stripe' }
    manager.emit()
    await cycles(el)
    const block = el.shadowRoot!.querySelector('.ship-block')
    expect(block).not.toBeNull()
    expect(block!.querySelector('.ship-select .ship-opt')).not.toBeNull()
  })
})
