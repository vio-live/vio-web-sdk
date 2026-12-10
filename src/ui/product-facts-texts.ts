/**
 * What the cards and the product page say about a product's reviews and
 * specs (core/product-facts.ts), in ONE table: Norwegian bokmål (`nb`, the
 * SDK's language), English, Swedish and Danish. The language is the page's
 * (`vio.locale` / `__VIO_LOCALE__`, `getGlobalLocale`): `nb`, `no`, `nn` →
 * Norwegian; `sv`, `da`, `en` → theirs; anything else → Norwegian, like the
 * rest of the SDK. Numbers follow the page's locale too: «4,4» in nb, sv and
 * da, «4.4» in en.
 *
 * Adding a language: one more object of the type `ProductFactsTexts`
 * (TypeScript says which keys are missing), its entry in `TEXTS` and its tag
 * in `shopperLang`.
 *
 * No DOM and no Lit here.
 */

import type { SizeInsight } from '../core/product-facts.js'
import { getGlobalLocale, pageLocale } from '../core/types.js'

export type ShopperLang = 'nb' | 'en' | 'sv' | 'da'

export interface ProductFactsTexts {
  /** After the count, already formatted: «133 anmeldelser», «1 anmeldelse». */
  reviews: (count: number, formatted: string) => string
  /** Read out for the stars, the rating already formatted: «4,4 av 5 stjerner». */
  ratingLabel: (rating: string) => string
  /** Beside the size picker: how the size runs. */
  sizeInsight: Record<SizeInsight, string>
  /** «Passform: Regular fit». */
  fit: string
  /** «Materiale: 100 % bomull». */
  material: string
  /** Before how the size runs in the details, when the product has no size picker: «Størrelse: Stor i størrelsen». */
  size: string
}

const nb: ProductFactsTexts = {
  reviews: (count, n) => (count === 1 ? `${n} anmeldelse` : `${n} anmeldelser`),
  ratingLabel: (r) => `${r} av 5 stjerner`,
  sizeInsight: { small: 'Liten i størrelsen', true: 'Normal i størrelsen', large: 'Stor i størrelsen' },
  fit: 'Passform',
  material: 'Materiale',
  size: 'Størrelse',
}

const en: ProductFactsTexts = {
  reviews: (count, n) => (count === 1 ? `${n} review` : `${n} reviews`),
  ratingLabel: (r) => `${r} out of 5 stars`,
  sizeInsight: { small: 'Runs small', true: 'True to size', large: 'Runs large' },
  fit: 'Fit',
  material: 'Material',
  size: 'Size',
}

const sv: ProductFactsTexts = {
  reviews: (count, n) => (count === 1 ? `${n} recension` : `${n} recensioner`),
  ratingLabel: (r) => `${r} av 5 stjärnor`,
  sizeInsight: { small: 'Liten i storleken', true: 'Normal i storleken', large: 'Stor i storleken' },
  fit: 'Passform',
  material: 'Material',
  size: 'Storlek',
}

const da: ProductFactsTexts = {
  reviews: (count, n) => (count === 1 ? `${n} anmeldelse` : `${n} anmeldelser`),
  ratingLabel: (r) => `${r} ud af 5 stjerner`,
  sizeInsight: { small: 'Lille i størrelsen', true: 'Normal i størrelsen', large: 'Stor i størrelsen' },
  fit: 'Pasform',
  material: 'Materiale',
  size: 'Størrelse',
}

const TEXTS: Readonly<Record<ShopperLang, ProductFactsTexts>> = { nb, en, sv, da }

/** The language of a locale tag (`nb-NO`, `sv_SE`, `en`…); Norwegian for any other. */
export function shopperLang(locale: unknown = getGlobalLocale()): ShopperLang {
  const tag = String(locale ?? '').trim().toLowerCase()
  if (/^(nb|no|nn)(-|_|$)/.test(tag)) return 'nb'
  if (/^sv(-|_|$)/.test(tag)) return 'sv'
  if (/^da(-|_|$)/.test(tag)) return 'da'
  if (/^en(-|_|$)/.test(tag)) return 'en'
  return 'nb'
}

/** The texts in the page's language (or `lang`'s). */
export function productFactsTexts(lang: ShopperLang = shopperLang()): ProductFactsTexts {
  return TEXTS[lang] ?? nb
}

/** A rating with one decimal, as the page's locale writes it: «4,4», «4.4», «5,0». */
export function formatRating(rating: number, locale: string = pageLocale()): string {
  try {
    return rating.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  } catch {
    return rating.toFixed(1)
  }
}

/** A count as the page's locale writes it: «133», «1 234». */
export function formatCount(count: number, locale: string = pageLocale()): string {
  try {
    return count.toLocaleString(locale, { maximumFractionDigits: 0 })
  } catch {
    return String(Math.round(count))
  }
}
