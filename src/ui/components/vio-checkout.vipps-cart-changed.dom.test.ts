// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, unmountAll, settle, shadowText } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioCheckout } from './vio-checkout.js'
import { CART_CHANGED_WHILE_PAYING_MESSAGE } from '../checkout-errors.js'

/**
 * Back from Vipps after the cart changed while the shopper was in the app:
 * Commerce refused the order (`CART_CHANGED` or `ORDER_AMOUNT_MISMATCH`)
 * and cancelled the authorization. The checkout says so — nothing was
 * charged — instead of «Betalingen ble avbrutt eller feilet», and the cart
 * stays as it is.
 */

const SPONSOR = 1323
const CHECKOUT = 'c0ffee00-5af7-4ab7-9a7e-e78cbbac039c'
const manager = Vio.checkout as any

beforeEach(() => {
  Vio.init({ apiKey: 'test-key', environment: 'production' } as any)
  const proto = VioCheckout.prototype as any
  for (const m of ['loadAvailablePaymentMethods', 'loadAvailableShippings', 'refreshApplePay', 'refreshKlarna', 'prefillFormFromCheckout']) {
    vi.spyOn(proto, m).mockResolvedValue(undefined)
  }
  vi.spyOn(manager, 'resumeKlarnaReturn').mockResolvedValue(undefined)
  vi.spyOn(manager, 'getOrderReference').mockResolvedValue(null)
  vi.spyOn(manager, 'getOrderNumber').mockResolvedValue(null)
  vi.spyOn(manager, 'getCheckout').mockResolvedValue(null)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  window.history.replaceState({}, '', `/?vio_payment=success&vio_method=vipps&vio_sponsor=${SPONSOR}&checkout_id=${CHECKOUT}`)
})

afterEach(() => {
  unmountAll()
  manager.state = null
  window.history.replaceState({}, '', '/')
  vi.restoreAllMocks()
})

async function cycles(el: HTMLElement, n = 8) {
  for (let i = 0; i < n; i++) await settle(el)
}

describe('Vipps return: the cart changed while the shopper was paying', () => {
  for (const state of ['CART_CHANGED', 'ORDER_AMOUNT_MISMATCH']) {
    it(`the status says ${state}: nothing charged, no receipt, the cart kept`, async () => {
      vi.spyOn(manager, 'getVippsStatus').mockResolvedValue({ state, order_created: false, duplicate_of: null })
      const clear = vi.spyOn(Vio.cart, 'clearSponsorCart')
      const cancelled = vi.fn()
      document.addEventListener('vio:payment-redirect-cancel', cancelled)
      const el = await mount<HTMLElement & Record<string, any>>('vio-checkout')
      await cycles(el)
      document.removeEventListener('vio:payment-redirect-cancel', cancelled)

      expect(el.orderConfirmed).toBeFalsy()
      expect(shadowText(el)).toContain(CART_CHANGED_WHILE_PAYING_MESSAGE)
      expect(shadowText(el)).not.toContain('Betalingen ble avbrutt eller feilet')
      expect(clear).not.toHaveBeenCalled()
      expect(cancelled).toHaveBeenCalledTimes(1)
    })
  }
})
