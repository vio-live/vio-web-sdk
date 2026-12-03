import { describe, expect, it } from 'vitest'
import { COUPON_REASONS, DISCOUNT_PAYMENT_REASONS } from '../core/cart/discount-code.js'
import {
  DISCOUNT_TEXT,
  couponReasonText,
  discountOnlyNote,
  discountPaymentText,
  discountRowLabel,
  percentText,
  promotionHintLead,
  freeShippingLabel,
  percentOffText,
  priceOffText,
  promotionActivatedText,
  promotionAppliesText,
  promotionConditionText,
  promotionConditions,
  promotionGivesText,
  promotionMarketText,
  promotionPillStatus,
  promotionUntilText,
  promotionPillText,
  promotionRowLabel,
} from './discount-texts.js'

describe('what the SDK says about a discount code', () => {
  it('every sentence is there, in one place, and none is empty', () => {
    for (const [key, text] of Object.entries(DISCOUNT_TEXT)) expect(text.trim().length, key).toBeGreaterThan(2)
  })

  it('the row: «Rabatt», with the code when it is known', () => {
    expect(discountRowLabel()).toBe('Rabatt')
    expect(discountRowLabel('')).toBe('Rabatt')
    expect(discountRowLabel('  ')).toBe('Rabatt')
    expect(discountRowLabel('gratis_face_mask')).toBe('Rabatt (gratis_face_mask)')
    expect(discountRowLabel(null)).toBe('Rabatt')
  })

  it('every reason Commerce gives for refusing a code has its own sentence', () => {
    const said = COUPON_REASONS.map((reason) => couponReasonText(reason))
    expect(new Set(said).size).toBe(COUPON_REASONS.length)
    for (const text of said) expect(text).not.toBe(DISCOUNT_TEXT.couponRefused)
    expect(couponReasonText('COUPON_NOT_FOUND')).toBe('Rabattkoden finnes ikke.')
    expect(couponReasonText('COUPON_EXPIRED')).toBe('Rabattkoden er ikke lenger gyldig.')
    expect(couponReasonText('COUPON_USAGE_LIMIT')).toBe('Rabattkoden er brukt opp.')
    expect(couponReasonText('COUPON_NOT_SUPPORTED')).toBe('Rabattkoden kan ikke brukes her.')
    expect(couponReasonText('COUPON_MIN_AMOUNT')).toBe('Handlekurven er under minstebeløpet for rabattkoden.')
    expect(couponReasonText('COUPON_OTHER_APPLIED')).toBe('Du har allerede en rabattkode. Fjern den først.')
    expect(couponReasonText('COUPON_CHANGED')).toBe('Rabatten er endret av butikken.')
    expect(discountPaymentText('COUPON_CHANGED')).toBe('Rabatten er endret av butikken. Handlekurven er oppdatert – prøv igjen.')
    expect(couponReasonText('COUPON_UNAVAILABLE')).toBe('Vi kunne ikke sjekke rabattkoden akkurat nå. Prøv igjen.')
  })

  it('any other word, or none: the generic sentence — never Commerce\'s own text', () => {
    for (const other of ['SOMETHING_NEW', 'Discount not found', '', null, undefined]) {
      expect(couponReasonText(other)).toBe('Rabattkoden kunne ikke brukes.')
    }
  })

  it('a payment refused because of the discount: the gift\'s own rules say what to do', () => {
    expect(discountPaymentText('GIFT_MAX_ONE_UNIT')).toBe('Du kan bare få én gave per bestilling. Reduser antallet og prøv igjen.')
    expect(discountPaymentText('CHECKOUT_AMOUNT_ZERO')).toBe('Legg til et produkt for å få med gaven.')
    expect(discountPaymentText('DISCOUNT_UNAVAILABLE')).toBe('Rabatten kunne ikke beregnes akkurat nå. Prøv igjen om litt.')
    expect(discountPaymentText('COUPON_UNAVAILABLE')).toBe('Vi kunne ikke sjekke rabattkoden akkurat nå. Prøv igjen.')
    // The way to pay chosen does not take discounts: another one, or the code off.
    expect(discountPaymentText('DISCOUNT_PAYMENT_METHOD_UNSUPPORTED')).toBe(
      'Rabatten kan ikke brukes med denne betalingsmåten. Velg en annen, eller fjern rabatten.',
    )
  })

  it('…and a code that is no good any more says why, and that the cart is ready for another try', () => {
    expect(discountPaymentText('COUPON_EXPIRED')).toBe('Rabattkoden er ikke lenger gyldig. Handlekurven er oppdatert – prøv igjen.')
    expect(discountPaymentText('COUPON_MIN_AMOUNT')).toBe(
      'Handlekurven er under minstebeløpet for rabattkoden. Handlekurven er oppdatert – prøv igjen.',
    )
    for (const reason of ['COUPON_NOT_FOUND', 'COUPON_USAGE_LIMIT', 'COUPON_NOT_SUPPORTED'] as const) {
      expect(discountPaymentText(reason)).toMatch(/Handlekurven er oppdatert – prøv igjen\.$/)
    }
  })

  it('every reason has a sentence for the payment', () => {
    for (const reason of [...COUPON_REASONS, ...DISCOUNT_PAYMENT_REASONS]) expect(discountPaymentText(reason).length).toBeGreaterThan(10)
  })
})

