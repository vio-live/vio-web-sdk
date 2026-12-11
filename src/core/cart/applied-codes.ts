/**
 * The codes on a cart one by one (GetCart `applied_codes`, behind the
 * gateway feature `cart_applied_codes`). A cart can carry more than one code
 * — a campaign's set: a gift code and a free-shipping code — and each comes
 * off on its own by its `ref` (`DeleteAppliedDiscount(cart_id, ref)`), with
 * its gift lines and its free shipping; the others stay.
 *
 * Pure; never throws on odd answers.
 */

import type { CartAppliedCode, CartShippingDiscount } from './types.js'

const cents = (n: number): number => Math.round(n * 100) / 100

/** A ref as the answer gives it — a string, or a number (a row id) — as a string; `''` for anything else. */
function refOf(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function positiveInt(value: unknown): number | undefined {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined
}

/** What a cart answer says of its codes (`applied_codes[]`, snake_case), in its order. `[]` for anything else. */
export function appliedCodesOf(raw: unknown): CartAppliedCode[] {
  if (!Array.isArray(raw)) return []
  const out: CartAppliedCode[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    const ref = refOf(e.ref)
    // Without its ref a code cannot be taken off on its own: not one of these.
    if (!ref || out.some((c) => c.ref === ref)) continue
    const source = typeof e.source === 'string' && e.source.trim() ? e.source.trim().toUpperCase() : 'CODE'
    const code = typeof e.code === 'string' ? e.code.trim() : ''
    const campaignId = positiveInt(e.campaign_id)
    const amount = typeof e.amount === 'number' ? e.amount : Number(e.amount)
    const gifts = Array.isArray(e.gift_product_ids) ? e.gift_product_ids.map(positiveInt).filter((n): n is number => n !== undefined) : []
    out.push({
      ref,
      source,
      ...(code ? { code } : {}),
      ...(campaignId ? { campaignId } : {}),
      amount: Number.isFinite(amount) && amount > 0 ? cents(amount) : 0,
      giftProductIds: [...new Set(gifts)],
      freeShipping: e.free_shipping === true,
    })
  }
  return out
}

/** The cart carries codes its `applied_codes` names (whatever `discount_code` / `discount_source` say). */
export function carriesAppliedCodes(cart: { appliedCodes?: ReadonlyArray<CartAppliedCode> } | null | undefined): boolean {
  return Array.isArray(cart?.appliedCodes) && cart!.appliedCodes.length > 0
}

/**
 * What a code takes off the cart, all of it: the goods (a gift's value
 * included) and — the code whose free shipping it is — the shipping, as the
 * cart's `shipping_discounts` entry of source `CODE` says.
 */
export function appliedCodeSaving(
  code: Pick<CartAppliedCode, 'amount' | 'freeShipping'>,
  shippingDiscounts?: ReadonlyArray<CartShippingDiscount> | null,
): number {
  const shipping = code.freeShipping
    ? (Array.isArray(shippingDiscounts) ? shippingDiscounts : []).filter((d) => d?.source === 'CODE').reduce((sum, d) => sum + (Number(d.amount) || 0), 0)
    : 0
  return cents(Math.max(0, code.amount) + Math.max(0, shipping))
}
