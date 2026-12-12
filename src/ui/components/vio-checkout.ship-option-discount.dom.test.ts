// @vitest-environment jsdom
/**
 * A code or promotion that takes the shipping off (ADR-0045): the summary's
 * «Frakt» row struck the rate and said «Gratis», while the button of the rate
 * picked above it still said «49 Kr». The rate in effect now shows the same
 * in the list; the other rates keep their own price.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioCheckout } from './vio-checkout.js'

const SPONSOR = 7
const manager = Vio.checkout as any
const STANDARD = { id: 's', supplierId: '9', name: 'Standard', method: 'Standard', price: 4900, priceMajor: 49, currency: 'NOK' }
const EXPRESS = { id: 'e', supplierId: '9', name: 'Ekspress', method: 'Ekspress', price: 9900, priceMajor: 99, currency: 'NOK' }
const LINE = { id: 'a', productId: 1, name: 'Kjole', brand: 'Merke', quantity: 1, unitPrice: 600, currency: 'NOK' }
const FREE = [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency: 'NOK' }]

let cart: Record<string, unknown>

beforeEach(() => {
  cart = { sponsorId: SPONSOR, currency: 'NOK', items: [LINE], shippingDiscounts: FREE }
  vi.spyOn(manager, 'getOrderReference').mockResolvedValue({ orderNumber: 1, buyerRef: null })
  vi.spyOn(manager, 'getOrderNumber').mockResolvedValue(null)
  const proto = VioCheckout.prototype as any
  for (const m of ['refreshApplePay', 'refreshKlarna']) vi.spyOn(proto, m).mockResolvedValue(undefined)
  vi.spyOn(proto, 'loadAvailableShippings').mockImplementation(async function (this: any) {
    this.availableShippingsList = [STANDARD, EXPRESS]
    this.selectedShipping = STANDARD.id
    this.shippingsReadyFor = this.embedSession()
  })
  vi.spyOn(manager, 'items', 'get').mockImplementation(() => cart.items)
  vi.spyOn(manager, 'resumeKlarnaReturn').mockResolvedValue(undefined)
  vi.spyOn(manager, 'mountKlarnaPayments').mockResolvedValue({
    categories: [], selected: 'pay_now', shippings: [], unmount: () => {}, authorize: async () => {},
  })
  vi.spyOn(manager, 'getAvailablePaymentMethods').mockResolvedValue([{ name: 'Vipps' }, { name: 'Klarna' }])
  vi.spyOn(manager, 'getVippsExpressEnabled').mockResolvedValue(false)
  vi.spyOn(Vio.cart, 'getAllCarts').mockImplementation(() => new Map([[SPONSOR, cart as any]]))
  vi.spyOn(Vio.cart, 'getCart').mockImplementation(() => cart as any)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio.cart, 'discountCodeForSponsor').mockReturnValue(undefined)
  vi.spyOn(Vio.cart, 'discountSourceForSponsor').mockReturnValue(undefined)
  vi.spyOn(manager, 'open').mockImplementation((...args: unknown[]) => {
    manager.state = { sponsorId: args[0], session: 1, currency: 'NOK', subtotal: 600 }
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

async function open(express = false) {
  const el = await mount<HTMLElement & Record<string, any>>('vio-checkout')
  manager.open(SPONSOR)
  if (express) {
    // Klarna's express: the widget's panel, with the rates over it.
    manager.state = { ...manager.state, paymentMethod: 'klarna' }
    el.klarnaAvailable = true
    el.express = true
  }
  el.show()
  for (let i = 0; i < 6; i++) await settle(el)
  if (!express) {
    // Vipps chosen: our delivery form, with the rates under it.
    const vipps = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.payment-btn')].find((b) =>
      [b.textContent ?? '', ...[...b.querySelectorAll('img')].map((i) => i.alt)].join(' ').toLowerCase().includes('vipps'),
    )
    vipps!.click()
    for (let i = 0; i < 4; i++) await settle(el)
  }
  return el
}

const text = (node: Element | null | undefined) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim()
const prices = (el: HTMLElement, list: string) =>
  [...el.shadowRoot!.querySelectorAll(`${list} .ship-opt .ship-price`)].map((p) => text(p))

describe('the rate picked, with a code that takes the shipping off', () => {
  it('the checkout\'s rates: the one in effect struck through and «Gratis», as the summary; the other at its price', async () => {
    const el = await open()
    const picked = el.shadowRoot!.querySelector('.ship-block .ship-opt.active .ship-price')
    expect(text(picked?.querySelector('.shipping-before'))).toBe('49 Kr')
    expect(prices(el, '.ship-block')).toEqual(['49 KrGratis (FRIFRAKT)', '99 Kr'])
    const frakt = [...el.shadowRoot!.querySelectorAll('.order-summary .order-row')].find((r) => text(r).startsWith('Frakt'))
    expect(text(frakt)).toContain('Gratis (FRIFRAKT)')
  })

  it('picking the other rate: the discount follows the rate in effect', async () => {
    const el = await open()
    el.selectedShipping = EXPRESS.id
    for (let i = 0; i < 3; i++) await settle(el)
    expect(prices(el, '.ship-block')).toEqual(['49 Kr', '99 Kr50 Kr'])
  })

  it('without a discount: each rate at its own price', async () => {
    cart = { ...cart, shippingDiscounts: [] }
    const el = await open()
    expect(prices(el, '.ship-block')).toEqual(['49 Kr', '99 Kr'])
    expect(el.shadowRoot!.querySelector('.ship-block .shipping-before')).toBeNull()
  })

  it('Klarna\'s express rates: the same', async () => {
    const el = await open(true)
    expect(prices(el, '.klarna-panel')).toEqual(['49 KrGratis (FRIFRAKT)', '99 Kr'])
  })
})
