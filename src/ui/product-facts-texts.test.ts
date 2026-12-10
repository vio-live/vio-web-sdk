import { afterEach, describe, expect, it } from 'vitest'
import { formatCount, formatRating, productFactsTexts, shopperLang } from './product-facts-texts.js'

/** The words and numbers of the reviews and specs, by the page's locale. */

const g = globalThis as { __VIO_LOCALE__?: string }
afterEach(() => {
  delete g.__VIO_LOCALE__
})

describe('shopperLang', () => {
  it('Norwegian for nb, no and nn (any region, either separator); sv, da and en theirs', () => {
    expect(['nb', 'nb-NO', 'nb_NO', 'no', 'nn-NO'].map(shopperLang)).toEqual(['nb', 'nb', 'nb', 'nb', 'nb'])
    expect(['sv-SE', 'sv_FI', 'da-DK', 'da', 'en-GB', 'en'].map(shopperLang)).toEqual(['sv', 'sv', 'da', 'da', 'en', 'en'])
  })

  it('anything else, or nothing: Norwegian, like the rest of the SDK', () => {
    expect(['de-DE', 'fi', '', 'xx_yy'].map(shopperLang)).toEqual(['nb', 'nb', 'nb', 'nb'])
  })

  it('the page\'s locale by default', () => {
    expect(shopperLang()).toBe('nb')
    g.__VIO_LOCALE__ = 'en-US'
    expect(shopperLang()).toBe('en')
  })
})

describe('the texts', () => {
  it('every language has every text, plural and singular', () => {
    for (const lang of ['nb', 'en', 'sv', 'da'] as const) {
      const t = productFactsTexts(lang)
      expect(t.reviews(1, '1')).not.toBe(t.reviews(2, '2').replace('2', '1'))
      expect(Object.values(t.sizeInsight).every((s) => s.length > 0), lang).toBe(true)
      expect(t.fit && t.material, lang).toBeTruthy()
    }
    expect(productFactsTexts('nb').reviews(133, '133')).toBe('133 anmeldelser')
    expect(productFactsTexts('en').reviews(1, '1')).toBe('1 review')
    expect(productFactsTexts('sv').reviews(2, '2')).toBe('2 recensioner')
  })
})

describe('formatRating / formatCount', () => {
  it('one decimal, with the locale\'s mark', () => {
    expect(formatRating(4.4, 'nb-NO')).toBe('4,4')
    expect(formatRating(4.4, 'sv-SE')).toBe('4,4')
    expect(formatRating(4.4, 'da-DK')).toBe('4,4')
    expect(formatRating(4.4, 'en-GB')).toBe('4.4')
    expect(formatRating(5, 'nb-NO')).toBe('5,0')
    expect(formatRating(4.46, 'nb-NO')).toBe('4,5')
  })

  it('the page\'s locale by default', () => {
    expect(formatRating(3.8)).toBe('3,8')
    g.__VIO_LOCALE__ = 'en'
    expect(formatRating(3.8)).toBe('3.8')
  })

  it('counts grouped as the locale groups them', () => {
    expect(formatCount(133, 'nb-NO')).toBe('133')
    expect(formatCount(1234, 'en-GB')).toBe('1,234')
    expect(formatCount(1234, 'nb-NO').replace(/\u00a0/g, ' ')).toBe('1 234')
  })
})
