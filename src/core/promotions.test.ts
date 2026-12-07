/**
 * The brand's automatic promotions (ADR-0044): what the bootstrap's
 * `commerce.promotions` and the cart's `promotions` / `promotion_hints` are
 * read as, when a product shows one, and its price with it.
 */
import { describe, expect, it } from 'vitest'
import {
  bestPromotionHint,
  cartDiscountParts,
  cartPromotionsOf,
  isPromotionLive,
  isPromotionNotOver,
  livePromotionFor,
  mergeDiscountParts,
  msUntilPromotionChange,
  promotionHintsOf,
  promotionPrices,
  promotionCartTotal,
  promotionConditionsMet,
  promotionUnitsOf,
  promotionUnitPrice,
  sponsorPromotionsOf,
} from './promotions.js'

const START = Date.parse('2026-12-01T23:00:00Z')
const END = Date.parse('2026-12-07T01:00:00Z')

/** PARTY25 as Villoid's bootstrap block would carry it. */
const PARTY25 = {
  id: '1641234567890',
  title: 'PARTY25',
  percentage: 25,
  startsAt: '2026-12-01T23:00:00Z',
  endsAt: '2026-12-07T01:00:00Z',
  minQuantity: 2,
  maxQuantity: 80,
  minSubtotal: { amount: 699, currency: 'NOK' },
  markets: ['NO'],
  productIds: [422163, 422164],
}

describe('sponsorPromotionsOf — the bootstrap block\'s promotions, checked', () => {
  it('reads a promotion as the campaigns service sends it', () => {
    expect(sponsorPromotionsOf([PARTY25])).toEqual([PARTY25])
  })

  it('takes a numeric id as text, upper-cases markets and currency, drops what is not a product id', () => {
    const [p] = sponsorPromotionsOf([
      { ...PARTY25, id: 1641234567890, markets: ['no', ' se '], minSubtotal: { amount: '699', currency: 'nok' }, productIds: [422163, '422164', 0, -1, 1.5, 'x', 422163] },
    ])
    expect(p!.id).toBe('1641234567890')
    expect(p!.markets).toEqual(['NO', 'SE'])
    expect(p!.minSubtotal).toEqual({ amount: 699, currency: 'NOK' })
    expect(p!.productIds).toEqual([422163, 422164])
  })

  it('no minimum, no maximum and every market come out as null', () => {
    const [p] = sponsorPromotionsOf([{ ...PARTY25, minQuantity: null, maxQuantity: undefined, minSubtotal: null, markets: null }])
    expect(p).toMatchObject({ minQuantity: null, maxQuantity: null, minSubtotal: null, markets: null })
  })

  it('an open-ended discount (endsAt null or absent) is kept, with no end', () => {
    const [a] = sponsorPromotionsOf([{ ...PARTY25, endsAt: null }])
    expect(a?.endsAt).toBeNull()
    const { endsAt: _drop, ...noEnd } = PARTY25
    expect(sponsorPromotionsOf([noEnd])[0]?.endsAt).toBeNull()
  })

  it('markets: [] is nowhere, kept as it is (null is everywhere)', () => {
    expect(sponsorPromotionsOf([{ ...PARTY25, markets: [] }])[0]?.markets).toEqual([])
    expect(sponsorPromotionsOf([{ ...PARTY25, markets: ['', ' '] }])[0]?.markets).toEqual([])
  })

  it('drops — never guesses — a promotion without id, title, a 1–90 percentage, valid instants or products', () => {
    const bad = [
      { ...PARTY25, id: '' },
      { ...PARTY25, title: '  ' },
      { ...PARTY25, percentage: 0 },
      { ...PARTY25, percentage: 95 },
      { ...PARTY25, percentage: 'lots' },
      { ...PARTY25, startsAt: 'soon' },
      { ...PARTY25, endsAt: '2026-12-01T22:00:00Z' },
      { ...PARTY25, productIds: [] },
      { ...PARTY25, productIds: 'all' },
      null,
      'PARTY25',
    ]
    expect(sponsorPromotionsOf(bad)).toEqual([])
    expect(sponsorPromotionsOf(undefined)).toEqual([])
    expect(sponsorPromotionsOf({ promotions: [PARTY25] })).toEqual([])
  })
})

