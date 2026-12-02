/**
 * Products to unlock a promotion, under a brand's hint in the cart — as the
 * brand's own cart block does (ADR-0045): up to three products of the same
 * channel that the promotion is for, in stock, not in the cart, the cheapest
 * that reach the amount still missing first (`pickUnlockSuggestions`). Each
 * with its image, name, price (the promotion's price when it is a
 * percentage) and «Legg til» — or «Velg» for a product with sizes to choose,
 * which opens it.
 *
 * Only products the page already has (`Vio.channelProducts`: the CDN snapshot,
 * and those the SDK loaded): no request of their own. Nothing when none
 * qualifies.
 */

import { css, html } from 'lit'
import { Vio } from '../core/client.js'
import { imageSources, primaryImage } from '../core/images.js'
import { formatPrice, primaryImageUrl, type Product, type SponsorPromotion } from '../core/types.js'
import { pickUnlockSuggestions, promotionUnitPrice } from '../core/promotions.js'
import type { CartPromotionHint, SponsorCartState } from '../core/cart/types.js'
import { DISCOUNT_TEXT } from './discount-texts.js'

/** The products to suggest for a cart's hint; `[]` when none, or when the promotion's products are not known. */
export function suggestionsFor(
  cart: Pick<SponsorCartState, 'sponsorId' | 'channelId' | 'items' | 'currency'>,
  hint: CartPromotionHint,
  promotion: SponsorPromotion | null,
): Product[] {
  try {
    // A percentage is for some products: without the bootstrap's list, nothing to suggest.
    const productIds = promotion?.productIds ?? []
    if (hint.kind !== 'free_shipping' && productIds.length === 0) return []
    const facade = Vio as unknown as { channelProducts?: typeof Vio.channelProducts }
    if (typeof facade.channelProducts !== 'function') return []
    const ctx = cart.channelId ? { channelId: cart.channelId, retired: true } : {}
    const products = facade.channelProducts.call(Vio, cart.sponsorId, ctx)
    if (products.length === 0) return []
    return pickUnlockSuggestions(products, {
      productIds,
      inCart: cart.items.map((i) => i.productId),
      amountMissing: hint.amountMissing,
      currency: cart.currency,
    })
  } catch {
    return []
  }
}

/** A product with more than one variant: its size is chosen on its page. */
export function needsChoice(product: Product): boolean {
  return Array.isArray(product.variants) && product.variants.length > 1
}

/** The variant a product without a choice is added with: its only one, when it has one. */
export function onlyVariantId(product: Product): number | undefined {
  return Array.isArray(product.variants) && product.variants.length === 1 ? product.variants[0]!.id : undefined
}

/** The suggestions as the cart draws them; `onAdd` for «Legg til», `onChoose` for «Velg». */
export function renderPromotionSuggestions(
  products: ReadonlyArray<Product>,
  opts: {
    hint: CartPromotionHint
    promotion: SponsorPromotion | null
    currency?: string
    onAdd: (product: Product) => void
    onChoose: (product: Product) => void
  },
) {
  if (products.length === 0) return ''
  return html`<ul class="promo-suggestions" part="promotion-suggestions" aria-label=${DISCOUNT_TEXT.suggestionsLabel}>
    ${products.map((product) => {
      const price = product.price?.amount_incl_taxes ?? product.price?.amount ?? 0
      const currency = product.price?.currency_code || opts.currency
      const withPromotion =
        opts.hint.kind !== 'free_shipping' && opts.promotion && opts.promotion.productIds.includes(Number(product.id))
          ? promotionUnitPrice(price, opts.promotion.percentage)
          : null
      const src = imageSources(primaryImage(product), 'thumb')?.src || primaryImageUrl(product) || ''
      const choose = needsChoice(product)
      return html`<li class="promo-suggestion" part="promotion-suggestion">
        <span class="promo-suggestion-image">${src ? html`<img src=${src} alt="" loading="lazy" />` : ''}</span>
        <span class="promo-suggestion-text">
          <span class="promo-suggestion-name">${product.title}</span>
          <span class="promo-suggestion-price">${withPromotion !== null && withPromotion < price
            ? html`<span class="promo-net-price">${formatPrice(withPromotion, currency)}</span>
                <s class="promo-suggestion-before">${formatPrice(price, currency)}</s>`
            : formatPrice(price, currency)}</span>
        </span>
        <button
          type="button"
          class="promo-suggestion-add"
          part="promotion-suggestion-add"
          data-vio-cta=${choose ? 'suggestion_choose' : 'suggestion_add'}
          aria-label=${`${choose ? DISCOUNT_TEXT.suggestionChoose : DISCOUNT_TEXT.suggestionAdd} ${product.title}`}
          @click=${() => (choose ? opts.onChoose(product) : opts.onAdd(product))}
        >
          ${choose ? DISCOUNT_TEXT.suggestionChoose : DISCOUNT_TEXT.suggestionAdd}
        </button>
      </li>`
    })}
  </ul>`
}

/** Styles of the suggestions; add to the component's own. */
export const promotionSuggestionStyles = css`
  .promo-suggestions {
    list-style: none;
    margin: 4px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-self: stretch;
  }
  .promo-suggestion {
    display: grid;
    grid-template-columns: 44px 1fr auto;
    gap: 10px;
    align-items: center;
  }
  .promo-suggestion-image {
    width: 44px;
    height: 44px;
    background: var(--vio-color-surface-muted, #f2f2f2);
    overflow: hidden;
  }
  .promo-suggestion-image img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .promo-suggestion-text { display: flex; flex-direction: column; min-width: 0; font-size: 13px; line-height: 1.3; }
  .promo-suggestion-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .promo-suggestion-price { font-weight: 600; }
  .promo-suggestion-before { margin-left: 6px; font-weight: 400; color: var(--vio-color-text-tertiary, #999); }
  .promo-suggestion-add {
    height: 32px;
    padding: 0 12px;
    border: 1px solid var(--vio-color-text, #0a0a0a);
    border-radius: var(--vio-radius-md, 4px);
    background: transparent;
    color: var(--vio-color-text, #0a0a0a);
    font-family: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
`
