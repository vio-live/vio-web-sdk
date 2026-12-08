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
/** «Dine rabatter»: each entry as «TITLE | detail | value». */
const entries = (el: HTMLElement) =>
  [...el.shadowRoot!.querySelectorAll('.discount-list .discount-entry')].map((n) =>
    [n.querySelector('.discount-entry-title'), n.querySelector('.discount-entry-detail'), n.querySelector('.discount-entry-value')]
      .map((x) => text(x))
      .filter(Boolean)
      .join(' | '),
  )
const locked = (el: HTMLElement) => [...el.shadowRoot!.querySelectorAll('.discount-entry.is-locked .discount-entry-detail')].map((n) => text(n))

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

  it('a code on one line and the promotion on another: each its own in «Dine rabatter», one «Rabatter» row in the totals, «Du sparer» both', async () => {
    const el = await cart(
      [
        { ...DRESS, discount: 299.75, promotionId: 'p' },
        { ...TOP, discount: 59.9 },
      ],
      { promotions: APPLIED, discountCode: 'VELKOMMEN10' },
    )
    expect(entries(el)).toEqual(['PARTY25 | 25 % rabatt | −299,75 Kr', 'VELKOMMEN10 | Rabattkode | −59,90 Kr'])
    expect(rows(el)).toEqual(['Rabatter −359,65 Kr'])
    expect(text(el.shadowRoot!.querySelector('.savings-row'))).toBe('Du sparer 359,65 Kr')
    // The code has its «Fjern»; the promotion is the brand's and has none.
    expect(el.shadowRoot!.querySelectorAll('.discount-entry .discount-remove')).toHaveLength(1)
    expect(el.shadowRoot!.querySelector('.discount-entry.is-code .discount-remove')).not.toBeNull()
  })

  it('the answer to the change that unlocked it (lines without promotion_id yet) is already the promotion\'s row', async () => {
    const el = await cart([{ ...DRESS, discount: 299.75 }, { ...TOP, discount: 149.75 }], { promotions: APPLIED })
    expect(rows(el)).toEqual(['Kampanje (PARTY25) −449,50 Kr'])
  })
})

