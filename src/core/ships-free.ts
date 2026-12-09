/**
 * «Fri frakt» on a product card: whether a product is delivered for free
 * before the shopper has anything in the cart.
 *
 * It is free when, among the product's rates for the page's country, a
 * delivery costs nothing — by itself, or because the page's campaign makes
 * one of the brand's shipping methods free (ADR-0051: Commerce then makes
 * free that method and any that costs no more).
 *
 * Unknown is never free: no rates, rates that could not be read, or a rate
 * in another currency than the product's price say nothing. Collecting the
 * order in a shop is not a delivery: a pick-up rate at 0 does not count.
 *
 * Pure; never throws.
 */
import type { CampaignFreeShipping } from './campaign-free-shipping.js'

/** What is read of a shipping rate (`ProductShippingRate` has it all). */
export interface ShipsFreeRate {
  id?: string | null
  name?: string | null
  price: number
  currency?: string | null
}

// «Hent selv», «Hent i butikk», «Local pickup» (Woo's own name), «Click & collect»… A pick-up POINT
// («Pakke til hentested», «Pick-up point») is a delivery and does not match.
const PICK_UP =
  /store pick.?up|pick.?up in.?store|local pick.?up|lokal (?:av)?henting|click.{0,3}collect|klikk.{0,5}hent|hent(?:ing|es)? (?:selv|i butikk|på lager|hos oss)|avhenting|^\s*pick.?up\s*$/i

/** A rate that is the shopper collecting the order, by its name. */
export function isPickUpRate(name: unknown): boolean {
  return typeof name === 'string' && PICK_UP.test(name)
}

export interface ShipsFreeOptions {
  /** The currency of the product's price; a rate in another one is left out. */
  currency?: string | null
  /** The campaign's free shipping, already checked for the page's country (`campaignFreeShippingAppliesIn`). */
  campaign?: CampaignFreeShipping | null
}

/** Whether the rates (a product's, for the page's country) have a free delivery. */
export function productShipsFree(rates: ReadonlyArray<ShipsFreeRate> | null | undefined, options: ShipsFreeOptions = {}): boolean {
  if (!Array.isArray(rates) || !rates.length) return false
  const currency = String(options.currency ?? '').trim().toUpperCase()
  const usable = rates.filter(
    (r) => !!r && Number.isFinite(r.price) && (!r.currency || !currency || String(r.currency).toUpperCase() === currency),
  )
  // What the campaign takes off at most: the price of its method among these rates (by id, else by name).
  let cap: number | null = null
  const campaign = options.campaign
  if (campaign) {
    const name = campaign.name.trim().toLowerCase()
    const method = usable.find(
      (r) => (!!r.id && r.id === campaign.shippingId) || (!!name && String(r.name ?? '').trim().toLowerCase() === name),
    )
    if (method) cap = method.price
  }
  return usable.some((r) => !isPickUpRate(r.name) && (r.price <= 0 || (cap !== null && r.price <= cap)))
}