describe('isPromotionLive — [startsAt, endsAt) by the browser\'s clock', () => {
  it('live from the start, up to but not at the end', () => {
    expect(isPromotionLive(PARTY25, START - 1)).toBe(false)
    expect(isPromotionLive(PARTY25, START)).toBe(true)
    expect(isPromotionLive(PARTY25, END - 1)).toBe(true)
    expect(isPromotionLive(PARTY25, END)).toBe(false)
  })

  it('an instant that does not parse is never live', () => {
    expect(isPromotionLive({ startsAt: 'x', endsAt: PARTY25.endsAt }, START + 1)).toBe(false)
    expect(isPromotionLive({ startsAt: PARTY25.startsAt, endsAt: 'later' }, START + 1)).toBe(false)
  })

  it('no end: live from the start on, never over', () => {
    const open = { startsAt: PARTY25.startsAt, endsAt: null }
    expect(isPromotionLive(open, START - 1)).toBe(false)
    expect(isPromotionLive(open, END + 365 * 86_400_000)).toBe(true)
    expect(isPromotionNotOver(open, END + 365 * 86_400_000)).toBe(true)
    expect(msUntilPromotionChange(sponsorPromotionsOf([{ ...PARTY25, endsAt: null }]), 422163, START + 1)).toBeNull()
  })

  it('not over: before the end, started or not', () => {
    expect(isPromotionNotOver(PARTY25, START - 86_400_000)).toBe(true)
    expect(isPromotionNotOver(PARTY25, END)).toBe(false)
  })
})

describe('livePromotionFor — the promotion a product shows now', () => {
  const list = sponsorPromotionsOf([PARTY25])
  const now = START + 3_600_000

  it('the live promotion whose products include the product', () => {
    expect(livePromotionFor(list, 422163, { now })?.title).toBe('PARTY25')
    expect(livePromotionFor(list, '422164', { now })?.title).toBe('PARTY25')
    expect(livePromotionFor(list, 999, { now })).toBeNull()
  })

  it('none once it ended — a cached page drops the badge — nor before it starts', () => {
    expect(livePromotionFor(list, 422163, { now: END })).toBeNull()
    expect(livePromotionFor(list, 422163, { now: START - 1 })).toBeNull()
  })

  it('not on a page of another market, nor for a product in another currency than its minimum', () => {
    expect(livePromotionFor(list, 422163, { now, country: 'se' })).toBeNull()
    expect(livePromotionFor(list, 422163, { now, country: 'NO' })?.id).toBe(PARTY25.id)
    expect(livePromotionFor(list, 422163, { now, currency: 'SEK' })).toBeNull()
    expect(livePromotionFor(list, 422163, { now, currency: 'nok' })?.id).toBe(PARTY25.id)
  })

  it('markets: [] applies nowhere', () => {
    expect(livePromotionFor(sponsorPromotionsOf([{ ...PARTY25, markets: [] }]), 422163, { now, country: 'NO' })).toBeNull()
  })

  it('more units at once than its maxQuantity: still shown — it discounts that many of them, the cheapest first', () => {
    expect(livePromotionFor(list, 422163, { now, quantity: 80 })?.id).toBe(PARTY25.id)
    expect(livePromotionFor(list, 422163, { now, quantity: 81 })?.id).toBe(PARTY25.id)
  })

  it('a promotion for every market applies anywhere', () => {
    const open = sponsorPromotionsOf([{ ...PARTY25, markets: null, minSubtotal: null }])
    expect(livePromotionFor(open, 422163, { now, country: 'SE', currency: 'SEK' })?.id).toBe(PARTY25.id)
  })

  it('of two live ones, the larger percentage (Commerce gives each line its best)', () => {
    const two = sponsorPromotionsOf([PARTY25, { ...PARTY25, id: '2', title: 'EKSTRA30', percentage: 30 }])
    expect(livePromotionFor(two, 422163, { now })?.title).toBe('EKSTRA30')
  })

  it('nothing for no list or no product', () => {
    expect(livePromotionFor(undefined, 422163, { now })).toBeNull()
    expect(livePromotionFor(list, undefined, { now })).toBeNull()
  })
})