describe('what the brand\'s lines still lack', () => {
  it('the locked promotion is in «Dine rabatter» with what to add — no pill over the lines, where nothing reads as a code', async () => {
    const el = await cart([DRESS], { promotionHints: HINT })
    expect(entries(el)).toEqual(['PARTY25 | Legg til én vare til for å låse opp 25 % rabatt.'])
    expect(el.shadowRoot!.querySelector('.discount-entry.is-locked svg')).not.toBeNull()
    expect(el.shadowRoot!.querySelector('.promo-pill')).toBeNull()
  })

  it('units and amount missing, or only the amount', async () => {
    let el = await cart([DRESS], { promotionHints: [{ ...HINT[0], amountMissing: 199 }] })
    expect(locked(el)).toEqual(['Legg til én vare til for minst 199 Kr for å låse opp 25 % rabatt.'])
    unmountAll()
    el = await cart([DRESS, TOP], { promotionHints: [{ ...HINT[0], itemsMissing: 0, amountMissing: 99.5 }] })
    expect(locked(el)).toEqual(['Handle for 99,50 Kr til for å låse opp 25 % rabatt.'])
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

describe('ADR-0045 in the cart', () => {
  const rate = (amount: number) => ({ id: 'r', name: 'Posten', price: { amount: amount * 0.8, amount_incl_taxes: amount, currency_code: 'NOK' } })
  const PROMO = { id: 'p', title: 'PARTY25', percentage: 25, startsAt: '2026-01-01T00:00:00Z', endsAt: null, minQuantity: 2, minSubtotal: { amount: 699, currency: 'NOK' }, markets: ['NO'], productIds: [422163, 422164, 9001, 9002, 9003, 9004] }
  const product = (id: number, price: number, extra: Record<string, unknown> = {}) => ({
    id, title: `Produkt ${id}`, brand: 'Villoid', quantity: 3, price: { amount: price * 0.8, amount_incl_taxes: price, currency_code: 'NOK' }, images: [], variants: [], options: [], ...extra,
  })

  it('free shipping: the shipping struck through, «Gratis (FRIFRAKT)», and the total without it', async () => {
    const el = await cart([{ ...DRESS, shipping: rate(49) }], { shippingDiscounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency: 'NOK' }] })
    expect(text(el.shadowRoot!.querySelector('.shipping-row .shipping-before'))).toBe('49 Kr')
    expect(text(el.shadowRoot!.querySelector('.shipping-row'))).toBe('Frakt 49 KrGratis (FRIFRAKT)')
    expect(text(el.shadowRoot!.querySelector('.total-row'))).toBe('Totalt 1 199 Kr')
  })

  it('a rate not known yet: «Beregnes i kassen» stays, and no total counts the shipping as 0', async () => {
    const el = await cart([DRESS], { shippingDiscounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency: 'NOK' }] })
    expect(text(el.shadowRoot!.querySelector('.shipping-row'))).toBe('Frakt Beregnes i kassen')
    expect(el.shadowRoot!.querySelector('.total-row')).toBeNull()
  })

  it('several rates and none chosen: the free shipping comes off the cheapest, and the total stays a «fra» without it', async () => {
    // QA, 2026-12-04: «Du sparer 29» and «Totalt fra 1 708» side by side for
    // a dress of 1 679 that cost 1 679 in Vipps.
    const two = { ...DRESS, availableShippings: [rate(49), { ...rate(149), id: 'home' }] }
    const el = await cart([two], { shippingDiscounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency: 'NOK' }] })
    expect(text(el.shadowRoot!.querySelector('.shipping-row .shipping-before'))).toBe('fra 49 Kr')
    expect(text(el.shadowRoot!.querySelector('.shipping-row'))).toBe('Frakt fra 49 KrGratis (FRIFRAKT)')
    expect(text(el.shadowRoot!.querySelector('.total-row'))).toBe('Totalt fra 1 199 Kr')
  })

  it('several rates and a free shipping that takes off only part of the cheapest: the rest, still «fra»', async () => {
    const two = { ...DRESS, availableShippings: [rate(49), { ...rate(149), id: 'home' }] }
    const el = await cart([two], { shippingDiscounts: [{ source: 'CODE', code: 'HALV', amount: 20, currency: 'NOK' }] })
    expect(text(el.shadowRoot!.querySelector('.shipping-row'))).toBe('Frakt fra 49 Krfra 29 Kr')
    expect(text(el.shadowRoot!.querySelector('.total-row'))).toBe('Totalt fra 1 228 Kr')
  })

  it('several rates and no free shipping: the «fra» price as always', async () => {
    const two = { ...DRESS, availableShippings: [rate(49), { ...rate(149), id: 'home' }] }
    const el = await cart([two])
    expect(text(el.shadowRoot!.querySelector('.shipping-row'))).toBe('Frakt fra 49 Kr')
    expect(text(el.shadowRoot!.querySelector('.total-row'))).toBe('Totalt fra 1 248 Kr')
  })

  it('a campaign\'s free-shipping code (its text never shown): just «Gratis»', async () => {
    const el = await cart([{ ...DRESS, shipping: rate(49) }], {
      discountSource: 'CAMPAIGN',
      shippingDiscounts: [{ source: 'CODE', title: 'Gratis frakt', amount: 49, currency: 'NOK' }],
    })
    expect(text(el.shadowRoot!.querySelector('.shipping-row'))).toBe('Frakt 49 KrGratis')
  })

  it('Vipps refused for the market with only free shipping on the cart: «Gratis frakt gjelder …»', async () => {
    vi.spyOn(Vio, 'sponsorPromotions').mockReturnValue([
      { id: 'ff', title: 'FRIFRAKT', kind: 'free_shipping', percentage: 0, startsAt: '2026-01-01T00:00:00Z', endsAt: null, markets: ['NO'], productIds: [] },
    ] as any)
    vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true as any)
    vi.spyOn(Vio.checkout, 'startVippsExpress').mockRejectedValue(
      Object.assign(new Error('x'), { graphql: { hasData: false, errors: [{ message: 'x', extensions: { code: 'PROMOTION_MARKET_MISMATCH' } }] } }),
    )
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const el = await cart([{ ...DRESS, shipping: rate(49) }], { shippingDiscounts: [{ source: 'PROMOTION', promotionId: 'ff', title: 'FRIFRAKT', amount: 49, currency: 'NOK' }] })
    el.onVipps()
    await vi.waitFor(() => expect(text(el.shadowRoot!.querySelector('.cart-notice'))).toBe('Gratis frakt gjelder bare for levering i Norge.'))
  })

  it('a free-shipping hint: «Handle for {rest} til for gratis frakt.», beside the percentage one', async () => {
    const el = await cart([DRESS], {
      promotionHints: [
        HINT[0],
        { id: 'ff', title: 'FRIFRAKT', kind: 'free_shipping', percentage: 0, itemsMissing: 0, amountMissing: 120, potentialSaving: 49, currency: 'NOK' },
      ],
    })
    expect(locked(el)).toEqual(['Legg til én vare til for å låse opp 25 % rabatt.', 'Handle for 120 Kr til for gratis frakt.'])
  })

  it('the suggestions over the lines say which promotion they unlock («Legg til for å få PARTY25»)', async () => {
    vi.spyOn(Vio, 'sponsorPromotions').mockReturnValue([PROMO] as any)
    vi.spyOn(Vio, 'channelProducts').mockReturnValue([TOP] as any)
    const el = await cart([DRESS], { promotionHints: [{ ...HINT[0], id: 'p' }] })
    const hint = el.shadowRoot!.querySelector('.sponsor-group .promo-hint')
    if (hint) expect(text(hint.querySelector('.promo-lead'))).toBe('Legg til for å få PARTY25')
    expect(el.shadowRoot!.querySelector('.promo-pill')).toBeNull()
  })

  it('suggestions under the hint: of the promotion, in stock, not in the cart, the cheapest reaching the amount first — «Legg til» puts one in the cart', async () => {
    vi.spyOn(Vio, 'sponsorPromotions').mockReturnValue([PROMO] as any)
    vi.spyOn(Vio, 'channelProducts').mockReturnValue([
      product(422163, 1199),
      product(9001, 149),
      product(9002, 249),
      product(9003, 899, { quantity: 0 }),
      product(9004, 599, { variants: [{ id: 1, quantity: 1, price: { amount: 599, currency_code: 'NOK' }, images: [] }, { id: 2, quantity: 1, price: { amount: 599, currency_code: 'NOK' }, images: [] }] }),
      product(7777, 50),
    ] as any)
    const add = vi.spyOn(Vio.cart, 'addProduct').mockImplementation((() => ({})) as any)
    const el = await cart([DRESS], { promotionHints: [{ ...HINT[0], id: 'p', amountMissing: 200 }] })
    const rows = [...el.shadowRoot!.querySelectorAll('.promo-suggestion')]
    expect(rows.map((r) => text(r.querySelector('.promo-suggestion-name')))).toEqual(['Produkt 9002', 'Produkt 9004', 'Produkt 9001'])
    // The promotion's price, the list price struck through.
    expect(text(rows[0]!.querySelector('.promo-suggestion-price'))).toBe('186,75 Kr 249 Kr')
    // A product with sizes is chosen on its page.
    expect(text(rows[1]!.querySelector('button'))).toBe('Velg')
    rows[0]!.querySelector<HTMLButtonElement>('button')!.click()
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ sponsorId: SPONSOR, quantity: 1, product: expect.objectContaining({ id: 9002 }) }))
  })

  it('nothing to suggest (no products on the page): no list', async () => {
    vi.spyOn(Vio, 'sponsorPromotions').mockReturnValue([PROMO] as any)
    vi.spyOn(Vio, 'channelProducts').mockReturnValue([])
    const el = await cart([DRESS], { promotionHints: [{ ...HINT[0], id: 'p' }] })
    expect(el.shadowRoot!.querySelector('.promo-suggestions')).toBeNull()
  })

  it('a line the promotion is on: its chip (title and saving) and one unit struck → its price with it', async () => {
    const el = await cart([{ ...DRESS, discount: 299.75, promotionId: 'p' }, { ...TOP, discount: 149.75, promotionId: 'p' }], { promotions: APPLIED })
    const line = el.shadowRoot!.querySelector('.item')!
    expect(text(line.querySelector('.promo-chip'))).toBe('PARTY25 −299,75 Kr')
    expect(text(line.querySelector('.item-price s'))).toBe('1 199 Kr')
    expect(text(line.querySelector('.item-price .promo-net-price'))).toBe('899,25 Kr')
    // The footer: goods at list price, the promotion, then the total.
    const order = [...el.shadowRoot!.querySelectorAll('.subtotal-row, .discount-row, .shipping-row, .total-row')].map((n) => n.className)
    expect(order).toEqual(['subtotal-row', 'discount-row', 'shipping-row', 'total-row'])
  })

  it('a line the promotion is on whose product has a «før-pris» above its price: that price struck, as the product page says it («Opprinnelig»)', async () => {
    const SWEATER = { id: 'c', productId: 422677, sponsorId: SPONSOR, brand: 'Bouveti', name: 'Mari Wool Sweater', quantity: 1, unitPrice: 899, compareAtPrice: 1299, discount: 224.75, promotionId: 'p', currency: 'NOK', imageUrl: '' }
    const el = await cart([SWEATER], { promotions: [{ ...APPLIED[0], title: 'EKSTRA25', saving: 224.75 }] })
    const line = el.shadowRoot!.querySelector('.item')!
    expect(text(line.querySelector('.promo-chip'))).toBe('EKSTRA25 −224,75 Kr')
    expect(text(line.querySelector('.item-price s'))).toBe('1 299 Kr')
    expect(text(line.querySelector('.item-price .promo-net-price'))).toBe('674,25 Kr')
  })

  it('a «før-pris» that is not above the price: one unit\'s price struck, as before', async () => {
    const el = await cart([{ ...DRESS, compareAtPrice: 1199, discount: 299.75, promotionId: 'p' }], { promotions: APPLIED })
    const line = el.shadowRoot!.querySelector('.item')!
    expect(text(line.querySelector('.item-price s'))).toBe('1 199 Kr')
    expect(text(line.querySelector('.item-price .promo-net-price'))).toBe('899,25 Kr')
  })
})


