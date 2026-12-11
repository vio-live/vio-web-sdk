// @vitest-environment jsdom
/**
 * The cart drawer as the «Handlekurv» design draws it:
 *
 * - «Dine rabatter» as pills when the gateway lists the cart's codes one by
 *   one (`applied_codes`): one per code — «Gratis gave −179 Kr», «Gratis frakt
 *   −59 Kr», a code's text or «Kampanjekode» — each with its × that takes off
 *   only that code; two for a code that takes money off or gives a gift AND
 *   frees the shipping, either × taking the code off; the brand's promotions
 *   and the campaign's free shipping as pills without one. Without the list (a gateway that predates it) the
 *   code is one row with «Fjern», as before.
 * - A gift line: «GAVE» over its name, «Følger med kjøpet ditt · 1 stk», its
 *   price struck through and «Gratis»; no steppers, no ×.
 * - «Du sparer» a plain row between «Frakt» and «Totalt»; «Totalt» under a line.
 * - «Til kassen» only for a brand that takes more than Vipps.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'

const SPONSOR = 5
const rate = (amount: number) => ({ id: 'r', name: 'Posten', price: { amount: amount * 0.8, amount_incl_taxes: amount, currency_code: 'NOK' } })
const DRESS = { id: 'd', productId: 100, sponsorId: SPONSOR, brand: 'Merke', name: 'Kjole', quantity: 1, unitPrice: 1199, currency: 'NOK', imageUrl: '' }
const GIFT = { id: 'g', productId: 42, sponsorId: SPONSOR, brand: 'Merke', name: 'Veske', quantity: 1, unitPrice: 179, discount: 179, currency: 'NOK', imageUrl: '' }
const GIFT_CODE = { ref: '11', source: 'CAMPAIGN', campaignId: 5, amount: 179, giftProductIds: [42], freeShipping: false }
const SHIP_CODE = { ref: '12', source: 'CAMPAIGN', campaignId: 5, amount: 0, giftProductIds: [], freeShipping: true }
const CODE_SHIPPING = { source: 'CODE', title: 'Gratis frakt', amount: 59, currency: 'NOK' }

type CartEl = HTMLElement & Record<string, any>

async function cart(items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}, methods: string[] | null = ['Vipps']): Promise<CartEl> {
  const el = await mount<CartEl>('vio-cart')
  el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items, ...extra }]])
  el.itemCount = items.reduce((n, i) => n + Number(i.quantity), 0)
  el.availableMethods = methods
  el.open = true
  await settle(el)
  return el
}
/** A cart with the campaign's set: the dress, the gift, a gift code and a free-shipping code. */
const withTheSet = (extra: Record<string, unknown> = {}) =>
  cart([{ ...DRESS, shipping: rate(59) }, GIFT], {
    discountSource: 'CAMPAIGN',
    discountCampaignId: 5,
    appliedCodes: [GIFT_CODE, SHIP_CODE],
    shippingDiscounts: [CODE_SHIPPING],
    ...extra,
  })

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
const $ = (el: HTMLElement, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)
const $$ = (el: HTMLElement, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)]
/** The pills, as they read: «title value». */
const pills = (el: HTMLElement) => $$(el, '.discount-pill').map((n) => text(n))
const xOf = (pill: HTMLElement) => pill.querySelector<HTMLButtonElement>('.discount-pill-remove')
/** The ways to pay, held back until the test lets them come (or fail): every lookup in flight answers then. */
function methodsOnTheirWay(how: 'answer' | 'fail' = 'answer'): (value: unknown) => void {
  const waiting: Array<{ resolve: (v: unknown) => void; reject: (e: unknown) => void }> = []
  vi.mocked(Vio.checkout.getAvailablePaymentMethods).mockImplementation(
    () => new Promise((resolve, reject) => waiting.push({ resolve, reject })) as any,
  )
  return (value) => {
    for (const w of waiting.splice(0)) how === 'fail' ? w.reject(value) : w.resolve(value)
  }
}

beforeEach(() => {
  vi.spyOn(Vio.checkout, 'getAvailablePaymentMethods').mockResolvedValue([{ name: 'Vipps' }] as any)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio.cart, 'waitForCartMutations').mockResolvedValue(undefined as any)
})

afterEach(() => {
  unmountAll()
  vi.restoreAllMocks()
})

describe('«Dine rabatter»: a pill per code', () => {
  it('the gift code and the free-shipping code, each its own pill, with its amount and its ×', async () => {
    const el = await withTheSet()
    expect(text($(el, '.discount-list-heading'))).toBe('Dine rabatter')
    expect(pills(el)).toEqual(['Gratis gave −179 Kr', 'Gratis frakt −59 Kr'])
    const [gift, shipping] = $$(el, '.discount-pill')
    expect(gift!.getAttribute('part')).toBe('discount-pill discount-pill-gift')
    expect(shipping!.getAttribute('part')).toBe('discount-pill discount-pill-shipping')
    expect(xOf(gift!)!.getAttribute('aria-label')).toBe('Fjern gave-rabatt')
    expect(xOf(shipping!)!.getAttribute('aria-label')).toBe('Fjern gratis frakt')
    expect(xOf(gift!)!.getAttribute('data-vio-cta')).toBe('discount_remove')
    expect(xOf(gift!)!.getAttribute('part')).toBe('discount-pill-remove')
    // Rows are what the old look had: none here.
    expect($(el, '.discount-entry')).toBeNull()
  })

  it('a code that takes money off: its text when the shopper may see it, else «Kampanjekode» — with its amount', async () => {
    const el = await cart([{ ...DRESS, discount: 120 }], {
      discountCode: 'SOMMER10',
      appliedCodes: [{ ref: '7', source: 'CODE', code: 'SOMMER10', amount: 120, giftProductIds: [], freeShipping: false }],
    })
    expect(pills(el)).toEqual(['SOMMER10 −120 Kr'])
    expect(xOf($(el, '.discount-pill')!)!.getAttribute('aria-label')).toBe('Fjern rabattkoden SOMMER10')
    unmountAll()

    const hidden = await cart([{ ...DRESS, discount: 120 }], {
      discountSource: 'CAMPAIGN',
      appliedCodes: [{ ref: '8', source: 'CAMPAIGN', campaignId: 5, amount: 120, giftProductIds: [], freeShipping: false }],
    })
    expect(pills(hidden)).toEqual(['Kampanjekode −120 Kr'])
  })

  it('the brand\'s promotion and the campaign\'s free shipping: pills without a ×', async () => {
    const el = await cart(
      [{ ...DRESS, discount: 299.75, promotionId: 'p' }],
      {
        promotions: [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 299.75, currency: 'NOK' }],
        shippingDiscounts: [{ source: 'CAMPAIGN', title: null, amount: 49, currency: 'NOK' }],
        appliedCodes: [],
      },
    )
    expect(pills(el)).toEqual(['PARTY25 −299,75 Kr', 'Gratis frakt −49 Kr'])
    expect($(el, '.discount-pill-remove')).toBeNull()
  })

  it('a cart whose code the list does not name yet: one pill for it, without a × — a pill never takes the whole discount off', async () => {
    const el = await cart([{ ...DRESS, discount: 120 }], { discountCode: 'SOMMER10', appliedCodes: [] })
    expect(pills(el)).toEqual(['SOMMER10 −120 Kr'])
    expect(xOf($(el, '.discount-pill')!)).toBeNull()
  })

  it('«Ingen aktive rabatter» when the block shows only locked promotions; no block at all without any', async () => {
    const hint = [{ id: 'p', title: 'PARTY25', percentage: 25, itemsMissing: 1, amountMissing: 0, potentialSaving: 449.5, currency: 'NOK' }]
    const el = await cart([DRESS], { appliedCodes: [], promotionHints: hint })
    expect(text($(el, '.discount-none'))).toBe('Ingen aktive rabatter')
    expect($(el, '.discount-none')!.getAttribute('part')).toBe('discount-none')
    expect(text($(el, '.discount-entry.is-locked .discount-entry-detail'))).toBe('Legg til én vare til for å låse opp 25 % rabatt.')
    unmountAll()

    const none = await cart([DRESS], { appliedCodes: [] })
    expect($(none, '.discount-list')).toBeNull()
    expect(none.shadowRoot!.textContent).not.toContain('Ingen aktive rabatter')
  })
})