describe('msUntilPromotionChange — when the badge is due to change', () => {
  const list = sponsorPromotionsOf([PARTY25])
  it('the end of a live promotion, the start of one to come', () => {
    expect(msUntilPromotionChange(list, 422163, END - 5_000)).toBe(5_000)
    expect(msUntilPromotionChange(list, 422163, START - 1_000)).toBe(1_000)
  })
  it('nothing after it ended, for another product, or beyond a timer\'s reach', () => {
    expect(msUntilPromotionChange(list, 422163, END)).toBeNull()
    expect(msUntilPromotionChange(list, 1, START)).toBeNull()
    expect(msUntilPromotionChange(list, 422163, START - 30 * 86_400_000)).toBeNull()
  })
})

describe('promotionUnitPrice — rounded to the øre as Commerce rounds it', () => {
  it('25 % off 1 199 Kr is 899,25 Kr', () => {
    expect(promotionUnitPrice(1199, 25)).toBe(899.25)
  })

  it('the percentage of the unit in øre is rounded, then taken off (shopcart cart-discounts)', () => {
    // 0,05 Kr = 5 øre; 50 % = 2,5 øre → 3 øre off → 2 øre (rounding the price instead would give 3).
    expect(promotionUnitPrice(0.05, 50)).toBe(0.02)
    // 349,99 × 30 % = 104,997 Kr → 10 500 øre off → 244,99 Kr.
    expect(promotionUnitPrice(349.99, 30)).toBe(244.99)
    // 99,90 × 12,5 % = 12,4875 → 1 249 øre off → 87,41 Kr.
    expect(promotionUnitPrice(99.9, 12.5)).toBe(87.41)
  })

  it('a list price with more than two decimals is taken to the øre first', () => {
    expect(promotionUnitPrice(1198.996, 25)).toBe(899.25)
  })

  it('no price is 0; no percentage leaves the price as it is', () => {
    expect(promotionUnitPrice(0, 25)).toBe(0)
    expect(promotionUnitPrice(Number.NaN, 25)).toBe(0)
    expect(promotionUnitPrice(500, 0)).toBe(500)
  })

  it('struck through beside it: the shop\'s «før-pris» when above the list price, else the list price', () => {
    expect(promotionPrices({ percentage: 25 }, 1199)).toEqual({ price: 899.25, before: 1199 })
    expect(promotionPrices({ percentage: 25 }, 1199, 1499)).toEqual({ price: 899.25, before: 1499 })
    expect(promotionPrices({ percentage: 25 }, 1199, 999)).toEqual({ price: 899.25, before: 1199 })
  })
})

describe('the cart\'s promotions on the wire (snake_case) → the cart state', () => {
  it('promotions[]: id, title, percentage, saving, currency, end', () => {
    expect(
      cartPromotionsOf([
        { id: 1641234567890, title: 'PARTY25', percentage: 25, saving: '449.75', currency_code: 'nok', ends_at: '2026-12-07T01:00:00Z' },
      ]),
    ).toEqual([{ id: '1641234567890', title: 'PARTY25', percentage: 25, saving: 449.75, currency: 'NOK', endsAt: '2026-12-07T01:00:00Z' }])
  })

  it('promotion_hints[]: what is missing, and what it would save', () => {
    expect(
      promotionHintsOf([
        { id: 'p', title: 'PARTY25', percentage: 25, items_missing: 1, amount_missing: null, potential_saving: 449.75, currency_code: 'NOK', ends_at: null },
      ]),
    ).toEqual([{ id: 'p', title: 'PARTY25', kind: 'percentage', percentage: 25, itemsMissing: 1, amountMissing: 0, potentialSaving: 449.75, currency: 'NOK' }])
  })

  it('an entry without id is left out, and a repeated one counted once; anything that is not a list is none', () => {
    expect(cartPromotionsOf([{ title: 'X', saving: 1 }, { id: 'a', saving: 1 }, { id: 'a', saving: 2 }])).toHaveLength(1)
    expect(cartPromotionsOf(null)).toEqual([])
    expect(promotionHintsOf({})).toEqual([])
  })

  it('the hint a brand\'s lines show: the one that saves the most, still lacking something, not ended', () => {
    const hints = promotionHintsOf([
      { id: 'a', title: 'A', percentage: 10, items_missing: 1, amount_missing: 0, potential_saving: 50 },
      { id: 'b', title: 'B', percentage: 25, items_missing: 1, amount_missing: 0, potential_saving: 120 },
      { id: 'c', title: 'C', percentage: 40, items_missing: 0, amount_missing: 0, potential_saving: 999 },
      { id: 'd', title: 'D', percentage: 50, items_missing: 1, amount_missing: 0, potential_saving: 999, ends_at: '2026-12-01T00:00:00Z' },
    ])
    expect(bestPromotionHint(hints, START)?.id).toBe('b')
    expect(bestPromotionHint([], START)).toBeNull()
  })
})

