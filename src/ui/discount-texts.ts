/**
 * Everything the SDK says to the shopper about a discount code — and about
 * the brand's own automatic promotions («Kampanje», ADR-0044) — one place,
 * so a brand can read (and correct) all of it. Norwegian bokmål, short, in
 * the voice of the cart and the checkout.
 *
 * No DOM and no Lit here: `checkout-errors.ts` reads these too.
 */

import type { DiscountReason } from '../core/cart/discount-code.js'

/**
 * After a card's price when it is the promotion's: which one gives it — «839
 * Kr med PROMO25» (Angelo, 2026-12-09: the final price with the code on the
 * card). The promotion's title is the code the brand's own web names.
 */
export function priceWithPromotion(title: string): string {
  return `med ${title}`
}

export const DISCOUNT_TEXT = {
  // ── Lines and totals ──────────────────────────────────────────────────────
  /** The price of a line the code gives away. */
  free: 'Gratis',
  /** Read out before the struck-through list price of a discounted line («Ordinær pris 52 Kr»). */
  listPrice: 'Ordinær pris',
  /** The row of what the code takes off, in the cart, the checkout's summary and the receipt («Rabatt (KODE)» when the code is known). */
  discountRow: 'Rabatt',
  /** Over «Rabatt», for a brand that shows its lowest price: the lines at the prices struck through. */
  goodsRow: 'Varer',
  /** The cart's total when the shipping is not known yet (worked out in the checkout). */
  totalBeforeShipping: 'Totalt uten frakt',

  // ── A gift ────────────────────────────────────────────────────────────────
  /** The redirect overlay while the campaign's gift is being put in the cart, right before Vipps opens. */
  preparingGift: 'Legger til gave …',
  /** A cart that holds only the gift: nothing to pay for. */
  giftOnly: 'Legg til et produkt for å få med gaven.',
  /** A gift line with more than one unit (also when Commerce refuses the payment for it). */
  giftMaxOne: 'Du kan bare få én gave per bestilling. Reduser antallet og prøv igjen.',
  /** On the «+» of a gift line, which does nothing. */
  giftMaxOneShort: 'Maks én gave per bestilling',
  /** On a product's page when the product is the cart's gift already: «Legg i handlekurv» is off. */
  giftInCart: 'Produktet er allerede med som gave. Maks én gave per bestilling.',
  /** The badge over a gift line's name in the cart. */
  giftBadge: 'GAVE',
  /** Under a gift line's name, before its units («Følger med kjøpet ditt · 1 stk»). */
  giftLineNote: 'Følger med kjøpet ditt',
  /** After a count of units («1 stk»). */
  units: 'stk',

  // ── With a code on the cart, only Vipps ───────────────────────────────────
  /** Under the ways to pay that are off while a discount code is on the cart (they would charge list prices). */
  vippsOnly: 'Med rabattkode kan du bare betale med Vipps.',
  /** In place of the ways to pay when none of those on offer takes the discount on the cart (with «Fjern» under it). */
  noDiscountMethod: 'Rabatten kan ikke brukes med betalingsmåtene her. Fjern rabatten for å betale.',
  /** What the «Fjern» under that note is, read out. */
  discountRemoveLabel: 'Fjern rabatten',

  // ── A payment Commerce would not start because of the discount ────────────
  /** The discount could not be worked out right now. */
  discountUnavailable: 'Rabatten kunne ikke beregnes akkurat nå. Prøv igjen om litt.',
  /** The way to pay that was chosen does not take discounts. */
  methodTakesNoDiscount: 'Rabatten kan ikke brukes med denne betalingsmåten. Velg en annen, eller fjern rabatten.',
  /** After a code that is no good any more came off the cart at the payment. */
  cartUpdated: 'Handlekurven er oppdatert – prøv igjen.',

  // ── The «Rabattkode» field (wherever codes are on; `discountField: false` hides it) ──
  /** The field's name: its label and its placeholder. */
  fieldLabel: 'Rabattkode',
  /** The button that sends the code. */
  fieldApply: 'Bruk',
  /** The same button while Commerce asks the brand's shop (one to three seconds). */
  fieldApplying: 'Sjekker…',
  /** Beside the code that is on the cart: takes it off. */
  fieldRemove: 'Fjern',
  /** The same button while the code is being taken off. */
  fieldRemoving: 'Fjerner…',
  /** What the «Fjern» button is, read out. */
  fieldRemoveLabel: 'Fjern rabattkoden',
  /** The code could not be taken off. */
  fieldRemoveFailed: 'Rabattkoden kunne ikke fjernes. Prøv igjen.',
  /** In the field, in place of the code, when the cart carries its campaign's — whose code is never shown. */
  fieldCampaignApplied: 'Rabatt lagt til',

  // ── «Dine rabatter» in the cart: every discount together, and what they save ──
  /** Over the list of the cart's discounts (and read out for it). */
  discountListLabel: 'Dine rabatter',
  /** The name of a campaign's code in that list, when it is not shown and says no title of its own. */
  campaignCode: 'Kampanjekode',
  /** After a promotion's percentage in that list («25 % rabatt»). */
  discountWord: 'rabatt',
  /** The totals' row of several discounts together. */
  discountsTotal: 'Rabatter',
  /** What the discounts and the free shipping save together. */
  youSave: 'Du sparer',
  /** In «Dine rabatter» when none of the cart's discounts applies (only promotions still locked). */
  noDiscounts: 'Ingen aktive rabatter',
  /** The pill of a code that gives a product away. */
  giftPill: 'Gratis gave',
  /** What the × of the gift's pill is, read out. */
  removeGiftLabel: 'Fjern gave-rabatt',
  /** What the × of the free shipping's pill is, read out. */
  removeShippingLabel: 'Fjern gratis frakt',

  // ── Why a code was refused (said for a code the shopper typed; never for the page's own) ──
  couponNotFound: 'Rabattkoden finnes ikke.',
  couponExpired: 'Rabattkoden er ikke lenger gyldig.',
  couponUsageLimit: 'Rabattkoden er brukt opp.',
  couponNotSupported: 'Rabattkoden kan ikke brukes her.',
  couponMinAmount: 'Handlekurven er under minstebeløpet for rabattkoden.',
  couponOtherApplied: 'Du har allerede en rabattkode. Fjern den først.',
  couponUnavailable: 'Vi kunne ikke sjekke rabattkoden akkurat nå. Prøv igjen.',
  couponChanged: 'Rabatten er endret av butikken.',
  /** Any other refusal. */
  couponRefused: 'Rabattkoden kunne ikke brukes.',

  // ── The brand's automatic promotion (no code: Commerce applies it by itself) ──
  /** The row of what the promotion takes off, in the cart, the checkout's summary and the receipt («Kampanje (PARTY25)» with its title). */
  promotionRow: 'Kampanje',
  /** Read out before the promotion's badge on a product card and the product page («Kampanje PARTY25»). */
  promotionBadge: 'Kampanje',
  /** Read out before the price with the promotion on a product («Kampanjepris 899 Kr»). */
  promotionPrice: 'Kampanjepris',
  /** Before what the promotion would save, in the pill over a brand's lines («PARTY25 · Spar 300 Kr»). */
  promotionSave: 'Spar',
  /** Under the ways to pay that are off while a promotion is on the cart, when Vipps is the way that takes it. */
  promotionVippsOnly: 'Med kampanjerabatt kan du bare betale med Vipps.',
  /** The same, when more ways than Vipps take it (or not Vipps): which ones is in the buttons that are on. */
  promotionMethodsOnly: 'Med kampanjerabatt kan du bare betale med betalingsmåtene som støtter rabatt.',
  /** Commerce refused the payment: the way to pay chosen does not take the promotion — and Vipps does. */
  promotionVippsOnlyPayment: 'Kampanjerabatten kan bare brukes med Vipps. Betal med Vipps for å få rabatten.',
  /** The same when it cannot be said that Vipps takes it. */
  promotionMethodTakesNoDiscount: 'Kampanjerabatten kan ikke brukes med denne betalingsmåten. Velg en annen betalingsmåte.',
  /** The promotion was checked again right before charging and gives another total (changed, ended): nothing was charged, the cart was read again. */
  promotionChanged: 'Kampanjen er endret – prisene er oppdatert.',
  /** Commerce refused the payment: the promotion is not for the country the order goes to, and it is not known which it is for («… bare for levering i Norge.» when it is). */
  promotionMarketMismatch: 'Kampanjen gjelder ikke for landet bestillingen skal leveres til.',
  /** The same for free shipping (a code's or a promotion's). */
  freeShippingMarketMismatch: 'Gratis frakt gjelder ikke for landet bestillingen skal leveres til.',
  /** In the pill over a brand's lines, after the promotion's title, until it would save more than 500 kr («PARTY25 · Tilgjengelig»), as the brand's own cart says it. */
  promotionAvailable: 'Tilgjengelig',
  /** Read out for the padlock in that pill. */
  promotionLocked: 'Låst kampanje',
  /** The button of a suggested product that goes straight in the cart. */
  suggestionAdd: 'Legg til',
  /** The button of a suggested product with sizes to choose: opens the product. */
  suggestionChoose: 'Velg',
  /** Read out over the suggested products. */
  suggestionsLabel: 'Forslag for å låse opp kampanjen',

  // ── Free shipping (a code or the brand's promotion, ADR-0045) ─────────────
  /** What a free-shipping promotion gives: in the campaign banner, and a free-shipping hint's pill. */
  freeShipping: 'Gratis frakt',
  /** The shipping row's price when a code or a promotion takes it all off («Gratis (FRIFRAKT)»). */
  shippingFree: 'Gratis',
  /** On the product page's «Frakt & retur», the pill under a delivery the page's campaign makes free (ADR-0051). */
  campaignFreeShippingTag: 'Bare i artikkelen',

  // ── The price before and after, when the brand switches it on in Vio (ADR-0046) ──
  /** Before the compare-at price («veiledende pris»), when the brand's configuration names no label of its own. */
  priceOriginal: 'Opprinnelig',
  /** Before the lowest price of the last 30 days, likewise. */
  priceLowest: 'Siste laveste pris',
  /** The info button's note when the two are the same price. */
  priceNoteBoth: 'Varens veiledende pris og vår laveste pris siste 30 dager',
  /** The info button's note otherwise. */
  priceNoteOriginal: 'Varens veiledende pris',
  /** What the info button is, read out. */
  priceInfo: 'Om prisen',
} as const