describe('what the SDK says about the brand\'s automatic promotion (ADR-0044)', () => {
  it('the row: «Kampanje (TITTEL)», «Kampanje» without a title', () => {
    expect(promotionRowLabel('PARTY25')).toBe('Kampanje (PARTY25)')
    expect(promotionRowLabel(' ')).toBe('Kampanje')
    expect(promotionRowLabel(undefined)).toBe('Kampanje')
  })

  it('the pill: «TITTEL · Spar X»', () => {
    expect(promotionPillText('PARTY25', '300 Kr')).toBe('PARTY25 · Spar 300 Kr')
    expect(promotionPillText('PARTY25', '')).toBe('PARTY25')
  })

  it('a percentage as bokmål writes it', () => {
    expect(percentText(25)).toBe('25 %')
    expect(percentText(12.5)).toBe('12,5 %')
  })

  describe('the lead line: what the cart still lacks to unlock it', () => {
    const pct = { percentage: 25 }
    it('units missing, the amount reached: «Legg til én vare til …» (or «N varer til» for more)', () => {
      expect(promotionHintLead({ ...pct, itemsMissing: 1, amountMissing: 0 }, '0 Kr')).toBe('Legg til én vare til for å låse opp 25 % rabatt.')
      expect(promotionHintLead({ ...pct, itemsMissing: 1, amountMissing: -50 }, '0 Kr')).toBe('Legg til én vare til for å låse opp 25 % rabatt.')
      expect(promotionHintLead({ ...pct, itemsMissing: 2, amountMissing: 0 }, '0 Kr')).toBe('Legg til 2 varer til for å låse opp 25 % rabatt.')
    })

    it('units and amount missing: «Legg til én vare til for minst {rest} …»', () => {
      expect(promotionHintLead({ ...pct, itemsMissing: 1, amountMissing: 199 }, '199 Kr')).toBe(
        'Legg til én vare til for minst 199 Kr for å låse opp 25 % rabatt.',
      )
      expect(promotionHintLead({ ...pct, itemsMissing: 3, amountMissing: 199 }, '199 Kr')).toBe(
        'Legg til 3 varer til for minst 199 Kr for å låse opp 25 % rabatt.',
      )
    })

    it('only the amount missing: «Handle for {rest} til …»', () => {
      expect(promotionHintLead({ ...pct, itemsMissing: 0, amountMissing: 99.5 }, '99,50 Kr')).toBe(
        'Handle for 99,50 Kr til for å låse opp 25 % rabatt.',
      )
      expect(promotionHintLead({ ...pct, itemsMissing: null, amountMissing: 10 }, '10 Kr')).toBe('Handle for 10 Kr til for å låse opp 25 % rabatt.')
    })

    it('nothing missing: no line', () => {
      expect(promotionHintLead({ ...pct, itemsMissing: 0, amountMissing: 0 }, '0 Kr')).toBeNull()
      expect(promotionHintLead({ ...pct, itemsMissing: 0, amountMissing: -1 }, '0 Kr')).toBeNull()
    })
  })

  it('the note under the ways to pay: the code\'s, or the promotion\'s — Vipps by name only when Vipps is the one', () => {
    expect(discountOnlyNote()).toBe('Med rabattkode kan du bare betale med Vipps.')
    expect(discountOnlyNote({ promotion: true })).toBe('Med kampanjerabatt kan du bare betale med Vipps.')
    expect(discountOnlyNote({ promotion: true, vippsOnly: true })).toBe('Med kampanjerabatt kan du bare betale med Vipps.')
    expect(discountOnlyNote({ promotion: true, vippsOnly: false })).toBe(DISCOUNT_TEXT.promotionMethodsOnly)
  })

  it('a payment refused because the promotion changed: the cart was read again, the prices are new', () => {
    expect(discountPaymentText('PROMOTION_CHANGED')).toBe('Kampanjen er endret – prisene er oppdatert.')
  })

  it('a payment refused for the way to pay with only the promotion on: nothing to remove, Vipps named when it takes it', () => {
    expect(discountPaymentText('PROMOTION_PAYMENT_METHOD_UNSUPPORTED')).toBe(DISCOUNT_TEXT.promotionMethodTakesNoDiscount)
    expect(discountPaymentText('PROMOTION_PAYMENT_METHOD_UNSUPPORTED', { vippsOnly: true })).toBe(
      'Kampanjerabatten kan bare brukes med Vipps. Betal med Vipps for å få rabatten.',
    )
    // The code's refusal on a cart whose discount is only the promotion says the promotion's sentence…
    expect(discountPaymentText('DISCOUNT_PAYMENT_METHOD_UNSUPPORTED', { promotion: true })).toBe(DISCOUNT_TEXT.promotionMethodTakesNoDiscount)
    // …and with a code, the code's («fjern rabatten»), as before.
    expect(discountPaymentText('DISCOUNT_PAYMENT_METHOD_UNSUPPORTED')).toBe(DISCOUNT_TEXT.methodTakesNoDiscount)
    for (const text of [DISCOUNT_TEXT.promotionMethodTakesNoDiscount, DISCOUNT_TEXT.promotionVippsOnlyPayment]) expect(text).not.toMatch(/fjern/i)
  })
})

