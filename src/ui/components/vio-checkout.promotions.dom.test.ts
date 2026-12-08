// @vitest-environment jsdom
/**
 * The checkout and the brand's automatic promotion (ADR-0044): the summary's
 * «Kampanje (TITTEL)» row and what the cart still lacks to unlock it; the
 * promotion's note under the ways to pay, never «Fjern»; and a payment
 * refused for the way to pay says the promotion's sentence.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioCheckout } from './vio-checkout.js'
import { DISCOUNT_TEXT } from '../discount-texts.js'

const SPONSOR = 1323
const manager = Vio.checkout as any
const RATE = { id: 'p', supplierId: '9', name: 'Posten', method: 'Posten', price: 4900, priceMajor: 49, currency: 'NOK' }
const DRESS = { id: 'a', productId: 422163, name: 'Hedvig Mini Dress', brand: 'Villoid', quantity: 1, unitPrice: 1199, discount: 299.75, promotionId: 'p', currency: 'NOK' }
const TOP = { id: 'b', productId: 422164, name: 'Top', brand: 'Villoid', quantity: 1, unitPrice: 599, discount: 149.75, promotionId: 'p', currency: 'NOK' }
const APPLIED = [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 449.5, currency: 'NOK' }]

let cart: Record<string, unknown>

beforeEach(() => {
  cart = { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS, TOP], promotions: APPLIED }
  vi.spyOn(manager, 'getOrderReference').mockResolvedValue({ orderNumber: 1, buyerRef: null })
  vi.spyOn(manager, 'getOrderNumber').mockResolvedValue(null)
  const proto = VioCheckout.prototype as any
  for (const m of ['refreshApplePay', 'refreshKlarna']) vi.spyOn(proto, m).mockResolvedValue(undefined)
  vi.spyOn(proto, 'loadAvailableShippings').mockImplementation(async function (this: any) {
    this.availableShippingsList = [RATE]
    this.selectedShipping = RATE.id
    this.shippingsReadyFor = this.embedSession()
  })
  vi.spyOn(manager, 'items', 'get').mockImplementation(() => cart.items)
  vi.spyOn(manager, 'resumeKlarnaReturn').mockResolvedValue(undefined)
  vi.spyOn(manager, 'getAvailablePaymentMethods').mockResolvedValue([
    { name: 'Vipps', config: [{ name: 'discounts', value: true }] },
    { name: 'Klarna', config: [{ name: 'discounts', value: false }] },
  ])
  vi.spyOn(manager, 'getVippsExpressEnabled').mockResolvedValue(false)
  vi.spyOn(Vio.cart, 'getAllCarts').mockImplementation(() => new Map([[SPONSOR, cart as any]]))
  vi.spyOn(Vio.cart, 'getCart').mockImplementation(() => cart as any)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio.cart, 'discountCodeForSponsor').mockReturnValue(undefined)
  vi.spyOn(Vio.cart, 'discountSourceForSponsor').mockReturnValue(undefined)
  vi.spyOn(manager, 'open').mockImplementation((...args: unknown[]) => {
    // As the manager works it out: the lines' discounts.
    const discount = (cart.items as Array<{ discount?: number }>).reduce((sum, i) => sum + (i.discount ?? 0), 0)
    const subtotal = (cart.items as Array<{ unitPrice: number; quantity: number }>).reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)
    manager.state = { sponsorId: args[0], session: 1, currency: 'NOK', subtotal, ...(discount > 0 ? { discount } : {}) }
    manager.emit()
    return manager.state
  })
  window.history.replaceState({}, '', '/')
})

afterEach(() => {
  unmountAll()
  manager.state = null
  vi.restoreAllMocks()
})

async function open() {
  const el = await mount<HTMLElement & Record<string, any>>('vio-checkout')
  manager.open(SPONSOR)
  el.show()
  for (let i = 0; i < 6; i++) await settle(el)
  return el
}

const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim()
const rows = (el: HTMLElement) =>
  [...el.shadowRoot!.querySelectorAll('.order-summary .order-row.discount')].map((r) => [...r.querySelectorAll('span')].map((x) => text(x)).join(' '))

describe('the checkout with the brand\'s promotion', () => {
  it('the summary: «Kampanje (PARTY25)» with what it saves', async () => {
    const el = await open()
    expect(rows(el)).toEqual(['Kampanje (PARTY25) −449,50 Kr'])
  })

  it('a hint over the totals: what the cart still lacks', async () => {
    cart = { sponsorId: SPONSOR, currency: 'NOK', items: [{ ...DRESS, discount: undefined, promotionId: undefined }], promotionHints: [
      { id: 'p', title: 'PARTY25', percentage: 25, itemsMissing: 1, amountMissing: 0, potentialSaving: 449.5, currency: 'NOK' },
    ] }
    const el = await open()
    expect(text(el.shadowRoot!.querySelector('.order-summary .promo-pill'))).toBe('PARTY25 · Tilgjengelig')
    expect(text(el.shadowRoot!.querySelector('.order-summary .promo-lead'))).toBe('Legg til én vare til for å låse opp 25 % rabatt.')
    expect(rows(el)).toEqual([])
  })

  it('the ways to pay: Klarna off, the promotion\'s note, no «Fjern»', async () => {
    const el = await open()
    expect(el.shadowRoot!.querySelector('.discount-dead-end')).toBeNull()
    expect(text(el.shadowRoot!.querySelector('.vipps-only-note'))).toBe('Med kampanjerabatt kan du bare betale med Vipps.')
  })

  it('a payment refused for the way to pay: the promotion\'s sentence (Vipps named), never «fjern rabatten»', async () => {
    const el = await open()
    manager.state = { ...manager.state, paymentMethod: 'klarna' }
    el.paymentError = DISCOUNT_TEXT.methodTakesNoDiscount
    await settle(el)
    expect(text(el.shadowRoot!.querySelector('.payment-error'))).toBe(DISCOUNT_TEXT.promotionVippsOnlyPayment)
  })

  it('a payment refused for the market: the countries the brand\'s promotion is for', async () => {
    vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({
      id: SPONSOR,
      name: 'Villoid',
      commerce: { apiKey: 'k', promotions: [{ id: 'p', title: 'PARTY25', percentage: 25, startsAt: '2026-01-01T00:00:00Z', endsAt: null, markets: ['NO'], productIds: [422163] }] },
    } as any)
    const el = await open()
    el.paymentError = DISCOUNT_TEXT.promotionMarketMismatch
    await settle(el)
    expect(text(el.shadowRoot!.querySelector('.payment-error'))).toBe('Kampanjen gjelder bare for levering i Norge.')
  })

  it('free shipping (ADR-0045): the shipping struck through, «Gratis (FRIFRAKT)», and the total without it', async () => {
    cart = { sponsorId: SPONSOR, currency: 'NOK', items: [{ ...DRESS, discount: undefined, promotionId: undefined }], shippingDiscounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency: 'NOK' }] }
    const el = await open()
    const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>('.order-summary .order-row')]
    const frakt = rows.find((r) => text(r).startsWith('Frakt'))!
    expect(text(frakt.querySelector('.shipping-before'))).toBe('49 Kr')
    expect(text(frakt)).toContain('Gratis (FRIFRAKT)')
    expect(text(rows.find((r) => r.classList.contains('total')))).toBe('Totalt1 199 Kr')
  })

  it('a line the promotion is on: its chip in the summary, one unit struck → with it', async () => {
    const el = await open()
    const line = el.shadowRoot!.querySelector('.order-summary .order-line')!
    expect(text(line.querySelector('.promo-chip'))).toBe('PARTY25 −299,75 Kr')
    expect(text(line.querySelector('.promo-net-price'))).toBe('899,25 Kr')
  })

  it('a line the promotion is on with a «før-pris» above its price: the summary strikes that price, as the product page', async () => {
    cart = { ...cart, items: [{ ...DRESS, compareAtPrice: 1599 }, TOP] }
    const el = await open()
    const line = el.shadowRoot!.querySelector('.order-summary .order-line')!
    expect(text(line.querySelector('.order-line-price s'))).toBe('1 599 Kr')
    expect(text(line.querySelector('.promo-net-price'))).toBe('899,25 Kr')
  })
})