/**
 * How far the main price is from a reference price, as the brand's web
 * writes it: «−25 %» (a percentage), or the difference in money («−300 Kr»,
 * `amount` already formatted with its sign stripped) with `saveType: amount`.
 */
export function priceOffText(ref: { off: number; saveType: 'percent' | 'amount' }, amount?: string): string {
  const sign = ref.off < 0 ? '−' : ref.off > 0 ? '+' : ''
  if (ref.saveType === 'amount') return `${sign}${amount ?? String(Math.abs(ref.off))}`
  return `${sign}${Math.abs(ref.off)} %`
}

/** The promotion's row label: «Kampanje (TITTEL)», or «Kampanje» when its title is not known. */
export function promotionRowLabel(title?: string | null): string {
  const shown = typeof title === 'string' ? title.trim() : ''
  return shown ? `${DISCOUNT_TEXT.promotionRow} (${shown})` : DISCOUNT_TEXT.promotionRow
}

/** The pill over a brand's lines: «TITTEL · Spar 300 Kr» (`saving` already formatted); the title alone without a saving. */
export function promotionPillText(title: string, saving?: string | null): string {
  const name = String(title ?? '').trim()
  const amount = typeof saving === 'string' ? saving.trim() : ''
  if (!amount) return name
  return name ? `${name} · ${DISCOUNT_TEXT.promotionSave} ${amount}` : `${DISCOUNT_TEXT.promotionSave} ${amount}`
}

