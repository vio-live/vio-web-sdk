/**
 * The products of a channel the page already has (ADR-0045, the unlock
 * suggestions under a promotion's hint): those the SDK's commerce client
 * loaded for that channel's key on this page load — from the CDN snapshot or
 * from the API. The suggestions never ask the API for products of their own.
 *
 * Kept per commerce key, at most `MAX_PER_KEY` (the latest kept). Never throws.
 */

import type { Product } from './types.js'

const MAX_PER_KEY = 500

function store(): Map<string, Map<number, Product>> {
  const g = globalThis as { __VIO_CHANNEL_PRODUCTS__?: Map<string, Map<number, Product>> }
  if (!(g.__VIO_CHANNEL_PRODUCTS__ instanceof Map)) g.__VIO_CHANNEL_PRODUCTS__ = new Map()
  return g.__VIO_CHANNEL_PRODUCTS__
}

/** Products a channel's client loaded (its commerce key), kept for the page load. */
export function rememberChannelProducts(commerceKey: string, products: ReadonlyArray<unknown> | null | undefined): void {
  try {
    if (!commerceKey || !Array.isArray(products)) return
    let byId = store().get(commerceKey)
    if (!byId) {
      byId = new Map()
      store().set(commerceKey, byId)
    }
    for (const p of products) {
      const id = Number((p as { id?: unknown } | null)?.id)
      if (!Number.isSafeInteger(id) || id <= 0 || !p || typeof p !== 'object' || !('price' in p)) continue
      byId.delete(id)
      byId.set(id, p as Product)
    }
    while (byId.size > MAX_PER_KEY) byId.delete(byId.keys().next().value as number)
  } catch {
    /* a convenience: never breaks a product load */
  }
}

/** The products a channel's client has loaded on this page, by its commerce key. */
export function rememberedChannelProducts(commerceKey: string): Product[] {
  try {
    return [...(store().get(commerceKey)?.values() ?? [])]
  } catch {
    return []
  }
}

/** Tests only: forget them all. */
export function resetChannelProducts(): void {
  store().clear()
}
