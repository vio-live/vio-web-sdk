/**
 * Which ways to pay a cart with the brand's promotion may use (ADR-0044):
 * like a code, only those that take discounts — Commerce works the
 * discounted amount out for them; the others would charge list prices.
 */
import { describe, expect, it } from 'vitest'
import {
  cartCarriesCode,
  cartCarriesDiscount,
  cartDiscountIsPromotion,
  discountPartRow,
  discountTakersAreVippsOnly,
} from './discount.js'

const applied = [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 599.5 }]

describe('cartCarriesDiscount', () => {
  it('a code, or a campaign\'s code — as before', () => {
    expect(cartCarriesDiscount({ discountCode: 'VELKOMMEN10' })).toBe(true)
    expect(cartCarriesDiscount({ discountSource: 'CAMPAIGN' })).toBe(true)
    expect(cartCarriesDiscount({})).toBe(false)
    expect(cartCarriesDiscount(null)).toBe(false)
  })

  it('a promotion Commerce applied', () => {
    expect(cartCarriesDiscount({ promotions: applied, items: [{ discount: 299.75, promotionId: 'p' }] })).toBe(true)
    expect(cartCarriesDiscount({ promotions: applied })).toBe(true)
  })

  it('a line Commerce answered with a discount — the promotion that came with the last change, before the cart is read again', () => {
    expect(cartCarriesDiscount({ items: [{ discount: 299.75 }] })).toBe(true)
    expect(cartCarriesDiscount({ items: [{ discount: 0 }, {}] })).toBe(false)
    expect(cartCarriesDiscount({ promotions: [], items: [] })).toBe(false)
  })

  it('only a code is a code: «Fjern» never offers to take a promotion off', () => {
    expect(cartCarriesCode({ promotions: applied })).toBe(false)
    expect(cartCarriesCode({ discountSource: 'CAMPAIGN', promotions: applied })).toBe(true)
  })
})

describe('cartDiscountIsPromotion — the notes and errors say «kampanjerabatt»', () => {
  it('a cart with an applied promotion and no code', () => {
    expect(cartDiscountIsPromotion({ promotions: applied })).toBe(true)
    expect(cartDiscountIsPromotion({ items: [{ discount: 10, promotionId: 'p' }] })).toBe(true)
  })

  it('never with a code on the cart (the code\'s words, and «Fjern»)', () => {
    expect(cartDiscountIsPromotion({ discountCode: 'X', promotions: applied })).toBe(false)
    expect(cartDiscountIsPromotion({ discountSource: 'CAMPAIGN', promotions: applied })).toBe(false)
  })

  it('a free shipping of the brand\'s promotion or of the campaign (ADR-0051) cannot be removed either; a code\'s is the code\'s', () => {
    expect(cartDiscountIsPromotion({ shippingDiscounts: [{ source: 'PROMOTION', title: 'FRIFRAKT', amount: 49 }] })).toBe(true)
    expect(cartDiscountIsPromotion({ shippingDiscounts: [{ source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39 }] })).toBe(true)
    expect(cartDiscountIsPromotion({ shippingDiscounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 39 }] })).toBe(false)
    expect(cartDiscountIsPromotion({ discountSource: 'CAMPAIGN', shippingDiscounts: [{ source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39 }] })).toBe(false)
    expect(cartCarriesDiscount({ shippingDiscounts: [{ source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39 }] })).toBe(true)
    expect(cartCarriesCode({ shippingDiscounts: [{ source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39 }] })).toBe(false)
  })

  it('a discounted line that names nothing is the promotion\'s only when the brand has live promotions', () => {
    expect(cartDiscountIsPromotion({ items: [{ discount: 10 }] })).toBe(false)
    expect(cartDiscountIsPromotion({ items: [{ discount: 10 }] }, true)).toBe(true)
    expect(cartDiscountIsPromotion({ items: [{ discount: 0 }] }, true)).toBe(false)
  })
})

describe('the ways to pay that take it', () => {
  const vipps = { name: 'Vipps', config: [{ name: 'discounts', value: true }] }
  const klarna = { name: 'Klarna', config: [{ name: 'discounts', value: false }] }
  const stripe = { name: 'Stripe', config: [{ name: 'discounts', value: 'true' }] }

  it('Vipps alone — or not known yet (Vipps is the one that does)', () => {
    expect(discountTakersAreVippsOnly([vipps, klarna])).toBe(true)
    expect(discountTakersAreVippsOnly(null)).toBe(true)
    expect(discountTakersAreVippsOnly([])).toBe(true)
  })

  it('another way takes it too, or none does: the general note', () => {
    expect(discountTakersAreVippsOnly([vipps, stripe])).toBe(false)
    expect(discountTakersAreVippsOnly([klarna])).toBe(false)
  })
})

describe('discountPartRow', () => {
  it('«Rabatt (KODE)» for the code, «Kampanje (TITTEL)» for a promotion, the amount as a minus', () => {
    expect(discountPartRow({ kind: 'code', amount: 52, code: 'VELKOMMEN10' }, 'NOK')).toEqual({ label: 'Rabatt (VELKOMMEN10)', value: '−52 Kr' })
    expect(discountPartRow({ kind: 'promotion', amount: 599.5, promotionId: 'p', title: 'PARTY25' }, 'NOK')).toEqual({
      label: 'Kampanje (PARTY25)',
      value: '−599,50 Kr',
    })
    expect(discountPartRow({ kind: 'promotion', amount: 10 }, 'NOK').label).toBe('Kampanje')
  })
})