/** A percentage as it is written in bokmål: «25 %», «12,5 %». */
export function percentText(percentage: number): string {
  const n = Number(percentage)
  if (!Number.isFinite(n)) return ''
  const rounded = Math.round(n * 100) / 100
  return `${String(rounded).replace('.', ',')} %`
}

/**
 * What a cart still lacks to unlock a promotion, as the brand's own web says
 * it (`promotion_hints`, ADR-0044): `rest` is the amount still missing,
 * already formatted.
 * - units missing, the amount is reached: «Legg til én vare til for å låse
 *   opp 25 % rabatt» («… 2 varer til …» for more than one);
 * - units and amount missing: «Legg til én vare til for minst {rest} for å
 *   låse opp 25 % rabatt»;
 * - only the amount: «Handle for {rest} til for å låse opp 25 % rabatt».
 * `null` when nothing is missing (the promotion is on, or the hint is empty).
 */
export function promotionHintLead(
  hint: { itemsMissing?: number | null; amountMissing?: number | null; percentage: number; kind?: string },
  rest: string,
): string | null {
  const items = Math.max(0, Math.ceil(Number(hint.itemsMissing) || 0))
  const amount = Number(hint.amountMissing) || 0
  // Free shipping (ADR-0045): «Handle for {rest} til for gratis frakt.»
  const unlock = hint.kind === 'free_shipping' ? 'for gratis frakt' : `for å låse opp ${percentText(hint.percentage)} rabatt`
  const units = items === 1 ? 'én vare' : `${items} varer`
  if (items >= 1 && amount <= 0) return `Legg til ${units} til ${unlock}.`
  if (items >= 1 && amount > 0) return `Legg til ${units} til for minst ${rest} ${unlock}.`
  if (items === 0 && amount > 0) return `Handle for ${rest} til ${unlock}.`
  return null
}