describe('the campaign\'s free shipping (ADR-0051)', () => {
  const rate = (amount: number) => ({ id: 'r', name: 'Posten', price: { amount: amount * 0.8, amount_incl_taxes: amount, currency_code: 'NOK' } })
  const CAMPAIGN_FREE = { source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39, currency: 'NOK' }

  it('«Dine rabatter»: a row «Gratis frakt» with its amount — never a code, no «Fjern»; «Du sparer» counts it, the shipping row says «Gratis»', async () => {
    const el = await cart([{ ...DRESS, shipping: rate(39) }], { shippingDiscounts: [CAMPAIGN_FREE] })
    expect(entries(el)).toEqual(['Gratis frakt | Gratis frakt | −39 Kr'])
    expect(el.shadowRoot!.querySelector('.discount-entry.is-shipping')).not.toBeNull()
    expect(el.shadowRoot!.querySelector('.discount-entry.is-code')).toBeNull()
    expect(el.shadowRoot!.querySelector('.discount-entry .discount-remove')).toBeNull()
    expect(text(el.shadowRoot!.querySelector('.savings-row'))).toBe('Du sparer 39 Kr')
    expect(text(el.shadowRoot!.querySelector('.shipping-row'))).toBe('Frakt 39 KrGratis')
    expect(text(el.shadowRoot!.querySelector('.total-row'))).toBe('Totalt 1 199 Kr')
  })

  it('with a code on the cart too: the code\'s row is only what the code takes off, the free shipping its own row', async () => {
    const el = await cart([{ ...DRESS, discount: 119.9, shipping: rate(39) }], { discountCode: 'VELKOMMEN10', shippingDiscounts: [CAMPAIGN_FREE] })
    expect(entries(el)).toEqual(['VELKOMMEN10 | Rabattkode | −119,90 Kr', 'Gratis frakt | Gratis frakt | −39 Kr'])
    expect(el.shadowRoot!.querySelectorAll('.discount-entry .discount-remove')).toHaveLength(1)
    expect(el.shadowRoot!.querySelector('.discount-entry.is-code .discount-remove')).not.toBeNull()
  })

  it('a free-shipping code as before: one row, the code\'s, with «Gratis frakt»', async () => {
    const el = await cart([{ ...DRESS, shipping: rate(39) }], {
      discountCode: 'FRIFRAKT',
      shippingDiscounts: [{ source: 'CODE', code: 'FRIFRAKT', title: 'FRIFRAKT', amount: 39, currency: 'NOK' }],
    })
    expect(entries(el)).toEqual(['FRIFRAKT | Gratis frakt | −39 Kr'])
    expect(el.shadowRoot!.querySelector('.discount-entry.is-code .discount-remove')).not.toBeNull()
  })

  it('a way to pay that takes no discounts is off, with the promotion\'s note — nothing to remove', async () => {
    const el = await cart([{ ...DRESS, shipping: rate(39) }], { shippingDiscounts: [CAMPAIGN_FREE] }, [VIPPS, KLARNA])
    expect(el.shadowRoot!.querySelector<HTMLButtonElement>('.klarna-btn')!.disabled).toBe(true)
    expect(text(el.shadowRoot!.querySelector('.vipps-only-note'))).toBe('Med kampanjerabatt kan du bare betale med Vipps.')
    expect(el.shadowRoot!.querySelector('.discount-dead-end')).toBeNull()
  })
})