describe('a pill\'s × takes off only its code', () => {
  it('by its ref, on its cart — the other code is not asked about', async () => {
    let done!: (v: unknown) => void
    const byRef = vi.spyOn(Vio.cart, 'removeAppliedCode').mockImplementation(() => new Promise((resolve) => (done = resolve)) as any)
    const all = vi.spyOn(Vio.cart, 'removeDiscountCode')
    const el = await withTheSet()
    const [gift, shipping] = $$(el, '.discount-pill')
    xOf(gift!)!.click()
    await settle(el)

    expect(byRef).toHaveBeenCalledTimes(1)
    expect(byRef).toHaveBeenCalledWith(SPONSOR, '11')
    expect(all).not.toHaveBeenCalled()
    // While it comes off: that pill says so, and no × takes another tap.
    const [giftNow, shippingNow] = $$(el, '.discount-pill')
    expect(giftNow!.classList.contains('is-removing')).toBe(true)
    expect(xOf(giftNow!)!.getAttribute('aria-busy')).toBe('true')
    expect(xOf(giftNow!)!.disabled).toBe(true)
    expect(xOf(shippingNow!)!.disabled).toBe(true)
    xOf(shippingNow!)!.click()
    expect(byRef).toHaveBeenCalledTimes(1)

    done({ removed: true, status: 'removed' })
    // The cart says what is left: the free-shipping code alone.
    el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [{ ...DRESS, shipping: rate(59) }], discountSource: 'CAMPAIGN', appliedCodes: [SHIP_CODE], shippingDiscounts: [CODE_SHIPPING] }]])
    el.itemCount = 1
    await settle(el)
    await settle(el)
    expect(pills(el)).toEqual(['Gratis frakt −59 Kr'])
    expect(xOf($(el, '.discount-pill')!)!.disabled).toBe(false)
    void shipping
  })

  it('it could not be taken off: said under the pills, and the × is there again', async () => {
    vi.spyOn(Vio.cart, 'removeAppliedCode').mockResolvedValue({ removed: false, status: 'refused' } as any)
    const el = await withTheSet()
    xOf($$(el, '.discount-pill')[1]!)!.click()
    await settle(el)
    await settle(el)
    expect(text($(el, '.discount-pill-error'))).toBe('Rabattkoden kunne ikke fjernes. Prøv igjen.')
    expect($(el, '.discount-pill-error')!.getAttribute('role')).toBe('alert')
    expect(pills(el)).toEqual(['Gratis gave −179 Kr', 'Gratis frakt −59 Kr'])
    expect(xOf($$(el, '.discount-pill')[1]!)!.disabled).toBe(false)
  })
})