/**
 * The pill's text after the promotion's title, as the brand's own cart says
 * it: «Spar 600 Kr» only when what it would save is above 500 kr
 * (`PROMOTION_PILL_SAVING_MIN`) and no line has it yet; «Tilgjengelig»
 * otherwise. `saving` already formatted.
 */
export function promotionPillStatus(potentialSaving: number, saving: string, onALine = false): string {
  return Number(potentialSaving) > PROMOTION_PILL_SAVING_MIN && !onALine && saving
    ? `${DISCOUNT_TEXT.promotionSave} ${saving}`
    : DISCOUNT_TEXT.promotionAvailable
}

/** Above this saving (major units) the pill says «Spar X» instead of «Tilgjengelig» — the brand's own 50 000 øre. */
export const PROMOTION_PILL_SAVING_MIN = 500

/** The shipping row's price with a discount that takes it all off: «Gratis (FRIFRAKT)», «Gratis» without a name. */
export function freeShippingLabel(name?: string | null): string {
  const shown = typeof name === 'string' ? name.trim() : ''
  return shown ? `${DISCOUNT_TEXT.shippingFree} (${shown})` : DISCOUNT_TEXT.shippingFree
}

/**
 * What a promotion gives, in the campaign banner: «25 % ekstra», or «Gratis
 * frakt» — «Gratis frakt på levering opptil 99 Kr» when it only covers a
 * shipping up to a price (`maxShipping`, already formatted).
 */
export function promotionGivesText(promotion: { kind?: string; percentage: number }, maxShipping?: string | null): string {
  if (promotion.kind !== 'free_shipping') return `${percentText(promotion.percentage)} ekstra`
  const cap = typeof maxShipping === 'string' ? maxShipping.trim() : ''
  return cap ? `${DISCOUNT_TEXT.freeShipping} på levering opptil ${cap}` : DISCOUNT_TEXT.freeShipping
}

/**
 * A promotion's conditions, as a phrase («ved kjøp av 2 varer for minst
 * 699 Kr», «ved kjøp av 2 varer», «ved kjøp for minst 699 Kr»); `null`
 * without any. `minSubtotal` already formatted.
 */
export function promotionConditions(conditions: { minQuantity?: number | null; minSubtotal?: string | null }): string | null {
  const units = Number(conditions.minQuantity) > 1 ? Math.floor(Number(conditions.minQuantity)) : 0
  const amount = typeof conditions.minSubtotal === 'string' ? conditions.minSubtotal.trim() : ''
  if (units && amount) return `ved kjøp av ${units} varer for minst ${amount}`
  if (units) return `ved kjøp av ${units} varer`
  if (amount) return `ved kjøp for minst ${amount}`
  return null
}

/** Over the products that would unlock a promotion, in the cart: «Legg til for å få PARTY25». */
export function promotionSuggestionsHeading(title: string): string {
  return `Legg til for å få ${title}`
}

/** The last day in the banner: «t.o.m. 06.12» (`day` already «dd.mm»). */
export function promotionUntilText(day: string): string {
  return `t.o.m. ${day}`
}

