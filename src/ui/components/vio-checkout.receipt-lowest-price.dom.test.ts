// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioCheckout } from './vio-checkout.js'

/**
 * The «Takk!» after a Vipps return, two things (prod, 2026-12-09):
 *
 * - the shipping that was paid. With Vipps Express the delivery is chosen in
 *   the Vipps app; right after the payment a read of the checkout can still
 *   answer the cart as it was before it, with the delivery that was
 *   preselected (Posten, free) — the receipt said that one, while Vipps
 *   charged the one chosen (Helthjem, 39 kr). It is read again a few seconds
 *   later, and what that read says is what the receipt shows;
 * - a brand that shows its lowest price of the last 30 days: the receipt as
 *   its cart (lowest-price-cart.ts) — the lowest prices struck through,
 *   «Varer» and «Rabatt», no «Kampanje» row taken off lines already net.
 */

const SPONSOR = 1340
const CHECKOUT = '0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const manager = Vio.checkout as any

const POSTEN = { id: 'posten', name: 'Posten', price: { amount: 23.2, amount_incl_taxes: 29, currency_code: 'NOK' } }
const HELTHJEM = { id: 'helthjem', name: 'Helthjem', price: { amount: 31.2, amount_incl_taxes: 39, currency_code: 'NOK' } }

const line = (id: string, productId: number, title: string, unit: number, compareAt: number, discount: number, shipping: object) => ({
  id,
  product_id: productId,
  variant_id: productId * 10,
  brand: 'B',
  title,
  variant_title: 'S',
  quantity: 1,
  image: [],
  price: { amount: unit * 0.8, amount_incl_taxes: unit, compare_at_incl_taxes: compareAt, discount, promotion_id: 'p1', currency_code: 'NOK' },
  shipping,
})

/** The paid checkout: with the delivery preselected before Vipps (a read too early), or the one paid. */
function paidCheckout(paid: boolean) {
  const shipping = paid ? HELTHJEM : POSTEN
  return {
    id: CHECKOUT,
    status: 'SUCCESS',
    cart: {
      cart_id: 'cart-1',
      currency: 'NOK',
      line_items: [line('li-1', 1, 'Mini Dress', 684, 979, 171, shipping), line('li-2', 2, 'Dress', 1299, 1999, 324.75, shipping)],
    },
    promotions: [{ id: 'p1', title: 'PROMO25', percentage: 25, saving: 495.75 }],
    shipping_discounts: paid ? [] : [{ source: 'CAMPAIGN', amount: 29, currency: 'NOK' }],
    totals: paid
      ? { currency_code: 'NOK', subtotal: 1983, shipping: 39, shipping_discount: 0, discounts: 495.75, promotion_discounts: 495.75, total: 1526.25 }
      : { currency_code: 'NOK', subtotal: 1983, shipping: 29, shipping_discount: 29, discounts: 495.75, promotion_discounts: 495.75, total: 1487.25 },
  }
}

const delays = (VioCheckout as any).RECEIPT_REREAD_DELAYS_MS

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }) as unknown as Response))
  Vio.init({ apiKey: 'test-key', environment: 'production' } as any)
  const proto = VioCheckout.prototype as any
  for (const m of ['loadAvailablePaymentMethods', 'loadAvailableShippings', 'refreshApplePay', 'refreshKlarna', 'prefillFormFromCheckout']) {
    vi.spyOn(proto, m).mockResolvedValue(undefined)
  }
  vi.spyOn(manager, 'resumeKlarnaReturn').mockResolvedValue(undefined)
  vi.spyOn(manager, 'getOrderReference').mockResolvedValue(null)
  vi.spyOn(manager, 'getOrderNumber').mockResolvedValue(4512)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio, 'priceDisplay').mockReturnValue(null)
  ;(VioCheckout as any).RECEIPT_REREAD_DELAYS_MS = [0, 0]
})

afterEach(() => {
  unmountAll()
  manager.state = null
  window.history.replaceState({}, '', '/')
  ;(VioCheckout as any).RECEIPT_REREAD_DELAYS_MS = delays
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function backFromVipps() {
  window.history.replaceState({}, '', `/?vio_payment=success&vio_method=vipps&vio_sponsor=${SPONSOR}&checkout_id=${CHECKOUT}`)
  vi.spyOn(manager, 'getVippsStatus').mockResolvedValue({ state: 'AUTHORIZED', duplicate_of: null })
  const el = await mount<HTMLElement & Record<string, any>>('vio-checkout')
  for (let i = 0; i < 12; i++) await settle(el)
  return el
}

const rows = (el: HTMLElement) =>
  [...(el.shadowRoot?.querySelectorAll<HTMLElement>('.confirm-summary .order-row') ?? [])].map((r) => (r.textContent ?? '').replace(/\s+/g, ' ').trim())
const struck = (el: HTMLElement) =>
  [...(el.shadowRoot?.querySelectorAll<HTMLElement>('.confirm-line-price s') ?? [])].map((s) => (s.textContent ?? '').trim())

describe('the shipping that was paid', () => {
  it('a first read with the delivery preselected before Vipps: the receipt ends with the one paid, and its total', async () => {
    const read = vi.spyOn(manager, 'getCheckout').mockResolvedValueOnce(paidCheckout(false)).mockResolvedValue(paidCheckout(true))
    const el = await backFromVipps()
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(rows(el).find((r) => r.startsWith('Frakt'))).toMatch(/^Frakt – Helthjem 39\s?Kr$/)
    expect(rows(el).find((r) => r.startsWith('Totalt'))).toMatch(/^Totalt\s*1\s?526,25\s?Kr$/)
  })

  it('reads that agree change nothing', async () => {
    vi.spyOn(manager, 'getCheckout').mockResolvedValue(paidCheckout(true))
    const el = await backFromVipps()
    expect(rows(el).find((r) => r.startsWith('Frakt'))).toMatch(/^Frakt – Helthjem 39\s?Kr$/)
    expect(rows(el).find((r) => r.startsWith('Totalt'))).toMatch(/^Totalt\s*1\s?526,25\s?Kr$/)
  })
})

describe('a brand that shows its lowest price of the last 30 days', () => {
  it('the lowest prices struck through, «Varer» and «Rabatt», no «Kampanje» row', async () => {
    vi.mocked(Vio.priceDisplay).mockReturnValue({ showLowest: true, saveType: 'percent', infoNote: false } as any)
    vi.spyOn(Vio, 'channelProducts').mockReturnValue([{ id: 1, lowest_price: 779 } as any, { id: 2, lowest_price: 1399 } as any])
    vi.spyOn(manager, 'getCheckout').mockResolvedValue(paidCheckout(true))
    const el = await backFromVipps()
    expect(struck(el)).toEqual(['779 Kr', '1 399 Kr'])
    const all = rows(el)
    expect(all.some((r) => /^Varer\s*2\s?178\s?Kr$/.test(r))).toBe(true)
    expect(all.some((r) => /^Rabatt\s*−691\s?Kr$/.test(r))).toBe(true)
    expect(all.some((r) => r.startsWith('Kampanje'))).toBe(false)
    expect(all.find((r) => r.startsWith('Totalt'))).toMatch(/1\s?526,25\s?Kr$/)
  })

  it('any other brand: the receipt as always', async () => {
    vi.spyOn(manager, 'getCheckout').mockResolvedValue(paidCheckout(true))
    const el = await backFromVipps()
    expect(struck(el)).toEqual(['979 Kr', '1 999 Kr'])
    expect(rows(el).some((r) => r.startsWith('Varer'))).toBe(false)
  })
})