describe('a code that takes money off or gives a gift AND frees the shipping: two pills (Angelo, 2026-12-11)', () => {
  /** A typed code: 240 off the dress and the delivery free. */
  const MONEY_AND_SHIPPING = { ref: '21', source: 'CODE', code: 'SOMMER20', amount: 240, giftProductIds: [], freeShipping: true }
  /** The campaign's code: the bag given away and the delivery free. */
  const GIFT_AND_SHIPPING = { ref: '22', source: 'CAMPAIGN', campaignId: 5, amount: 179, giftProductIds: [42], freeShipping: true }
  const withMoneyAndShipping = (code: Record<string, unknown> = MONEY_AND_SHIPPING) =>
    cart([{ ...DRESS, discount: 240, shipping: rate(59) }], { discountCode: code.code, appliedCodes: [code], shippingDiscounts: [CODE_SHIPPING] })
  const withGiftAndShipping = () =>
    cart([{ ...DRESS, shipping: rate(59) }, GIFT], { discountSource: 'CAMPAIGN', discountCampaignId: 5, appliedCodes: [GIFT_AND_SHIPPING], shippingDiscounts: [CODE_SHIPPING] })
  const saved = (el: HTMLElement) => text($(el, '.savings-row'))

  it('the money and the shipping, each its own pill with its amount and its own ×', async () => {
    const el = await withMoneyAndShipping()
    expect(pills(el)).toEqual(['SOMMER20 −240 Kr', 'Gratis frakt −59 Kr'])
    const [money, shipping] = $$(el, '.discount-pill')
    expect(money!.getAttribute('part')).toBe('discount-pill discount-pill-code')
    expect(shipping!.getAttribute('part')).toBe('discount-pill discount-pill-shipping')
    expect(xOf(money!)!.getAttribute('aria-label')).toBe('Fjern rabattkoden SOMMER20')
    expect(xOf(shipping!)!.getAttribute('aria-label')).toBe('Fjern gratis frakt')
  })

  it('a campaign\'s code the shopper may not see: «Kampanjekode» and «Gratis frakt»', async () => {
    const el = await withMoneyAndShipping({ ref: '23', source: 'CAMPAIGN', campaignId: 5, amount: 240, giftProductIds: [], freeShipping: true })
    expect(pills(el)).toEqual(['Kampanjekode −240 Kr', 'Gratis frakt −59 Kr'])
    expect($$(el, '.discount-pill-remove')).toHaveLength(2)
  })

  it('the gift and the shipping: «Gratis gave» and «Gratis frakt», each with its ×', async () => {
    const el = await withGiftAndShipping()
    expect(pills(el)).toEqual(['Gratis gave −179 Kr', 'Gratis frakt −59 Kr'])
    const [gift, shipping] = $$(el, '.discount-pill')
    expect(xOf(gift!)!.getAttribute('aria-label')).toBe('Fjern gave-rabatt')
    expect(xOf(shipping!)!.getAttribute('aria-label')).toBe('Fjern gratis frakt')
  })

  for (const [which, at] of [['the money pill', 0], ['the shipping pill', 1]] as const) {
    it(`the × on ${which} takes the whole code off — one removal by its ref — and both pills go`, async () => {
      let done!: (v: unknown) => void
      const byRef = vi.spyOn(Vio.cart, 'removeAppliedCode').mockImplementation(() => new Promise((resolve) => (done = resolve)) as any)
      const all = vi.spyOn(Vio.cart, 'removeDiscountCode')
      const el = await withMoneyAndShipping()
      xOf($$(el, '.discount-pill')[at]!)!.click()
      await settle(el)

      expect(byRef).toHaveBeenCalledTimes(1)
      expect(byRef).toHaveBeenCalledWith(SPONSOR, '21')
      expect(all).not.toHaveBeenCalled()
      // Both are the one code: both say it is coming off, and neither × takes another tap.
      const now = $$(el, '.discount-pill')
      expect(now.map((pill) => pill.classList.contains('is-removing'))).toEqual([true, true])
      expect(now.map((pill) => xOf(pill)!.disabled)).toEqual([true, true])
      xOf(now[1 - at]!)!.click()
      expect(byRef).toHaveBeenCalledTimes(1)

      done({ removed: true, status: 'removed' })
      el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [{ ...DRESS, shipping: rate(59) }], appliedCodes: [], shippingDiscounts: [] }]])
      await settle(el)
      await settle(el)
      expect(pills(el)).toEqual([])
      expect($(el, '.discount-list')).toBeNull()
    })
  }

  it('the gift and shipping code: the × on its shipping pill takes the code off by its ref', async () => {
    const byRef = vi.spyOn(Vio.cart, 'removeAppliedCode').mockResolvedValue({ removed: true, status: 'removed' } as any)
    const el = await withGiftAndShipping()
    xOf($$(el, '.discount-pill')[1]!)!.click()
    await settle(el)
    expect(byRef).toHaveBeenCalledTimes(1)
    expect(byRef).toHaveBeenCalledWith(SPONSOR, '22')
  })

  it('«Du sparer» does not change: each amount once — 240 + 59 = 299 Kr, as with the two as separate codes', async () => {
    const one = await withMoneyAndShipping()
    expect(saved(one)).toBe('Du sparer 299 Kr')
    unmountAll()

    const two = await cart([{ ...DRESS, discount: 240, shipping: rate(59) }], {
      discountCode: 'SOMMER20',
      appliedCodes: [
        { ref: '31', source: 'CODE', code: 'SOMMER20', amount: 240, giftProductIds: [], freeShipping: false },
        { ref: '32', source: 'CODE', code: 'FRAKT', amount: 0, giftProductIds: [], freeShipping: true },
      ],
      shippingDiscounts: [CODE_SHIPPING],
    })
    expect(pills(two)).toEqual(['SOMMER20 −240 Kr', 'Gratis frakt −59 Kr'])
    expect(saved(two)).toBe('Du sparer 299 Kr')
  })

  it('«Du sparer» with the gift and shipping code: 179 + 59 = 238 Kr, the pills\' two amounts', async () => {
    const el = await withGiftAndShipping()
    expect(saved(el)).toBe('Du sparer 238 Kr')
  })

  it('a code that only frees the shipping: its shipping pill alone, as before', async () => {
    const el = await cart([{ ...DRESS, shipping: rate(59) }], { discountSource: 'CAMPAIGN', appliedCodes: [SHIP_CODE], shippingDiscounts: [CODE_SHIPPING] })
    expect(pills(el)).toEqual(['Gratis frakt −59 Kr'])
  })
})

describe('a gateway that does not list the codes one by one', () => {
  it('the code is one row with «Fjern», as before — no pills', async () => {
    const remove = vi.spyOn(Vio.cart, 'removeDiscountCode').mockResolvedValue({ removed: true, carts: [] } as any)
    const byRef = vi.spyOn(Vio.cart, 'removeAppliedCode')
    // The field reads the code from the cart manager.
    vi.spyOn(Vio.cart, 'discountSourceForSponsor').mockReturnValue('CAMPAIGN')
    const el = await cart([{ ...DRESS, shipping: rate(59) }, GIFT], { discountSource: 'CAMPAIGN', discountCampaignId: 5, shippingDiscounts: [CODE_SHIPPING] })
    expect($(el, '.discount-pill')).toBeNull()
    const row = $(el, '.discount-list .discount-entry.is-code')!
    expect(row).not.toBeNull()
    expect(text(row.querySelector('.discount-entry-title'))).toBe('Kampanjekode')
    const fjern = row.querySelector<HTMLButtonElement>('.discount-remove')!
    expect(text(fjern)).toBe('Fjern')
    fjern.click()
    await settle(el)
    expect(remove).toHaveBeenCalledWith(SPONSOR)
    expect(byRef).not.toHaveBeenCalled()
  })

  it('the rest of the new look still applies: the gift line, «Du sparer» and «Totalt»', async () => {
    const el = await cart([{ ...DRESS, shipping: rate(59) }, GIFT], { discountSource: 'CAMPAIGN', shippingDiscounts: [CODE_SHIPPING] })
    expect(text($(el, '.item.is-gift .gift-badge'))).toBe('GAVE')
    expect(text($(el, '.savings-row'))).toBe('Du sparer 238 Kr')
    expect($(el, '.total-row .total-label')).not.toBeNull()
  })
})