/**
 * On the product page, with the brand's badge colour: «Rabatten din på 25 %
 * er aktivert», and «… 25 % ekstra …» when the product is already on sale
 * (`onSale`: its compare-at price is above its price) — as the brand's web
 * says it (Villoid, 2026-12-04).
 */
export function promotionActivatedText(percentage: number, onSale = false): string {
  return `Rabatten din på ${percentText(percentage)}${onSale ? ' ekstra' : ''} er aktivert`
}

/**
 * Under it, underlined, the conditions in the brand's own words (Villoid,
 * 2026-12-04): «Gjelder ved kjøp av 2 varer over 699 Kr totalt», «Gjelder
 * ved kjøp av 2 varer», «Gjelder ved kjøp over 699 Kr totalt»; `null`
 * without any. «over» is the wording only: the amount counts when it is
 * reached. `minSubtotal` formatted.
 */
export function promotionAppliesText(conditions: { minQuantity?: number | null; minSubtotal?: string | null }): string | null {
  const units = Number(conditions.minQuantity) > 1 ? Math.floor(Number(conditions.minQuantity)) : 0
  const amount = typeof conditions.minSubtotal === 'string' ? conditions.minSubtotal.trim() : ''
  if (units && amount) return `Gjelder ved kjøp av ${units} varer over ${amount} totalt`
  if (units) return `Gjelder ved kjøp av ${units} varer`
  if (amount) return `Gjelder ved kjøp over ${amount} totalt`
  return null
}

/** Beside the struck price on the product page: «−25%» — the reduction against THAT struck price (`percentage` already worked out from the two). */
export function percentOffText(percentage: number): string {
  const n = Math.round(Number(percentage) * 100) / 100
  return Number.isFinite(n) && n > 0 ? `−${String(n).replace('.', ',')}%` : ''
}

/**
 * The note under the ways to pay a discount turned off: the code's
 * («Med rabattkode …»), or — `promotion`, a cart whose discount is only the
 * brand's promotion — the promotion's: «… bare betale med Vipps» when Vipps
 * is the way that takes it (`vippsOnly`), else the general one.
 */
export function discountOnlyNote(ctx: { promotion?: boolean; vippsOnly?: boolean } = {}): string {
  if (!ctx.promotion) return DISCOUNT_TEXT.vippsOnly
  return ctx.vippsOnly === false ? DISCOUNT_TEXT.promotionMethodsOnly : DISCOUNT_TEXT.promotionVippsOnly
}

/**
 * Under the promotion's price on the product page, when buying it as it is
 * would not get it (ADR-0044): its conditions, only those it has —
 * «Kampanjepris ved kjøp av 2 varer for minst 699 Kr», «… av 2 varer»,
 * «… for minst 699 Kr». `minSubtotal` already formatted. `null` without
 * conditions (one unit is enough).
 */
export function promotionConditionText(conditions: { minQuantity?: number | null; minSubtotal?: string | null }): string | null {
  const phrase = promotionConditions(conditions)
  return phrase ? `Kampanjepris ${phrase}` : null
}

/** The bokmål names of the countries the SDK sells to; any other through `Intl.DisplayNames`, else its code. */
const COUNTRY_NAMES: Readonly<Record<string, string>> = { NO: 'Norge', SE: 'Sverige', DK: 'Danmark', FI: 'Finland' }

function countryName(code: string): string {
  const iso = String(code ?? '').trim().toUpperCase()
  if (!iso) return ''
  if (COUNTRY_NAMES[iso]) return COUNTRY_NAMES[iso]!
  try {
    return new Intl.DisplayNames(['nb'], { type: 'region' }).of(iso) ?? iso
  } catch {
    return iso
  }
}

