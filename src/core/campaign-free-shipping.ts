/**
 * The campaign's free shipping (ADR-0051): in Vio's dashboard, per campaign
 * and sponsor, one of the brand's shipping methods can be made free. The
 * bootstrap says so on that sponsor's block of the campaign as
 * `commerce.freeShipping: { shippingId, name, countries }` — the method, its
 * name and the countries it has a price for. Absent when the campaign gives
 * none (or from a Commerce that predates it).
 *
 * Commerce applies it by itself, no code: the cart answers it as a
 * `shipping_discounts[]` entry with `source: 'CAMPAIGN'` (no code, no
 * promotion, title «Gratis frakt»). What the bootstrap says is only what the
 * page shows before the brand's cart has a line; once it has one, the cart's
 * answer is the truth.
 *
 * Pure; never throws.
 */

/** `commerce.freeShipping` of a selling block, checked. */
export interface CampaignFreeShipping {
  /** The brand's shipping method (`shipping.id`) the campaign makes free. */
  shippingId: string
  /** Its name, as the brand calls it; '' when not sent. */
  name: string
  /** ISO countries (upper case) the method has a price for; `[]`: none. */
  countries: string[]
}

/** The longest shipping id the SDK takes (the column is a UUID, 36). */
const SHIPPING_ID_MAX_LENGTH = 64

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/**
 * `commerce.freeShipping` as the SDK keeps it; `null` for anything malformed:
 * not an object, no `shippingId` (a string), or `countries` that is not a
 * list. Countries that are not two letters are dropped, the rest upper-cased
 * and once each.
 */
export function campaignFreeShippingOf(raw: unknown): CampaignFreeShipping | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const c = raw as Record<string, unknown>
  const shippingId = text(c.shippingId)
  if (!shippingId || shippingId.length > SHIPPING_ID_MAX_LENGTH) return null
  if (!Array.isArray(c.countries)) return null
  const countries = [
    ...new Set(c.countries.map((country) => text(country).toUpperCase()).filter((country) => /^[A-Z]{2}$/.test(country))),
  ]
  return { shippingId, name: text(c.name), countries }
}

/** The free shipping is for the page's country (ISO): it is one of its `countries`. */
export function campaignFreeShippingAppliesIn(config: CampaignFreeShipping | null | undefined, country: string | null | undefined): boolean {
  if (!config) return false
  const code = text(country).toUpperCase()
  return !!code && config.countries.includes(code)
}
