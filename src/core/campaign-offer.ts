/**
 * What the page's campaign offers a brand's shopper BEFORE the brand's cart
 * has a line — what the reel and the product page say on the video and on
 * the photo: «Gratis frakt», «Kjøp nå og få gave», «Kampanjen slutter om».
 *
 * The campaign is the one whose code goes on the brand's cart on this page
 * (`discountCampaignFor`), so the page never promises what the cart of that
 * same page would not get. Of it:
 *
 * - `endsAt`: the campaign's `endDate`, when it is an instant; `null` for a
 *   campaign without an end.
 * - `gift` / `freeShipping`: what its codes give, as the bootstrap says it on
 *   the sponsor's block — `discount: { ref, gift?: true, freeShipping?: true }`.
 * - `giftProductId`: which product the gift is, when Commerce says it
 *   (`discount.giftProductId`, a product id) — one gift, the same for any
 *   cart. Absent, or from a Commerce that predates the field: not known, and
 *   the page says «Kjøp nå og få gave» without showing a product.
 *   Commerce sends each only when one of the campaign's codes gives it to ANY
 *   cart of the brand, with no other condition. The code itself never reaches
 *   the page. Absent (also from a Commerce that predates the fields) is no:
 *   unknown is never promised. Nor is anything promised to a brand none of
 *   whose ways to pay takes discounts (`sponsorTakesDiscounts`): Commerce
 *   would not apply the code.
 *
 * Free shipping the campaign gives WITHOUT a code (ADR-0051,
 * `commerce.freeShipping`) is not here: `campaign-free-shipping.ts` and
 * `ships-free.ts` read it against the product's rates.
 *
 * Once the brand's cart has a line, the cart's answer is the truth.
 *
 * Pure; never throws.
 */
import { discountCampaignFor, sponsorBlockIn, sponsorDiscountRef, sponsorTakesDiscounts } from './campaign-discount.js'
import { toNumber, type CampaignHint } from './slots.js'
import type { BootstrapResponse } from './types.js'

type BootLike = Pick<BootstrapResponse, 'campaign' | 'campaigns' | 'primarySponsor' | 'secondarySponsors'>

/** What a campaign offers a brand's shopper on this page. */
export interface CampaignOffer {
  campaignId: number
  /** One of the campaign's codes adds a gift to any cart of the brand. */
  gift: boolean
  /** The product that gift is, when Commerce names it; absent: not known (the label alone). */
  giftProductId?: number
  /** One of the campaign's codes frees the delivery of any cart of the brand. */
  freeShipping: boolean
  /** When the campaign ends (an ISO instant); `null`: no end. */
  endsAt: string | null
}

/** An instant as the bootstrap sends it (`2026-12-31T22:59:00.000Z`), checked; `null` for anything else. */
function instantOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text || text.length > 40) return null
  return Number.isFinite(Date.parse(text)) ? text : null
}

/**
 * The offer of the page's campaign for `sponsorId` (`candidates`: the page's
 * campaigns, in precedence order — as `campaignDiscountFor` takes them);
 * `null` when no campaign of the page has the sponsor.
 */
export function campaignOfferFor(
  boot: BootLike | null | undefined,
  sponsorId: number,
  candidates: CampaignHint,
): CampaignOffer | null {
  try {
    const campaign = discountCampaignFor(boot, sponsorId, candidates)
    const campaignId = toNumber(campaign?.id)
    if (!campaign || campaignId === undefined) return null
    const block = sponsorBlockIn(campaign, sponsorId) as { discount?: unknown; commerce?: unknown } | undefined
    const discount = block?.discount as { gift?: unknown; giftProductId?: unknown; freeShipping?: unknown } | null | undefined
    // A discount without a reference is not one the cart gets.
    const given = !!sponsorDiscountRef(block) && sponsorTakesDiscounts(block?.commerce)
    const gift = given && discount?.gift === true
    // A product id as Commerce sends it: a whole number above zero, as a number.
    const giftId = typeof discount?.giftProductId === 'number' && Number.isInteger(discount.giftProductId) && discount.giftProductId > 0 ? discount.giftProductId : null
    return {
      campaignId,
      gift,
      ...(gift && giftId !== null ? { giftProductId: giftId } : {}),
      freeShipping: given && discount?.freeShipping === true,
      endsAt: instantOf(campaign.endDate),
    }
  } catch {
    return null
  }
}

/** What is left until an instant, in whole units. */
export interface TimeLeft {
  days: number
  hours: number
  minutes: number
  seconds: number
}

/**
 * The longest wait a countdown shows: under a hundred days, so the days fit
 * the two figures of its box. A campaign that ends later has no countdown yet.
 */
export const COUNTDOWN_MAX_MS = 100 * 24 * 60 * 60 * 1000

/**
 * What is left until `endsAt` at `now`; `null` when there is no end, it is
 * not an instant, it has passed, or it is `COUNTDOWN_MAX_MS` or more away.
 */
export function timeLeftUntil(endsAt: string | null | undefined, now: number = Date.now()): TimeLeft | null {
  const end = typeof endsAt === 'string' ? Date.parse(endsAt) : NaN
  if (!Number.isFinite(end) || !Number.isFinite(now)) return null
  const left = end - now
  if (left <= 0 || left >= COUNTDOWN_MAX_MS) return null
  const total = Math.floor(left / 1000)
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
}

/**
 * How much lower today's price is than the price before, as a whole
 * percentage (1–99); `null` when there is no lower price to speak of.
 */
export function percentOff(price: number | null | undefined, before: number | null | undefined): number | null {
  const now = Number(price)
  const was = Number(before)
  if (!Number.isFinite(now) || !Number.isFinite(was) || now < 0 || was <= 0 || was <= now) return null
  const percent = Math.round(((was - now) / was) * 100)
  return percent >= 1 && percent <= 99 ? percent : null
}