describe('the gift line', () => {
  it('«GAVE» over its name, «Følger med kjøpet ditt · 1 stk», its price struck through and «Gratis» — no steppers, no ×', async () => {
    const el = await withTheSet()
    const gift = $(el, '.item.is-gift')!
    expect(gift.getAttribute('part')).toBe('cart-gift-line')
    const badge = gift.querySelector('.gift-badge')!
    expect(text(badge)).toBe('GAVE')
    expect(badge.getAttribute('part')).toBe('cart-gift-badge')
    expect(badge.querySelector('svg')).not.toBeNull()
    expect(text(gift.querySelector('.item-name'))).toBe('Veske')
    expect(text(gift.querySelector('.gift-meta'))).toBe('Følger med kjøpet ditt · 1 stk')
    expect(gift.querySelector('.gift-meta')!.getAttribute('part')).toBe('cart-gift-meta')
    expect(text(gift.querySelector('.item-price s'))).toBe('179 Kr')
    expect(text(gift.querySelector('.item-price .net-price'))).toBe('Gratis')
    expect(gift.querySelector('.qty-btn, [data-vio-cta="remove"], [data-vio-cta="quantity_plus"]')).toBeNull()
    // The brand line is not repeated over a gift; the line beside it is drawn as always.
    expect(gift.querySelector('.item-brand')).toBeNull()
    const dress = $$(el, '.item').find((n) => !n.classList.contains('is-gift'))!
    expect(dress.querySelector('[data-vio-cta="quantity_plus"]')).not.toBeNull()
    expect(dress.querySelector('[data-vio-cta="remove"]')).not.toBeNull()
  })

  it('with two units: «−» stays — the way back to one — and the line says why', async () => {
    const adjust = vi.spyOn(Vio.cart, 'adjustQuantity').mockImplementation(() => {})
    const el = await cart([DRESS, { ...GIFT, quantity: 2, discount: 358 }])
    const gift = $(el, '.item.is-gift')!
    expect(text(gift.querySelector('.gift-meta'))).toBe('Følger med kjøpet ditt · 2 stk')
    expect(text(gift.querySelector('.item-note'))).toBe('Du kan bare få én gave per bestilling. Reduser antallet og prøv igjen.')
    expect(gift.querySelector('[data-vio-cta="quantity_plus"], [data-vio-cta="remove"]')).toBeNull()
    const minus = gift.querySelector<HTMLButtonElement>('[data-vio-cta="quantity_minus"]')!
    expect(minus.disabled).toBe(false)
    minus.click()
    expect(adjust).toHaveBeenCalledWith('g', SPONSOR, -1)
  })
})

describe('the totals', () => {
  it('«Du sparer» a plain row between «Frakt» and «Totalt»; «Totalt» its label and its value', async () => {
    const el = await withTheSet()
    const order = $$(el, '.summary > div').map((n) => n.className)
    expect(order.slice(-3)).toEqual(['shipping-row', 'savings-row', 'total-row'])
    expect(text($(el, '.savings-row'))).toBe('Du sparer 238 Kr')
    expect($(el, '.savings-row')!.getAttribute('part')).toBe('cart-savings')
    expect(text($(el, '.total-row .total-label'))).toBe('Totalt')
    expect(text($(el, '.total-row .total-value'))).toBe('1 199 Kr')
  })

  it('«fra» stays where the shipping is not chosen yet', async () => {
    const el = await cart([{ ...DRESS, availableShippings: [rate(49), rate(99)] }], { appliedCodes: [] })
    expect(text($(el, '.total-row'))).toBe('Totalt fra 1 248 Kr')
  })
})

describe('the text under the total', () => {
  const hint = (el: HTMLElement) => text($(el, '.shipping-hint'))
  const withCodeShipping = (items: Array<Record<string, unknown>>, methods: string[] | null = ['Vipps', 'Klarna'], off = 59) =>
    cart(items, { appliedCodes: [SHIP_CODE], shippingDiscounts: [{ ...CODE_SHIPPING, amount: off }] }, methods)

  it('a code\'s free shipping that leaves every delivery still to pick at 0: the total is exact — no «fra», no sentence', async () => {
    for (const shipping of [
      { availableShippings: [rate(59)] },
      { availableShippings: [rate(59), rate(59)] },
      { shipping: rate(59), availableShippings: [rate(39), rate(59)] },
    ]) {
      const el = await withCodeShipping([{ ...DRESS, ...shipping }])
      expect(text($(el, '.total-row')), JSON.stringify(shipping)).toBe('Totalt 1 199 Kr')
      expect($(el, '.shipping-hint'), JSON.stringify(shipping)).toBeNull()
      unmountAll()
    }
  })

  it('a code that only frees the cheapest delivery: a dearer one is left — the total stays «fra», and the sentence too', async () => {
    const el = await withCodeShipping([{ ...DRESS, availableShippings: [rate(59), rate(99)] }])
    expect(text($(el, '.shipping-row .shipping-before'))).toBe('fra 59 Kr')
    expect(text($(el, '.total-row'))).toBe('Totalt fra 1 199 Kr')
    expect(hint(el)).toBe('Frakt velger du i Vipps eller i neste steg.')
  })

  it('the chosen delivery free, a dearer one still to pick: the sentence stays', async () => {
    const el = await withCodeShipping([{ ...DRESS, shipping: rate(59), availableShippings: [rate(59), rate(99)] }])
    expect(text($(el, '.total-row'))).toBe('Totalt 1 199 Kr')
    expect(hint(el)).toBe('Frakt velger du i Vipps eller i neste steg.')
  })

  it('not sure: a delivery of unknown price, or none listed — as before', async () => {
    const unknown = await withCodeShipping([{ ...DRESS, availableShippings: [rate(59), { id: 'x', name: 'Hent selv' }] }])
    expect(hint(unknown)).toBe('Frakt velger du i Vipps eller i neste steg.')
    unmountAll()
    const none = await withCodeShipping([{ ...DRESS }])
    expect($(none, '.shipping-hint')).not.toBeNull()
  })

  it('a free shipping that is not a code\'s (the brand\'s promotion): as before', async () => {
    const el = await cart([{ ...DRESS, availableShippings: [rate(59)] }], {
      appliedCodes: [],
      shippingDiscounts: [{ source: 'PROMOTION', title: 'Gratis frakt', amount: 59, currency: 'NOK' }],
    }, ['Vipps', 'Klarna'])
    expect(hint(el)).toBe('Frakt velger du i Vipps eller i neste steg.')
  })

  it('two brands, only one with every delivery free: the sentence stays, the total «fra» as the other brand\'s is', async () => {
    const el = await mount<CartEl>('vio-cart')
    el.carts = new Map([
      [SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [{ ...DRESS, availableShippings: [rate(59)] }], appliedCodes: [SHIP_CODE], shippingDiscounts: [CODE_SHIPPING] }],
      [9, { sponsorId: 9, currency: 'NOK', items: [{ ...DRESS, id: 'o', sponsorId: 9, availableShippings: [rate(49), rate(99)] }], appliedCodes: [] }],
    ])
    el.itemCount = 2
    el.availableMethods = ['Vipps', 'Klarna']
    el.open = true
    await settle(el)
    expect(text($(el, '.total-row'))).toContain('fra')
    expect($(el, '.shipping-hint')).not.toBeNull()
  })

  it('a brand that only takes Vipps, its shipping not free: «Frakt velger du i Vipps.»', async () => {
    const el = await cart([{ ...DRESS, availableShippings: [rate(49), rate(99)] }], { appliedCodes: [] }, ['Vipps'])
    expect(hint(el)).toBe('Frakt velger du i Vipps.')
    unmountAll()
    // Not free for sure (a dearer delivery left): the same.
    const dearer = await withCodeShipping([{ ...DRESS, availableShippings: [rate(59), rate(99)] }], ['Vipps'])
    expect(hint(dearer)).toBe('Frakt velger du i Vipps.')
  })

  it('a brand that only takes Vipps, every delivery free by the code: no sentence', async () => {
    const el = await withCodeShipping([{ ...DRESS, availableShippings: [rate(59)] }], ['Vipps'])
    expect($(el, '.shipping-hint')).toBeNull()
  })

  it('a brand that takes more than Vipps, or ways not known yet: today\'s sentence', async () => {
    for (const methods of [['Vipps', 'Klarna'], null]) {
      const el = await cart([{ ...DRESS, availableShippings: [rate(49)] }], { appliedCodes: [] }, methods)
      expect(hint(el), String(methods)).toBe('Frakt velger du i Vipps eller i neste steg.')
      unmountAll()
    }
  })
})