/** «Norge», «Norge og Sverige», «Norge, Sverige og Danmark». */
function namesList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} og ${names[names.length - 1]}`
}

/**
 * Commerce refused the payment because the promotion is not for the country
 * the order goes to: «Kampanjen gjelder bare for levering i Norge.» from its
 * `markets` (ISO codes); the general sentence when they are not known.
 */
export function promotionMarketText(markets?: ReadonlyArray<string> | null, ctx: { freeShipping?: boolean } = {}): string {
  const names = [...new Set((markets ?? []).map(countryName).filter(Boolean))]
  // Free shipping (ADR-0045): «Gratis frakt gjelder bare for levering i Norge.»
  const what = ctx.freeShipping ? 'Gratis frakt' : 'Kampanjen'
  if (names.length === 0) return ctx.freeShipping ? DISCOUNT_TEXT.freeShippingMarketMismatch : DISCOUNT_TEXT.promotionMarketMismatch
  return `${what} gjelder bare for levering i ${namesList(names)}.`
}

/** The row's label: «Rabatt», or «Rabatt (KODE)» when the code is known. */
export function discountRowLabel(code?: string | null): string {
  const shown = typeof code === 'string' ? code.trim() : ''
  return shown ? `${DISCOUNT_TEXT.discountRow} (${shown})` : DISCOUNT_TEXT.discountRow
}

/**
 * Why a code was refused, for the shopper: Commerce's stable word
 * (`COUPON_EXPIRED`…) as a sentence; any other word, or none, is the generic
 * one.
 */
export function couponReasonText(reason: string | null | undefined): string {
  switch (reason) {
    case 'COUPON_NOT_FOUND':
      return DISCOUNT_TEXT.couponNotFound
    case 'COUPON_EXPIRED':
      return DISCOUNT_TEXT.couponExpired
    case 'COUPON_USAGE_LIMIT':
      return DISCOUNT_TEXT.couponUsageLimit
    case 'COUPON_NOT_SUPPORTED':
      return DISCOUNT_TEXT.couponNotSupported
    case 'COUPON_MIN_AMOUNT':
      return DISCOUNT_TEXT.couponMinAmount
    case 'COUPON_OTHER_APPLIED':
      return DISCOUNT_TEXT.couponOtherApplied
    case 'COUPON_CHANGED':
      return DISCOUNT_TEXT.couponChanged
    case 'COUPON_UNAVAILABLE':
    case 'DISCOUNT_UNAVAILABLE':
      return DISCOUNT_TEXT.couponUnavailable
    default:
      return DISCOUNT_TEXT.couponRefused
  }
}

/**
 * What the shopper reads when Commerce would not start a payment because of
 * the cart's discount. A code that is no good any more has come off the cart
 * by then (`CartManager.discountRefusedAtPayment`): the sentence says why,
 * and that the cart is ready for another try. `ctx.promotion`: the cart's
 * discount is only the brand's promotion (it cannot be removed);
 * `ctx.vippsOnly`: Vipps is the way to pay that takes it; `ctx.markets`: the
 * countries the brand's promotions are for (the market's refusal names them).
 */
export function discountPaymentText(
  reason: DiscountReason,
  ctx: { promotion?: boolean; vippsOnly?: boolean; markets?: ReadonlyArray<string> | null; freeShipping?: boolean } = {},
): string {
  switch (reason) {
    case 'PROMOTION_CHANGED':
      return DISCOUNT_TEXT.promotionChanged
    case 'PROMOTION_MARKET_MISMATCH':
      return promotionMarketText(ctx.markets, { freeShipping: ctx.freeShipping })
    case 'PROMOTION_PAYMENT_METHOD_UNSUPPORTED':
      return ctx.vippsOnly ? DISCOUNT_TEXT.promotionVippsOnlyPayment : DISCOUNT_TEXT.promotionMethodTakesNoDiscount
    case 'GIFT_MAX_ONE_UNIT':
      return DISCOUNT_TEXT.giftMaxOne
    case 'CHECKOUT_AMOUNT_ZERO':
      return DISCOUNT_TEXT.giftOnly
    case 'DISCOUNT_UNAVAILABLE':
      return DISCOUNT_TEXT.discountUnavailable
    case 'DISCOUNT_PAYMENT_METHOD_UNSUPPORTED':
      // A cart whose discount is only the brand's promotion: «fjern rabatten» is not something the shopper can do.
      if (ctx.promotion) return ctx.vippsOnly ? DISCOUNT_TEXT.promotionVippsOnlyPayment : DISCOUNT_TEXT.promotionMethodTakesNoDiscount
      return DISCOUNT_TEXT.methodTakesNoDiscount
    case 'COUPON_UNAVAILABLE':
      return DISCOUNT_TEXT.couponUnavailable
    case 'COUPON_OTHER_APPLIED':
      return DISCOUNT_TEXT.couponOtherApplied
    default:
      return `${couponReasonText(reason)} ${DISCOUNT_TEXT.cartUpdated}`
  }
}