describe('the promotion\'s conditions and markets', () => {
  it('under the product\'s price when this purchase does not get it: only the conditions it has', () => {
    expect(promotionConditionText({ minQuantity: 2, minSubtotal: '699 Kr' })).toBe('Kampanjepris ved kjøp av 2 varer for minst 699 Kr')
    expect(promotionConditionText({ minQuantity: 3, minSubtotal: null })).toBe('Kampanjepris ved kjøp av 3 varer')
    expect(promotionConditionText({ minQuantity: 1, minSubtotal: '500 Kr' })).toBe('Kampanjepris ved kjøp for minst 500 Kr')
    expect(promotionConditionText({ minQuantity: null, minSubtotal: '' })).toBeNull()
  })

  it('a payment refused for the market names the countries it is for', () => {
    expect(promotionMarketText(['NO'])).toBe('Kampanjen gjelder bare for levering i Norge.')
    expect(promotionMarketText(['no', 'SE'])).toBe('Kampanjen gjelder bare for levering i Norge og Sverige.')
    expect(promotionMarketText(['NO', 'SE', 'DK'])).toBe('Kampanjen gjelder bare for levering i Norge, Sverige og Danmark.')
    expect(promotionMarketText([])).toBe(DISCOUNT_TEXT.promotionMarketMismatch)
    expect(discountPaymentText('PROMOTION_MARKET_MISMATCH', { markets: ['NO'] })).toBe('Kampanjen gjelder bare for levering i Norge.')
    expect(discountPaymentText('PROMOTION_MARKET_MISMATCH')).toBe('Kampanjen gjelder ikke for landet bestillingen skal leveres til.')
  })
})