describe('the rest of the cart, as the design has it', () => {
  /** The declarations of every rule of the cart's styles whose selector list names `selector`, in order. */
  const rules = (selector: string): string[] => {
    const css = ([(customElements.get('vio-cart') as any).styles].flat(Infinity).map((x: any) => x.cssText).join('\n') as string)
      .replace(/\/\*[\s\S]*?\*\//g, '')
    const found: string[] = []
    for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if ((selectors ?? '').split(',').some((one) => one.trim() === selector)) found.push((body ?? '').replace(/\s+/g, ' '))
    }
    return found
  }
  /** The first of them. */
  const rule = (selector: string): string => {
    const found = rules(selector)
    if (found.length === 0) throw new Error(`no rule ${selector}`)
    return found[0]!
  }

  it('title 22 px, photo 72 px, name 13 px / 400, quantity buttons 28 px, brand 10 px', () => {
    expect(rule('.heading')).toContain('font-size: 22px')
    expect(rule('.item')).toContain('grid-template-columns: 72px 1fr')
    expect(rule('.item-name')).toContain('font-size: 13px')
    expect(rule('.item-name')).toContain('font-weight: 400')
    expect(rule('.qty-btn')).toContain('width: 28px')
    expect(rule('.qty-btn')).toContain('height: 28px')
    expect(rule('.sponsor-label')).toContain('font-size: 10px')
    expect(rule('.sponsor-label')).toContain('font-weight: 600')
  })

  it('the brand\'s letter-spacing and the quantity buttons\' border follow their theme tokens', () => {
    expect(rule('.sponsor-label')).toContain('letter-spacing: var(--vio-cart-brand-tracking, var(--vio-tracking-label')
    expect(rule('.qty-btn')).toContain('border: 1px solid var(--vio-cart-qty-border, var(--vio-color-border')
    expect(rule('.qty-btn:disabled:hover')).toContain('var(--vio-cart-qty-border, var(--vio-color-border')
  })

  it('the brand and every struck price — a line\'s, a gift\'s, «Frakt»\'s «fra 59 Kr» — follow the theme\'s tertiary text colour', () => {
    expect(rule('.sponsor-label')).toContain('var(--vio-cart-brand-color, var(--vio-color-text-tertiary')
    expect(rule('.item .list-price')).toContain('color: var(--vio-cart-before-color, var(--vio-color-text-tertiary')
    expect(rule('.shipping-row .shipping-before')).toContain('color: var(--vio-cart-before-color, var(--vio-color-text-tertiary')
    // A gift's keeps its own size, and the same grey: no colour of its own over the line's.
    expect(rule('.item.is-gift .list-price')).toContain('font-size: 11px')
    expect(rule('.item.is-gift .list-price')).not.toContain('color')
  })

  it('«Sum», «Rabatt», «Frakt», «Dine rabatter» and a gift\'s note follow the theme\'s secondary text colour', () => {
    expect(rule('.subtotal-label')).toContain('color: var(--vio-cart-label-color, var(--vio-color-text-secondary')
    expect(rule('.gift-meta')).toContain('color: var(--vio-cart-label-color, var(--vio-color-text-secondary')
    expect(rule('.summary .discount-list.is-pills .discount-list-heading')).toContain('color: var(--vio-cart-label-color, var(--vio-color-text-secondary')
  })

  it('a page with the SDK\'s own greys: the design\'s — #5f5f5f for the brand and the labels, #6b6b6b for the struck prices', async () => {
    const el = await withTheSet()
    const drawer = $(el, '.drawer')!
    expect(drawer.style.getPropertyValue('--vio-cart-brand-color').trim()).toBe('#5f5f5f')
    expect(drawer.style.getPropertyValue('--vio-cart-before-color').trim()).toBe('#6b6b6b')
    expect(drawer.style.getPropertyValue('--vio-cart-label-color').trim()).toBe('#5f5f5f')
    expect(drawer.style.getPropertyValue('--vio-cart-brand-tracking').trim()).toBe('0.14em')
    expect(drawer.style.getPropertyValue('--vio-cart-qty-border').trim()).toBe('#d6d6d6')
  })

  it('…and the same where the page\'s tertiary colour is the SDK\'s default', async () => {
    const el = await mount<CartEl>('vio-cart')
    el.style.setProperty('--vio-color-text-tertiary', '#999999')
    el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS] }]])
    el.itemCount = 1
    el.open = true
    await settle(el)
    expect($(el, '.drawer')!.style.getPropertyValue('--vio-cart-before-color').trim()).toBe('#6b6b6b')
  })

  it('a page that themed its tertiary colour keeps it: no design grey is set over it', async () => {
    const el = await mount<CartEl>('vio-cart')
    el.style.setProperty('--vio-color-text-tertiary', '#123456')
    el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS] }]])
    el.itemCount = 1
    el.open = true
    await settle(el)
    const drawer = $(el, '.drawer')!
    expect(drawer.style.getPropertyValue('--vio-cart-brand-color')).toBe('')
    expect(drawer.style.getPropertyValue('--vio-cart-before-color')).toBe('')
    // The secondary colour it kept still gets the design's grey.
    expect(drawer.style.getPropertyValue('--vio-cart-label-color').trim()).toBe('#5f5f5f')
  })

  it('a page that themed its secondary colour keeps it on the labels', async () => {
    const el = await mount<CartEl>('vio-cart')
    el.style.setProperty('--vio-color-text-secondary', '#445566')
    el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS] }]])
    el.itemCount = 1
    el.open = true
    await settle(el)
    const drawer = $(el, '.drawer')!
    expect(drawer.style.getPropertyValue('--vio-cart-label-color')).toBe('')
    expect(drawer.style.getPropertyValue('--vio-cart-before-color').trim()).toBe('#6b6b6b')
  })

  it('a page that themed its border colour or its label tracking keeps them; the tokens it kept still get the design\'s', async () => {
    const el = await mount<CartEl>('vio-cart')
    el.style.setProperty('--vio-color-border', '#abcdef')
    el.style.setProperty('--vio-tracking-label', '2px')
    el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS] }]])
    el.itemCount = 1
    el.open = true
    await settle(el)
    const drawer = $(el, '.drawer')!
    expect(drawer.style.getPropertyValue('--vio-cart-qty-border')).toBe('')
    expect(drawer.style.getPropertyValue('--vio-cart-brand-tracking')).toBe('')
    expect(drawer.style.getPropertyValue('--vio-cart-brand-color').trim()).toBe('#5f5f5f')
  })
})

