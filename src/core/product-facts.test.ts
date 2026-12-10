import { describe, expect, it } from 'vitest'
import { PRODUCT_FACTS_SELECTION, productReviewsOf, productSpecsOf } from './product-facts.js'

/**
 * The one place that reads a product's reviews and specs from what the API
 * (or the CDN snapshot) hands over: either spelling, numbers as strings, and
 * nothing at all for what is missing or makes no sense.
 */

describe('productReviewsOf', () => {
  it('reads review_rating and review_count', () => {
    expect(productReviewsOf({ review_rating: 4.4, review_count: 133 })).toEqual({ rating: 4.4, count: 133 })
  })

  it('…and the camelCase spelling', () => {
    expect(productReviewsOf({ reviewRating: 3, reviewCount: 7 })).toEqual({ rating: 3, count: 7 })
  })

  it('takes numbers sent as text (a DECIMAL column)', () => {
    expect(productReviewsOf({ review_rating: '4.50', review_count: '12' })).toEqual({ rating: 4.5, count: 12 })
  })

  it('both or nothing', () => {
    expect(productReviewsOf({ review_rating: 4.4 })).toBeNull()
    expect(productReviewsOf({ review_count: 133 })).toBeNull()
    expect(productReviewsOf({ review_rating: null, review_count: null })).toBeNull()
  })

  it('a rating outside 0–5, a negative count or something that is no number: nothing', () => {
    expect(productReviewsOf({ review_rating: 5.5, review_count: 10 })).toBeNull()
    expect(productReviewsOf({ review_rating: -1, review_count: 10 })).toBeNull()
    expect(productReviewsOf({ review_rating: 4, review_count: -3 })).toBeNull()
    expect(productReviewsOf({ review_rating: 'good', review_count: 10 })).toBeNull()
    expect(productReviewsOf({ review_rating: Number.NaN, review_count: 10 })).toBeNull()
  })

  it('a product of an API that predates them: nothing', () => {
    expect(productReviewsOf({ id: 1, title: 'Genser', lowest_price: 499 })).toBeNull()
    expect(productReviewsOf(null)).toBeNull()
    expect(productReviewsOf(undefined)).toBeNull()
  })
})

describe('productSpecsOf', () => {
  it('reads fit, material and size_insight', () => {
    expect(productSpecsOf({ specs: { fit: 'Regular fit', material: '100 % bomull', size_insight: 'large' } })).toEqual({
      fit: 'Regular fit',
      material: '100 % bomull',
      sizeInsight: 'large',
    })
  })

  it('only what it says, trimmed', () => {
    expect(productSpecsOf({ specs: { fit: '  Slim  ', material: '' } })).toEqual({ fit: 'Slim' })
  })

  it('sizeInsight too, in any case; anything but small / true / large is not one', () => {
    expect(productSpecsOf({ specs: { size_insight: 'Small' } })).toEqual({ sizeInsight: 'small' })
    expect(productSpecsOf({ specs: { sizeInsight: 'TRUE' } })).toEqual({ sizeInsight: 'true' })
    expect(productSpecsOf({ specs: { sizeInsight: 'huge' } })).toBeNull()
  })

  it('a JSON string of them (a JSON scalar on the wire)', () => {
    expect(productSpecsOf({ specs: '{"material":"Ull"}' })).toEqual({ material: 'Ull' })
    expect(productSpecsOf({ specs: '{nope' })).toBeNull()
  })

  it('none, null, empty or not an object: nothing', () => {
    expect(productSpecsOf({ id: 1 })).toBeNull()
    expect(productSpecsOf({ specs: null })).toBeNull()
    expect(productSpecsOf({ specs: {} })).toBeNull()
    expect(productSpecsOf({ specs: ['Ull'] })).toBeNull()
    expect(productSpecsOf({ specs: { fit: 3 } })).toBeNull()
  })
})

describe('PRODUCT_FACTS_SELECTION', () => {
  it('asks the three fields, specs with its own, at the indent given', () => {
    expect(PRODUCT_FACTS_SELECTION('  ')).toBe(
      ['  review_rating', '  review_count', '  specs {', '    fit', '    material', '    size_insight', '  }'].join('\n'),
    )
  })
})