describe('free shipping, the pill, the banner and the product page\'s block (ADR-0045)', () => {
  it('a free-shipping hint: «Handle for {rest} til for gratis frakt.»', () => {
    expect(promotionHintLead({ kind: 'free_shipping', percentage: 0, itemsMissing: 0, amountMissing: 120 }, '120 Kr')).toBe('Handle for 120 Kr til for gratis frakt.')
  })

  it('the pill: «Tilgjengelig», and «Spar X» only above 500 kr with no line having it', () => {
    expect(promotionPillStatus(449.75, '449,75 Kr')).toBe('Tilgjengelig')
    expect(promotionPillStatus(500, '500 Kr')).toBe('Tilgjengelig')
    expect(promotionPillStatus(500.01, '500,01 Kr')).toBe('Spar 500,01 Kr')
    expect(promotionPillStatus(900, '900 Kr', true)).toBe('Tilgjengelig')
  })

  it('the shipping row: «Gratis (KODE)», «Gratis» without a name', () => {
    expect(freeShippingLabel('FRIFRAKT')).toBe('Gratis (FRIFRAKT)')
    expect(freeShippingLabel('')).toBe('Gratis')
  })

  it('the banner: what it gives, until when, on what conditions', () => {
    expect(promotionGivesText({ percentage: 25 })).toBe('25 % ekstra')
    expect(promotionGivesText({ kind: 'free_shipping', percentage: 0 })).toBe('Gratis frakt')
    expect(promotionUntilText('06.12')).toBe('t.o.m. 06.12')
    expect(promotionConditions({ minQuantity: 2, minSubtotal: '699 Kr' })).toBe('ved kjøp av 2 varer for minst 699 Kr')
  })

  it('the product page with the brand\'s colour, in the brand\'s words (villoid.no): «Rabatten din på 25 % (ekstra) er aktivert», «Gjelder ved kjøp av 2 varer over 699 Kr totalt», «−25%»', () => {
    expect(promotionActivatedText(25)).toBe('Rabatten din på 25 % er aktivert')
    // A product already on sale: «ekstra».
    expect(promotionActivatedText(25, true)).toBe('Rabatten din på 25 % ekstra er aktivert')
    // «over … totalt» is the brand's wording; the amount still counts once it is reached.
    expect(promotionAppliesText({ minQuantity: 2, minSubtotal: '699 Kr' })).toBe('Gjelder ved kjøp av 2 varer over 699 Kr totalt')
    expect(promotionAppliesText({ minQuantity: null, minSubtotal: '699 Kr' })).toBe('Gjelder ved kjøp over 699 Kr totalt')
    expect(promotionAppliesText({ minQuantity: 2, minSubtotal: null })).toBe('Gjelder ved kjøp av 2 varer')
    expect(promotionAppliesText({})).toBeNull()
    expect(percentOffText(25)).toBe('−25%')
    expect(percentOffText(12.5)).toBe('−12,5%')
  })
})

describe('the price before and after (ADR-0046)', () => {
  it('the default labels and notes', () => {
    expect(DISCOUNT_TEXT.priceOriginal).toBe('Opprinnelig')
    expect(DISCOUNT_TEXT.priceLowest).toBe('Siste laveste pris')
    expect(DISCOUNT_TEXT.priceNoteBoth).toBe('Varens veiledende pris og vår laveste pris siste 30 dager')
    expect(DISCOUNT_TEXT.priceNoteOriginal).toBe('Varens veiledende pris')
  })

  it('how far from the reference: «−25 %», or the money with saveType amount', () => {
    expect(priceOffText({ off: -25, saveType: 'percent' })).toBe('−25 %')
    expect(priceOffText({ off: 0, saveType: 'percent' })).toBe('0 %')
    expect(priceOffText({ off: -300, saveType: 'amount' }, '300 Kr')).toBe('−300 Kr')
  })
})