describe('«Du sparer»: the sum of what the cart shows the shopper saves (Angelo, 2026-12-11)', () => {
  /** A product the shop cut: 279 → 209. */
  const MASCARA = { id: 'm', productId: 200, sponsorId: SPONSOR, brand: 'Merke', name: 'Mascara', quantity: 1, unitPrice: 209, compareAtPrice: 279, currency: 'NOK', imageUrl: '' }
  const BRUSH = { ...GIFT, id: 'b', name: 'Børste' }
  const OTHER = 6
  const saved = (el: HTMLElement) => text($(el, '.savings-row'))
  /** The drawer with several brands' carts. */
  async function brands(carts: Array<Record<string, unknown> & { sponsorId: number; items: Array<Record<string, unknown>> }>): Promise<CartEl> {
    const el = await mount<CartEl>('vio-cart')
    el.carts = new Map(carts.map((c) => [c.sponsorId, { currency: 'NOK', ...c }]))
    el.itemCount = carts.reduce((n, c) => n + c.items.reduce((m, i) => m + Number(i.quantity), 0), 0)
    el.availableMethods = ['Vipps']
    el.open = true
    await settle(el)
    return el
  }

  it('the mockup: the cut, the gift and the shipping, 70 + 179 + 59 = 308 Kr', async () => {
    const el = await cart([{ ...MASCARA, shipping: rate(59) }, BRUSH], {
      discountSource: 'CAMPAIGN',
      appliedCodes: [GIFT_CODE, SHIP_CODE],
      shippingDiscounts: [CODE_SHIPPING],
    })
    expect(saved(el)).toBe('Du sparer 308 Kr')
  })

  it('the gift taken off: the cut and the shipping, 70 + 59 = 129 Kr', async () => {
    const el = await cart([{ ...MASCARA, shipping: rate(59) }], {
      discountSource: 'CAMPAIGN',
      appliedCodes: [SHIP_CODE],
      shippingDiscounts: [CODE_SHIPPING],
    })
    expect(saved(el)).toBe('Du sparer 129 Kr')
  })

  it('a rate not known yet: the free shipping its pill shows counts all the same, 308 Kr', async () => {
    const el = await cart([MASCARA, BRUSH], {
      discountSource: 'CAMPAIGN',
      appliedCodes: [GIFT_CODE, SHIP_CODE],
      shippingDiscounts: [CODE_SHIPPING],
    })
    expect(text($(el, '.shipping-row'))).toBe('Frakt Beregnes i kassen')
    expect(pills(el)).toEqual(['Gratis gave −179 Kr', 'Gratis frakt −59 Kr'])
    expect(saved(el)).toBe('Du sparer 308 Kr')
  })

  it('two brands, one without a rate: each brand\'s free shipping counts, 70 + 59 + 49 = 178 Kr', async () => {
    const el = await brands([
      { sponsorId: SPONSOR, items: [{ ...MASCARA, shipping: rate(59) }], appliedCodes: [SHIP_CODE], shippingDiscounts: [CODE_SHIPPING] },
      { sponsorId: OTHER, items: [{ ...DRESS, id: 'o', sponsorId: OTHER }], shippingDiscounts: [{ source: 'CAMPAIGN', title: null, amount: 49, currency: 'NOK' }] },
    ])
    expect(saved(el)).toBe('Du sparer 178 Kr')
  })

  it('a 0 kr delivery next to a 59 one: the 59 the server frees counts, 70 + 59 = 129 Kr', async () => {
    const el = await cart([{ ...MASCARA, availableShippings: [rate(0), { ...rate(59), id: 'home' }] }], {
      appliedCodes: [SHIP_CODE],
      shippingDiscounts: [CODE_SHIPPING],
    })
    expect(pills(el)).toEqual(['Gratis frakt −59 Kr'])
    expect(saved(el)).toBe('Du sparer 129 Kr')
  })

  it('deliveries of 39 and 79 with the server freeing 79: 79 counts, as its pill says, 70 + 79 = 149 Kr', async () => {
    const el = await cart([{ ...MASCARA, availableShippings: [rate(39), { ...rate(79), id: 'home' }] }], {
      appliedCodes: [SHIP_CODE],
      shippingDiscounts: [{ ...CODE_SHIPPING, amount: 79 }],
    })
    expect(pills(el)).toEqual(['Gratis frakt −79 Kr'])
    expect(saved(el)).toBe('Du sparer 149 Kr')
  })

  it('a line without a før-pris: only the gift and the shipping, 179 + 59 = 238 Kr', async () => {
    const el = await withTheSet()
    expect(saved(el)).toBe('Du sparer 238 Kr')
  })

  it('two units of the cut product: the cut twice, 140 + 179 + 59 = 378 Kr', async () => {
    const el = await cart([{ ...MASCARA, quantity: 2, shipping: rate(59) }, BRUSH], {
      appliedCodes: [GIFT_CODE, SHIP_CODE],
      shippingDiscounts: [CODE_SHIPPING],
    })
    expect(saved(el)).toBe('Du sparer 378 Kr')
  })

  it('a gift with a før-pris of its own counts what its line strikes: 249 → «Gratis», 70 + 179 = 249 Kr', async () => {
    const el = await cart([{ ...BRUSH, compareAtPrice: 249 }], { appliedCodes: [GIFT_CODE] })
    expect(text($(el, '.item.is-gift .list-price s'))).toBe('249 Kr')
    expect(saved(el)).toBe('Du sparer 249 Kr')
  })

  it('a 100 % code on two cut units: both cuts and the code, 140 + 418 = 558 Kr', async () => {
    const el = await cart([{ ...MASCARA, quantity: 2, discount: 418 }], { discountCode: 'ALT', appliedCodes: [] })
    expect(saved(el)).toBe('Du sparer 558 Kr')
  })

  it('a line of two with one unit given away, the codes not listed: what the line strikes (498 → 179) — the same as with them listed', async () => {
    // 70 (the mascara) + 2 × 70 + 179 (the brush: 498 struck, 179 paid) + 59.
    const brush = { ...BRUSH, quantity: 2, compareAtPrice: 249 }
    const unlisted = await cart([{ ...MASCARA, shipping: rate(59) }, brush], { discountSource: 'CAMPAIGN', shippingDiscounts: [CODE_SHIPPING] })
    const brushLine = $$(unlisted, '.item').find((n) => text(n.querySelector('.item-name')) === 'Børste')!
    expect(text(brushLine.querySelector('.list-price s'))).toBe('498 Kr')
    expect(saved(unlisted)).toBe('Du sparer 448 Kr')
    unmountAll()
    const listed = await cart([{ ...MASCARA, shipping: rate(59) }, brush], {
      discountSource: 'CAMPAIGN',
      appliedCodes: [GIFT_CODE, SHIP_CODE],
      shippingDiscounts: [CODE_SHIPPING],
    })
    expect(saved(listed)).toBe('Du sparer 448 Kr')
  })

  it('a code on a cut line: the cut from the price before the code, then the code — never the code twice', async () => {
    // 279 → 209 by the shop, −20,90 by the code: 70 + 20,90.
    const el = await cart([{ ...MASCARA, discount: 20.9 }], { discountCode: 'TI', appliedCodes: [] })
    expect(saved(el)).toBe('Du sparer 90,90 Kr')
  })

  it('beside a brand that shows its lowest price: its line counts what it strikes — the lowest price, not the før-pris — less what it charges', async () => {
    vi.spyOn(Vio, 'priceDisplay').mockImplementation(((sponsorId: number) =>
      sponsorId === OTHER ? { showLowest: true, saveType: 'percent', infoNote: false } : null) as any)
    vi.spyOn(Vio, 'channelProducts').mockReturnValue([])
    const other = { ...DRESS, id: 'o', name: 'Kjole', sponsorId: OTHER, compareAtPrice: 1499, lowestPrice: 1299, discount: 100 }
    // 70 (the mascara's cut) + 1 299 − 1 099 (struck, charged): not 1 499 − 1 099.
    const el = await brands([
      { sponsorId: SPONSOR, items: [MASCARA] },
      { sponsorId: OTHER, items: [other], discountCode: 'HUNDRE' },
    ])
    const dress = $$(el, '.item').find((n) => text(n.querySelector('.item-name')) === 'Kjole')!
    expect(text(dress.querySelector('.list-price s'))).toBe('1 299 Kr')
    expect(text(dress.querySelector('.net-price'))).toBe('1 099 Kr')
    expect(saved(el)).toBe('Du sparer 270 Kr')
    unmountAll()
    // Its lowest price is not above the price: it strikes only the code's 100, and that is what counts.
    const flat = await brands([
      { sponsorId: SPONSOR, items: [MASCARA] },
      { sponsorId: OTHER, items: [{ ...other, lowestPrice: 1199 }], discountCode: 'HUNDRE' },
    ])
    const flatDress = $$(flat, '.item').find((n) => text(n.querySelector('.item-name')) === 'Kjole')!
    expect(text(flatDress.querySelector('.list-price s'))).toBe('1 199 Kr')
    expect(saved(flat)).toBe('Du sparer 170 Kr')
  })

  it('nothing saved: no row', async () => {
    const el = await cart([{ ...DRESS, shipping: rate(59) }], { appliedCodes: [] })
    expect($(el, '.savings-row')).toBeNull()
  })
})

