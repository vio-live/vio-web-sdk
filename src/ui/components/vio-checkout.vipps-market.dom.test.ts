// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, unmountAll, settle, shadowText } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioCheckout } from './vio-checkout.js'

/**
 * Back from Vipps with an address outside the countries of the brand's
 * promotion or free shipping (ADR-0044/0045): Commerce released the
 * reservation, made no order, and Vipps' status says
 * `PROMOTION_MARKET_MISMATCH`. The checkout says why — with the countries
 * the promotion is for — instead of «Betalingen ble avbrutt eller feilet»,
 * and the cart stays as it was.
 */

const SPONSOR = 1323
const CHECKOUT = 'c0ffee00-5af7-4ab7-9a7e-e78cbbac039b'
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

const promotionsFor = (markets: string[] | null) =>
  vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({
    id: SPONSOR,
    name: 'Villoid',
    commerce: {
      apiKey: 'k',
      promotions: [{ id: 'p', title: 'PARTY25', percentage: 25, startsAt: '2026-01-01T00:00:00Z', endsAt: null, markets, productIds: [1] }],
    },
  } as any)

describe('Vipps return: the address is outside the promotion\'s countries', () => {
  it('the status says PROMOTION_MARKET_MISMATCH: «Kampanjen gjelder bare for levering i Norge.», no receipt, the cart kept', async () => {
    promotionsFor(['NO'])
    vi.spyOn(manager, 'getVippsStatus').mockResolvedValue({ state: 'PROMOTION_MARKET_MISMATCH', duplicate_of: null })
    const clear = vi.spyOn(Vio.cart, 'clearSponsorCart')
    const cancelled = vi.fn()
    document.addEventListener('vio:payment-redirect-cancel', cancelled)
    const el = await mount<HTMLElement & Record<string, any>>('vio-checkout')
    await cycles(el)
    document.removeEventListener('vio:payment-redirect-cancel', cancelled)

    expect(el.orderConfirmed).toBeFalsy()
    expect(shadowText(el)).toContain('Kampanjen gjelder bare for levering i Norge.')
    expect(shadowText(el)).not.toContain('Betalingen ble avbrutt eller feilet')
    expect(clear).not.toHaveBeenCalled()
    expect(cancelled).toHaveBeenCalledTimes(1)
  })

  it('the countries are not known on the page: the general sentence', async () => {
    vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue(null)
    vi.spyOn(manager, 'getVippsStatus').mockResolvedValue({ state: 'PROMOTION_MARKET_MISMATCH' })
    const el = await mount<HTMLElement & Record<string, any>>('vio-checkout')
    await cycles(el)
    expect(shadowText(el)).toContain('Kampanjen gjelder ikke for landet bestillingen skal leveres til.')
  })

  it('…also when the status call answers it as a coded error', async () => {
    promotionsFor(['NO', 'SE'])
    vi.spyOn(manager, 'getVippsStatus').mockRejectedValue(
      Object.assign(new Error('not for this market'), {
        graphql: { hasData: false, errors: [{ message: 'not for this market', extensions: { code: 'PROMOTION_MARKET_MISMATCH' } }] },
      }),
    )
    const el = await mount<HTMLElement & Record<string, any>>('vio-checkout')
    await cycles(el)
    expect(shadowText(el)).toContain('Kampanjen gjelder bare for levering i Norge og Sverige.')
    expect(el.orderConfirmed).toBeFalsy()
  })
})
