/**
 * The price before and after on a card and the product page, when the brand
 * switches it on in Vio (ADR-0046, core/price-display.ts): the main price —
 * in the promotion's red when reduced — and under it «Opprinnelig: <s>…</s>
 * −25 %» and «Siste laveste pris: <s>…</s> −Y %», with an info button that
 * opens the note. Labels from the brand's configuration, else the SDK's.
 */

import { css, html } from 'lit'
import { formatPrice } from '../core/types.js'
import { displayAmount } from '../core/price-display.js'
import type { PriceDisplayConfig, PriceDisplayView, PriceReference } from '../core/price-display.js'
import { DISCOUNT_TEXT, priceOffText, priceWithPromotion } from './discount-texts.js'

function referenceLine(view: PriceDisplayView, label: string, ref: PriceReference, currency: string | undefined, part: string) {
  const amount = ref.saveType === 'amount' ? formatPrice(displayAmount(view, Math.abs(ref.off)), currency) : undefined
  const price = formatPrice(displayAmount(view, ref.price), currency)
  return html`<span class="price-ref" part=${part}
    >${label}: ${ref.struck ? html`<s>${price}</s>` : price} <span class="price-ref-off">${priceOffText(ref, amount)}</span></span
  >`
}

/**
 * The main price and its reference lines. `noteOpen` / `onToggleNote`: the
 * info button's state, kept by the element (a card stops the tap from
 * opening the product). `promotionTitle`: after a main price that is the
 * promotion's, which one gives it («839 Kr med PROMO25»), as a card says it.
 */
export function renderPriceDisplay(
  view: PriceDisplayView,
  config: PriceDisplayConfig,
  opts: { currency?: string; noteOpen: boolean; onToggleNote: (e: Event) => void; mainClass?: string; promotionTitle?: string },
) {
  const note = view.note === 'both' ? DISCOUNT_TEXT.priceNoteBoth : view.note === 'original' ? DISCOUNT_TEXT.priceNoteOriginal : ''
  return html`<span class="price-main ${view.reduced ? 'reduced' : ''} ${opts.mainClass ?? ''}" part="price-main"
      >${formatPrice(displayAmount(view, view.main), opts.currency)}</span
    >${view.promotion && opts.promotionTitle
      ? html` <span class="price-with-promotion" part="price-with-promotion">${priceWithPromotion(opts.promotionTitle)}</span>`
      : ''}
    ${view.original || view.lowest
      ? html`<span class="price-refs" part="price-refs">
          ${view.original ? referenceLine(view, config.originalLabel || DISCOUNT_TEXT.priceOriginal, view.original, opts.currency, 'price-original') : ''}
          ${view.lowest ? referenceLine(view, config.lowestLabel || DISCOUNT_TEXT.priceLowest, view.lowest, opts.currency, 'price-lowest') : ''}
          ${note
            ? html`<button
                type="button"
                class="price-info"
                part="price-info"
                aria-label=${DISCOUNT_TEXT.priceInfo}
                aria-expanded=${opts.noteOpen ? 'true' : 'false'}
                @click=${opts.onToggleNote}
              ><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"
                  ><circle cx="12" cy="12" r="9"></circle><path d="M12 11v6"></path><circle cx="12" cy="7.5" r="0.6" fill="currentColor"></circle></svg
              ></button>`
            : ''}
          ${note && opts.noteOpen ? html`<span class="price-note" part="price-note" role="note">${note}</span>` : ''}
        </span>`
      : ''}`
}

/** Styles of the price display; add to the component's own. */
export const priceDisplayStyles = css`
  .price-main.reduced { color: var(--vio-promo-price-color, var(--vio-color-accent, #c14a3b)); }
  .price-with-promotion {
    font-size: 0.75em;
    font-weight: 600;
    white-space: nowrap;
    color: var(--vio-promo-price-color, var(--vio-color-accent, #c14a3b));
  }
  .price-refs {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 2px;
    font-size: 12px;
    font-weight: 400;
    line-height: 1.35;
    color: var(--vio-color-text-secondary, #666);
  }
  .price-ref s { color: var(--vio-color-text-tertiary, #999); }
  /* «−48 %» in the reduced price's red, as the brand's web shows it. */
  .price-ref-off { color: var(--vio-promo-price-color, var(--vio-color-accent, #c14a3b)); }
  .price-info {
    align-self: flex-start;
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--vio-color-text-secondary, #666);
    cursor: pointer;
  }
  .price-info svg { width: 16px; height: 16px; display: block; }
  .price-note { font-size: 12px; color: var(--vio-color-text-secondary, #666); }
`