describe('the cart\'s density, as the design has it (390 × 844: «Totalt» over the footer)', () => {
  const css = () => [(customElements.get('vio-cart') as any).styles].flat(Infinity).map((x: any) => x.cssText).join('\n') as string
  const declarations = (selector: string, within = css()): string[] => {
    const found: string[] = []
    for (const [, selectors, body] of within.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if ((selectors ?? '').split(',').some((one) => one.trim() === selector)) found.push((body ?? '').replace(/\s+/g, ' '))
    }
    return found
  }
  const phone = (): string => {
    const all = css()
    const start = all.indexOf('@media (max-width: 600px)')
    let depth = 0
    for (let i = all.indexOf('{', start); i < all.length; i++) {
      if (all[i] === '{') depth++
      if (all[i] === '}' && --depth === 0) return all.slice(all.indexOf('{', start) + 1, i)
    }
    throw new Error('no phone media query')
  }

  it('on a phone the sheet starts 78 px from the top (12% of a short screen), not 88% of the height', () => {
    const [drawer] = declarations('.drawer', phone())
    expect(drawer).toContain('top: min(78px, 12vh)')
    expect(drawer).toContain('bottom: 0')
    expect(drawer).not.toContain('height:')
  })

  it('the handle 9 px down and 36 × 4; the header 60 px with a 44 px close button', () => {
    expect(declarations('.handle', phone()).join(' ')).toContain('padding: 9px 0 0')
    expect(declarations('.handle::before', phone())[0]).toContain('width: 36px')
    expect(declarations('.handle::before', phone())[0]).toContain('height: 4px')
    const header = declarations('.header').join(' ')
    expect(header).toContain('box-sizing: border-box')
    expect(header).toContain('min-height: 60px')
    expect(header).toContain('padding: 4px 10px 4px')
    const close = declarations('.close').join(' ')
    expect(close).toContain('width: 44px')
    expect(close).toContain('height: 44px')
  })

  it('6 px under the brand and 12 px of line padding: 18 px to the first line; a gift 12 over, 16 under; no room under the last line', () => {
    expect(declarations('.sponsor-label')[0]).toContain('margin: 0 0 6px')
    expect(declarations('.item')[0]).toContain('padding: 12px 0;')
    expect(declarations('.item.is-gift')[0]).toContain('padding: 12px 0 16px')
    expect(declarations('.sponsor-group')[0]).toMatch(/padding: var\(--vio-space-md, 16px\) var\(--vio-space-lg, 24px\) 0;/)
    expect(declarations('.summary')[0]).toContain('padding: 16px var(--vio-space-lg, 24px) 20px')
  })

  it('«Sum», «Rabatt» and «Frakt» 13 px; «Sum»\'s amount 14 px / 700', () => {
    expect(declarations('.subtotal-row')[0]).toContain('font-size: 13px')
    expect(declarations('.discount-row')[0]).toContain('font-size: 13px')
    expect(declarations('.shipping-row')[0]).toContain('font-size: 13px')
    expect(declarations('.subtotal-value')[0]).toContain('font-size: 14px')
    expect(declarations('.subtotal-value')[0]).toContain('font-weight: 700')
    // «Totalt» as it was.
    expect(declarations('.total-label')[0]).toContain('font-size: 15px')
    expect(declarations('.total-value')[0]).toContain('font-size: 17px')
  })

  it('a gift\'s price is a column of its own on the right — the struck price over «Gratis» — in the middle of the line', async () => {
    const el = await withTheSet()
    const gift = $(el, '.item.is-gift')!
    const columns = [...gift.children]
    expect(columns.map((c) => c.className)).toEqual(['item-image', 'gift-text', 'item-price gift-price'])
    const price = columns[2]!
    expect(text(price.querySelector('.list-price s'))).toBe('179 Kr')
    expect(text(price.querySelector('.net-price'))).toBe('Gratis')
    // The note stays under the name, not beside the price.
    expect(columns[1]!.querySelector('.gift-meta')).not.toBeNull()
    expect(columns[1]!.querySelector('.item-price')).toBeNull()
    expect(declarations('.item.is-gift')[0]).toContain('grid-template-columns: 72px 1fr auto')
    const column = declarations('.gift-price')[0]
    expect(column).toContain('align-self: center')
    expect(column).toContain('flex-direction: column')
    expect(column).toContain('align-items: flex-end')
  })

  it('a product\'s name is never cut: it wraps', () => {
    for (const selector of ['.item-name', '.item.is-gift .item-name', '.gift-text']) {
      for (const body of declarations(selector)) {
        expect(body, selector).not.toMatch(/nowrap|ellipsis|line-clamp|overflow: hidden/)
      }
    }
  })
})

