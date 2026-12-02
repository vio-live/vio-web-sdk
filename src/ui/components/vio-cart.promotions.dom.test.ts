// @vitest-environment jsdom
/**
 * The cart drawer and the brand's automatic promotion (ADR-0044):
 * «Kampanje (TITTEL)» with what it saves, apart from a code's «Rabatt»; the
 * pill and the sentence of what the brand's lines still lack to unlock it;
 * only the ways to pay that take discounts, with the promotion's note — and
 * no «Fjern», a promotion cannot be removed; a payment refused because the
 * promotion changed says so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'

const SPONSOR = 1323
const DRESS = { id: 'a', productId: 422163, sponsorId: SPONSOR, brand: 'Villoid', name: 'Hedvig Mini Dress', quantity: 1, unitPrice: 1199, currency: 'NOK', imageUrl: '' }
const TOP = { id: 'b', productId: 422164, sponsorId: SPONSOR, brand: 'Villoid', name: 'Top', quantity: 1, unitPrice: 599, currency: 'NOK', imageUrl: '' }
const APPLIED = [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 449.5, currency: 'NOK' }]
const HINT = [{ id: 'p', title: 'PARTY25', percentage: 25, itemsMissing: 1, amountMissing: 0, potentialSaving: 449.5, currency: 'NOK' }]
const VIPPS = { name: 'Vipps', config: [{ name: 'discounts', value: true }] }
const KLARNA = { name: 'Klarna', config: [{ name: 'discounts', value: false }] }

type CartEl = HTMLElement & Record<string, any>

async function cart(items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}, methods: any[] = [VIPPS]): Promise<CartEl> {
  const el = await mount<CartEl>('vio-cart')
  el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items, ...extra }]])
  el.itemCount = items.reduce((n, i) => n + Number(i.quantity), 0)
  el.availableMethods = methods.map((m) => m.name)
  el.offeredMethodInfo = methods
  el.open = true
  await settle(el)
  return el
}
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
const rows = (el: HTMLElement) => [...el.shadowRoot!.querySelectorAll('.discount-row')].map((n) => text(n))

beforeEach(() => {
  vi.spyOn(Vio.checkout, 'getAvailablePaymentMethods').mockResolvedValue([VIPPS] as any)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio.cart, 'waitForCartMutations').mockResolvedValue(undefined as any)
})

afterEach(() => {
  unmountAll()
  document.querySelectorAll('.vio-redirect-overlay').forEach((n) => n.remove())
  vi.restoreAllMocks()
})

describe('the rows', () => {
  it('«Kampanje (PARTY25)» with what it saves; «Totalt» is the difference', async () => {
    const el = await cart([
      { ...DRESS, discount: 299.75, promotionId: 'p' },
      { ...TOP, discount: 149.75, promotionId: 'p' },
    ], { promotions: APPLIED })
    expect(text(el.shadowRoot!.querySelector('.subtotal-row'))).toBe('Sum 1 798 Kr')
    expect(rows(el)).toEqual(['Kampanje (PARTY25) −449,50 Kr'])
    expect(text(el.shadowRoot!.querySelector('.total-row'))).toBe('Totalt uten frakt 1 348,50 Kr')
  })

  it('a code on one line and the promotion on another: «Rabatt (KODE)» and «Kampanje (TITTEL)», each its own', async () => {
    const el = await cart(
      [
        { ...DRESS, discount: 299.75, promotionId: 'p' },
        { ...TOP, discount: 59.9 },
      ],
      { promotions: APPLIED, discountCode: 'VELKOMMEN10' },
    )
    expect(rows(el)).toEqual(['Rabatt (VELKOMMEN10) −59,90 Kr', 'Kampanje (PARTY25) −299,75 Kr'])
  })

  it('the answer to the change that unlocked it (lines without promotion_id yet) is already the promotion\'s row', async () => {
    const el = await cart([{ ...DRESS, discount: 299.75 }, { ...TOP, discount: 149.75 }], { promotions: APPLIED })
    expect(rows(el)).toEqual(['Kampanje (PARTY25) −449,50 Kr'])
  })
})

describe('what the brand\'s lines still lack', () => {
  it('a pill with the promotion and what it would save, and the sentence of what to add', async () => {
    const el = await cart([DRESS], { promotionHints: HINT })
    const hint = el.shadowRoot!.querySelector('.sponsor-group .promo-hint')!
    expect(text(hint.querySelector('.promo-pill'))).toBe('PARTY25 · Spar 449,50 Kr')
    expect(text(hint.querySelector('.promo-lead'))).toBe('Legg til én vare til for å låse opp 25 % rabatt')
    expect(hint.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('units and amount missing, or only the amount', async () => {
    let el = await cart([DRESS], { promotionHints: [{ ...HINT[0], amountMissing: 199 }] })
    expect(text(el.shadowRoot!.querySelector('.promo-lead'))).toBe('Legg til én vare til for minst 199 Kr for å låse opp 25 % rabatt')
    unmountAll()
    el = await cart([DRESS, TOP], { promotionHints: [{ ...HINT[0], itemsMissing: 0, amountMissing: 99.5 }] })
    expect(text(el.shadowRoot!.querySelector('.promo-lead'))).toBe('Handle for 99,50 Kr til for å låse opp 25 % rabatt')
  })

  it('no hints: nothing over the lines', async () => {
    const el = await cart([DRESS])
    expect(el.shadowRoot!.querySelector('.promo-hint')).toBeNull()
  })
})

describe('the ways to pay with the promotion on', () => {
  it('only those that take discounts, and «Med kampanjerabatt kan du bare betale med Vipps.» — no «Fjern»', async () => {
    const el = await cart([{ ...DRESS, discount: 299.75, promotionId: 'p' }, { ...TOP, discount: 149.75, promotionId: 'p' }], { promotions: APPLIED }, [VIPPS, KLARNA])
    const klarna = el.shadowRoot!.querySelector<HTMLButtonElement>('.klarna-btn')!
    expect(klarna.disabled).toBe(true)
    expect(klarna.hasAttribute('data-discount-off')).toBe(true)
    expect(text(el.shadowRoot!.querySelector('.vipps-only-note'))).toBe('Med kampanjerabatt kan du bare betale med Vipps.')
    expect(el.shadowRoot!.querySelector('.discount-dead-end')).toBeNull()
  })

  it('every way shown is off: still only the note — a promotion cannot be removed', async () => {
    const el = await cart([{ ...DRESS, discount: 299.75, promotionId: 'p' }], { promotions: APPLIED }, [KLARNA])
    expect(el.shadowRoot!.querySelector('.discount-dead-end')).toBeNull()
    expect(text(el.shadowRoot!.querySelector('.vipps-only-note'))).toBe(
      'Med kampanjerabatt kan du bare betale med betalingsmåtene som støtter rabatt.',
    )
  })

  it('a code on the cart: the code\'s note, as before', async () => {
    const el = await cart([{ ...DRESS, discount: 119.9 }], { discountCode: 'VELKOMMEN10' }, [VIPPS, KLARNA])
    expect(text(el.shadowRoot!.querySelector('.vipps-only-note'))).toBe('Med rabattkode kan du bare betale med Vipps.')
  })

  it('Vipps refused because the promotion changed: said on the cart, which is being read again', async () => {
    vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true as any)
    vi.spyOn(Vio.checkout, 'startVippsExpress').mockRejectedValue(
      Object.assign(new Error('The promotion changed'), {
        graphql: { hasData: false, errors: [{ message: 'The promotion changed', extensions: { code: 'PROMOTION_CHANGED' } }] },
      }),
    )
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const opened = vi.fn()
    const el = await cart([{ ...DRESS, discount: 299.75, promotionId: 'p' }, { ...TOP, discount: 149.75, promotionId: 'p' }], { promotions: APPLIED })
    el.addEventListener('vio:checkout-open', opened)
    el.onVipps()
    await vi.waitFor(() => expect(text(el.shadowRoot!.querySelector('.cart-notice'))).toBe('Kampanjen er endret – prisene er oppdatert.'))
    expect(opened).not.toHaveBeenCalled()
  })

  it('Vipps refused for the market: said on the cart with the countries it is for — the checkout does not open', async () => {
    vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({
      id: SPONSOR,
      name: 'Villoid',
      commerce: {
        apiKey: 'k',
        promotions: [{ id: 'p', title: 'PARTY25', percentage: 25, startsAt: '2026-01-01T00:00:00Z', endsAt: null, markets: ['NO'], productIds: [422163] }],
      },
    } as any)
    vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true as any)
    vi.spyOn(Vio.checkout, 'startVippsExpress').mockRejectedValue(
      Object.assign(new Error('Payment Vipps not initialize: not for this market'), {
        graphql: { hasData: false, errors: [{ message: 'not for this market', extensions: { code: 'PROMOTION_MARKET_MISMATCH' } }] },
      }),
    )
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const opened = vi.fn()
    const el = await cart([{ ...DRESS, discount: 299.75, promotionId: 'p' }, { ...TOP, discount: 149.75, promotionId: 'p' }], { promotions: APPLIED })
    el.addEventListener('vio:checkout-open', opened)
    el.onVipps()
    await vi.waitFor(() => expect(text(el.shadowRoot!.querySelector('.cart-notice'))).toBe('Kampanjen gjelder bare for levering i Norge.'))
    expect(opened).not.toHaveBeenCalled()
  })
})