describe('cartDiscountParts — the rows of what a cart\'s discounts take off', () => {
  const line = (discount: number, promotionId?: string) => ({ unitPrice: 1199, quantity: 1, discount, ...(promotionId ? { promotionId } : {}) })
  const applied = [{ id: 'p', title: 'PARTY25', percentage: 25, saving: 599.5 }]

  it('a line with promotionId is that promotion\'s; one without, on a cart with a code, the code\'s', () => {
    expect(cartDiscountParts({ items: [line(299.75, 'p'), line(119.9)], discountCode: 'VELKOMMEN10', promotions: applied })).toEqual([
      { kind: 'code', amount: 119.9, code: 'VELKOMMEN10' },
      { kind: 'promotion', amount: 299.75, promotionId: 'p', title: 'PARTY25' },
    ])
  })

  it('a discounted line that names neither, on a cart with one promotion and no code, is that promotion\'s (a mutation\'s answer)', () => {
    expect(cartDiscountParts({ items: [line(299.75), line(299.75)], promotions: applied })).toEqual([
      { kind: 'promotion', amount: 599.5, promotionId: 'p', title: 'PARTY25' },
    ])
  })

  it('without promotions it is the code\'s row, exactly as before them', () => {
    expect(cartDiscountParts({ items: [line(119.9)] })).toEqual([{ kind: 'code', amount: 119.9 }])
    expect(cartDiscountParts({ items: [line(119.9)], discountSource: 'CAMPAIGN' })).toEqual([{ kind: 'code', amount: 119.9 }])
    expect(cartDiscountParts({ items: [line(0)] })).toEqual([])
  })

  it('the drawer\'s carts as one list: codes in one row (named when they agree), each promotion by id', () => {
    const merged = mergeDiscountParts([
      [{ kind: 'code', amount: 10, code: 'A' }, { kind: 'promotion', amount: 100, promotionId: 'p', title: 'PARTY25' }],
      [{ kind: 'code', amount: 5, code: 'A' }, { kind: 'promotion', amount: 50, promotionId: 'p', title: 'PARTY25' }],
    ])
    expect(merged).toEqual([
      { kind: 'code', amount: 15, code: 'A' },
      { kind: 'promotion', amount: 150, promotionId: 'p', title: 'PARTY25' },
    ])
    expect(mergeDiscountParts([[{ kind: 'code', amount: 1, code: 'A' }], [{ kind: 'code', amount: 1, code: 'B' }]])).toEqual([
      { kind: 'code', amount: 2 },
    ])
  })
})

describe('promotionConditionsMet — does this purchase, with the brand\'s cart, get the promotion', () => {
  const dress = (quantity: number, extra: Record<string, unknown> = {}) => ({ productId: 422163, quantity, unitPrice: 349, currency: 'NOK', ...extra })

  it('one dress at 349 Kr: one unit and 350 Kr short of PARTY25 (2 units, 699 Kr)', () => {
    expect(promotionConditionsMet(PARTY25, [dress(1)])).toEqual({ met: false, itemsMissing: 1, amountMissing: 350, overMax: false })
  })

  it('two units but under the amount: still not', () => {
    expect(promotionConditionsMet(PARTY25, [dress(2)])).toMatchObject({ met: false, itemsMissing: 0, amountMissing: 1 })
  })

  it('the cart\'s lines count too: one in the cart and one more bought now', () => {
    const top = { productId: 422164, quantity: 1, unitPrice: 599, currency: 'NOK' }
    expect(promotionConditionsMet(PARTY25, [top, dress(1)]).met).toBe(true)
  })

  it('lines of other products, or in another currency, do not count', () => {
    expect(promotionConditionsMet(PARTY25, [dress(1), { productId: 1, quantity: 5, unitPrice: 999 }]).met).toBe(false)
    // Two units, but the one in SEK adds no amount: 349 of 699 Kr.
    expect(promotionConditionsMet(PARTY25, [dress(1), dress(1, { unitPrice: 700, currency: 'SEK' })])).toMatchObject({
      met: false,
      itemsMissing: 0,
      amountMissing: 350,
    })
  })

  it('more units than it discounts (maxQuantity): still met — overMax only says the dearest go at list price', () => {
    expect(promotionConditionsMet(PARTY25, [dress(80)])).toMatchObject({ met: true, overMax: false })
    expect(promotionConditionsMet(PARTY25, [dress(81)])).toMatchObject({ met: true, overMax: true })
  })

  it('without conditions one unit is enough', () => {
    expect(promotionConditionsMet({ ...PARTY25, minQuantity: null, minSubtotal: null, maxQuantity: null }, [dress(1)]).met).toBe(true)
    expect(promotionConditionsMet({ ...PARTY25, minQuantity: null, minSubtotal: null }, [dress(0)]).met).toBe(false)
  })
})

