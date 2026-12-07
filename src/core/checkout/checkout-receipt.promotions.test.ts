/**
 * The receipt of a purchase with the brand's promotion (ADR-0044), read from
 * its checkout: the promotion's row apart from the code's, by what the lines
 * say (`price.promotion_id`), else by the checkout's totals.
 */
import { describe, expect, it } from 'vitest'
import { receiptFromCheckout } from './checkout-receipt.js'

const line = (id: string, price: Record<string, unknown>) => ({
  id,
  product_id: 422163,
  title: 'Hedvig Mini Dress',
  quantity: 1,
  price: { amount: 959.2, amount_incl_taxes: 1199, currency_code: 'NOK', ...price },
})

const checkout = (lines: unknown[], extra: Record<string, unknown> = {}) => ({
  id: 'CHK',
  cart: { currency: 'NOK', line_items: lines },
  totals: { currency_code: 'NOK', total: 1798.5, discounts: 599.5 },
  ...extra,
})

describe('receiptFromCheckout with the brand\'s promotion', () => {
  it('the lines name the promotion: its row with its title, no code row; each line keeps its promotion', () => {
    const r = receiptFromCheckout(
      checkout([line('a', { discount: 299.75, promotion_id: 'p' }), line('b', { discount: 299.75, promotion_id: 'p' })], {
        promotions: [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 599.5, currency_code: 'NOK' }],
      }),
      1323,
    )!
    expect(r.promotions).toEqual([{ amount: 599.5, title: 'PARTY25' }])
    expect(r.discount).toBeUndefined()
    expect(r.items.map((i) => i.promotionId)).toEqual(['p', 'p'])
    expect(r.total).toBe(1798.5)
  })

  it('a code and the promotion on different lines: one row each', () => {
    const r = receiptFromCheckout(
      checkout([line('a', { discount: 299.75, promotion_id: 'p' }), line('b', { discount: 119.9, promotion_id: null })], {
        discount_code: 'VELKOMMEN10',
        promotions: [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 299.75 }],
      }),
      1323,
    )!
    expect(r.discount).toEqual({ amount: 119.9, code: 'VELKOMMEN10' })
    expect(r.promotions).toEqual([{ amount: 299.75, title: 'PARTY25' }])
  })

  it('lines that do not say: the checkout\'s totals split it (promotion_discounts of discounts)', () => {
    const r = receiptFromCheckout(
      checkout([line('a', {}), line('b', {})], {
        totals: { currency_code: 'NOK', total: 1798.5, discounts: 599.5, promotion_discounts: 599.5 },
        promotions: [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 599.5 }],
      }),
      1323,
    )!
    expect(r.promotions).toEqual([{ amount: 599.5, title: 'PARTY25' }])
    expect(r.discount).toBeUndefined()
  })

  it('a checkout without promotions reads exactly as before', () => {
    const r = receiptFromCheckout(checkout([line('a', { discount: 119.9 })], { discount_code: 'VELKOMMEN10' }), 1323)!
    expect(r.discount).toEqual({ amount: 119.9, code: 'VELKOMMEN10' })
    expect(r).not.toHaveProperty('promotions')
  })
})

describe('receiptFromCheckout and free shipping (ADR-0045)', () => {
  it('what took the shipping off, with its name', () => {
    const r = receiptFromCheckout(
      checkout([line('a', {})], {
        totals: { currency_code: 'NOK', total: 1199, shipping: 49, shipping_discount: 49 },
        shipping_discounts: [{ source: 'CODE', code: 'FRIFRAKT', amount: 49, currency_code: 'NOK' }],
      }),
      1323,
    )!
    expect(r.shippingDiscount).toEqual({ amount: 49, label: 'FRIFRAKT' })
  })

  it('the campaign\'s free shipping (ADR-0051): the amount, no name — «Gratis»', () => {
    const r = receiptFromCheckout(
      checkout([line('a', {})], {
        totals: { currency_code: 'NOK', total: 1199, shipping: 39, shipping_discount: 39 },
        shipping_discounts: [{ source: 'CAMPAIGN', code: null, promotion_id: null, title: 'Gratis frakt', amount: 39, currency_code: 'NOK' }],
      }),
      1323,
    )!
    expect(r.shippingDiscount).toEqual({ amount: 39 })
  })

  it('only the checkout\'s figure: the amount, no name', () => {
    const r = receiptFromCheckout(checkout([line('a', {})], { totals: { currency_code: 'NOK', total: 1199, shipping_discount: 49 } }), 1323)!
    expect(r.shippingDiscount).toEqual({ amount: 49 })
  })
})