describe('«Til kassen»', () => {
  it('a brand that only takes Vipps: not drawn — its Vipps button is the way to pay', async () => {
    const el = await cart([DRESS], {}, ['Vipps'])
    expect($(el, '.checkout-btn')).toBeNull()
    expect($(el, '.vipps-btn, .vipps-btn-official')).not.toBeNull()
  })

  it('a brand that takes another way too: there, as always', async () => {
    for (const methods of [['Vipps', 'Klarna'], ['Vipps', 'Kustom'], ['Kustom'], ['Klarna']]) {
      const el = await cart([DRESS], {}, methods)
      expect($(el, '.checkout-btn'), methods.join('+')).not.toBeNull()
      unmountAll()
    }
  })

  it('its ways to pay not known (the lookup failed, or answered nothing): there, as always', async () => {
    const el = await cart([DRESS], {}, null)
    expect($(el, '.checkout-btn')).not.toBeNull()
  })

  it('while they load: not drawn — no flash of a button a Vipps-only brand then loses; there once they come, if the brand takes more', async () => {
    const answer = methodsOnTheirWay()
    const el = await mount<CartEl>('vio-cart')
    el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS] }]])
    el.itemCount = 1
    el.show()
    await settle(el)
    expect(el.methodsLoading).toBe(true)
    expect($(el, '.checkout-btn')).toBeNull()
    expect($(el, '.methods-pending')).not.toBeNull()
    answer([{ name: 'Vipps' }, { name: 'Klarna' }])
    await settle(el)
    await settle(el)
    expect($(el, '.checkout-btn')).not.toBeNull()
  })

  it('while they load for a Vipps-only brand: never drawn, before or after', async () => {
    const answer = methodsOnTheirWay()
    const el = await mount<CartEl>('vio-cart')
    el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS] }]])
    el.itemCount = 1
    el.show()
    await settle(el)
    expect($(el, '.checkout-btn')).toBeNull()
    answer([{ name: 'Vipps' }])
    await settle(el)
    await settle(el)
    expect($(el, '.checkout-btn')).toBeNull()
    expect($(el, '.vipps-btn, .vipps-btn-official')).not.toBeNull()
  })

  it('a lookup that fails after loading: there again, as for any brand whose ways are not known', async () => {
    const fail = methodsOnTheirWay('fail')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const el = await mount<CartEl>('vio-cart')
    el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS] }]])
    el.itemCount = 1
    el.show()
    await settle(el)
    expect($(el, '.checkout-btn')).toBeNull()
    fail(new Error('offline'))
    await settle(el)
    await settle(el)
    expect($(el, '.checkout-btn')).not.toBeNull()
  })

  it('another brand in the cart that takes more than Vipps keeps it', async () => {
    vi.spyOn(Vio, 'sponsorCommerce').mockImplementation(((id: number) =>
      id === 9 ? { commerce: { apiKey: 'k', paymentMethods: ['vipps', 'klarna'] } } : null) as any)
    const el = await mount<CartEl>('vio-cart')
    el.carts = new Map([
      [SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [DRESS] }],
      [9, { sponsorId: 9, currency: 'NOK', items: [{ ...DRESS, id: 'o', sponsorId: 9 }] }],
    ])
    el.itemCount = 2
    el.availableMethods = ['Vipps']
    el.open = true
    await settle(el)
    expect($(el, '.checkout-btn')).not.toBeNull()
  })
})