describe('promotionCartTotal — what Vipps will charge once the promotion is on', () => {
  const top = { productId: 422164, quantity: 1, unitPrice: 599, currency: 'NOK' }
  const dress = { productId: 422163, quantity: 1, unitPrice: 1199, currency: 'NOK' }

  it('each line of the promotion\'s products at its price per unit, rounded as Commerce rounds it', () => {
    // 599 × 75 % = 449,25 and 1 199 × 75 % = 899,25.
    expect(promotionCartTotal([top, dress], PARTY25, 'NOK')).toBe(1348.5)
    // Per unit, then times the units: 0,05 Kr at 50 % is 0,02 each.
    expect(promotionCartTotal([{ productId: 422163, quantity: 3, unitPrice: 0.05 }], { productIds: [422163], percentage: 50 })).toBe(0.06)
  })

  it('other lines at what they cost now (their discount counted)', () => {
    const other = { productId: 1, quantity: 2, unitPrice: 100, discount: 20, currency: 'NOK' }
    expect(promotionCartTotal([other, dress], PARTY25, 'NOK')).toBe(180 + 899.25)
  })

  it('a line Commerce already takes more off (a code) keeps its own amount; one the promotion is on keeps the server\'s', () => {
    expect(promotionCartTotal([{ ...top, discount: 300 }, dress], PARTY25, 'NOK')).toBe(299 + 899.25)
    expect(promotionCartTotal([{ ...top, discount: 149.75 }, dress], PARTY25, 'NOK')).toBe(1348.5)
  })

  it('lines in another currency: no total rather than a wrong one', () => {
    expect(promotionCartTotal([{ ...top, currency: 'SEK' }, dress], PARTY25, 'NOK')).toBeNull()
  })

  it('with a maxQuantity, only that many units, the cheapest first: 90 units of it, the 10 dearest at list price', () => {
    // The shop's own checkout (2026-12-05): 30 × 1 139 + 30 × 1 499 + 30 × 1 319 under a maximum of 80 → 92 780.
    const promo = { productIds: [1, 2, 3], percentage: 25, maxQuantity: 80 }
    const lines = [
      { productId: 1, quantity: 30, unitPrice: 1139, currency: 'NOK' },
      { productId: 2, quantity: 30, unitPrice: 1499, currency: 'NOK' },
      { productId: 3, quantity: 30, unitPrice: 1319, currency: 'NOK' },
    ]
    expect(promotionUnitsOf(lines, promo)).toEqual([30, 20, 30])
    expect(promotionCartTotal(lines, promo, 'NOK')).toBe(92780)
    // 21 of the third: one unit, the dearest, at list price → 80 504.
    expect(promotionCartTotal([lines[0]!, lines[1]!, { ...lines[2]!, quantity: 21 }], promo, 'NOK')).toBe(80504)
    // Exactly 80: every unit.
    expect(promotionUnitsOf([lines[0]!, lines[1]!, { ...lines[2]!, quantity: 20 }], promo)).toEqual([30, 30, 20])
    // No maximum: every unit, as before.
    expect(promotionUnitsOf(lines, { productIds: [1, 2, 3] })).toEqual([30, 30, 30])
  })

  it('the maximum is per promotion: other products\' units do not use it up', () => {
    const promo = { productIds: [1], percentage: 25, maxQuantity: 2 }
    const lines = [{ productId: 9, quantity: 5, unitPrice: 100 }, { productId: 1, quantity: 3, unitPrice: 200 }]
    expect(promotionUnitsOf(lines, promo)).toEqual([0, 2])
    expect(promotionCartTotal(lines, promo)).toBe(500 + 200 * 3 - 50 * 2)
  })
})
