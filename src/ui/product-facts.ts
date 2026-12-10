/**
 * A product's reviews and specs on the page (core/product-facts.ts reads
 * them, product-facts-texts.ts words them):
 *
 * - the card's line «★ 4,4 (133)», from CARD_MIN_REVIEWS reviews;
 * - the product page's stars and «4,4 · 133 anmeldelser» under the title;
 * - how the size runs, under the size picker («Stor i størrelsen»);
 * - «Passform: …» and «Materiale: …» in its details.
 *
 * Nothing at all for a product that says none of it.
 */

import { css, html, nothing } from 'lit'
import { HIGHLIGHT_ICONS } from './highlights.js'
import { productReviewsOf, wasCut, type ProductReviews, type ProductSpecs, type SizeInsight } from '../core/product-facts.js'
import { formatCount, formatRating, productFactsTexts } from './product-facts-texts.js'

/**
 * A card shows the stars from this many reviews: fewer say little, and a
 * «5,0» from one review reads as made up.
 */
export const CARD_MIN_REVIEWS = 5
/** The product page shows them from the first review (with the count beside them). */
export const DETAIL_MIN_REVIEWS = 1

/** The star of the SDK's line icons (highlights), filled here. */
const STAR = HIGHLIGHT_ICONS.star ?? ''

const star = () => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d=${STAR}></path></svg>`

/** What a card shows of a product's reviews: «4,4 (133)» and what is read out for it; null below CARD_MIN_REVIEWS. */
export function cardReviewsView(rating: unknown, count: unknown): { text: string; label: string } | null {
  const reviews = productReviewsOf({ review_rating: rating, review_count: count })
  if (!reviews || reviews.count < CARD_MIN_REVIEWS) return null
  const texts = productFactsTexts()
  const r = formatRating(reviews.rating)
  const n = formatCount(reviews.count)
  return { text: `${r} (${n})`, label: `${texts.ratingLabel(r)}, ${texts.reviews(reviews.count, n)}` }
}

/** The card's line: one star, «4,4 (133)». */
export function renderCardRating(view: { text: string } | null) {
  if (!view) return nothing
  return html`<div class="rating" part="rating">${star()}<span class="rating-text">${view.text}</span></div>`
}

/** The product page's line under the title: five stars filled to the rating, «4,4 · 133 anmeldelser». */
export function renderDetailRating(reviews: ProductReviews | null) {
  if (!reviews || reviews.count < DETAIL_MIN_REVIEWS) return nothing
  const texts = productFactsTexts()
  const r = formatRating(reviews.rating)
  // The filled row covers whole stars (each 1em plus its gap) and the part of the next one.
  const whole = Math.floor(reviews.rating)
  const part = Math.round((reviews.rating - whole) * 100) / 100
  const five = [0, 1, 2, 3, 4].map(star)
  return html`<div class="rating" part="rating">
    <span class="stars" role="img" aria-label=${texts.ratingLabel(r)}>
      <span class="stars-row">${five}</span>
      <span class="stars-row stars-fill" style=${`width: calc(${whole} * (1em + var(--vio-rating-gap, 2px)) + ${part}em)`}>${five}</span>
    </span>
    <span class="rating-text">${r} · ${texts.reviews(reviews.count, formatCount(reviews.count))}</span>
  </div>`
}

/** Under the size picker: how the size runs. */
export function renderSizeInsight(insight: SizeInsight | undefined) {
  if (!insight) return nothing
  return html`<p class="size-insight" part="size-insight">${productFactsTexts().sizeInsight[insight]}</p>`
}

/**
 * In the product's details: «Passform: …», «Materiale: …» — the ones it says
 * — and, with `sizeInsight` (a product without a size picker to put it
 * under), «Størrelse: Stor i størrelsen». A material Products cut on import
 * ends in «…».
 */
export function renderProductFacts(specs: ProductSpecs | null, opts: { sizeInsight?: boolean } = {}) {
  const insight = opts.sizeInsight ? specs?.sizeInsight : undefined
  if (!specs?.fit && !specs?.material && !insight) return nothing
  const texts = productFactsTexts()
  const material = specs?.material ? `${specs.material}${wasCut(specs.material) ? '…' : ''}` : ''
  return html`<div class="product-facts" part="product-facts">
    ${specs?.fit ? html`<p class="fact fact-fit"><span class="fact-label">${texts.fit}:</span> ${specs.fit}</p>` : nothing}
    ${material ? html`<p class="fact fact-material"><span class="fact-label">${texts.material}:</span> ${material}</p>` : nothing}
    ${insight
      ? html`<p class="fact fact-size"><span class="fact-label">${texts.size}:</span> ${texts.sizeInsight[insight]}</p>`
      : nothing}
  </div>`
}

/**
 * The stars, in the card and the product page: the text colour by default
 * (`--vio-rating-color`), outlined where the rating does not reach.
 */
export const ratingStyles = css`
  .rating {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-variant-numeric: tabular-nums;
  }
  .rating svg {
    flex: 0 0 auto;
    width: 1em;
    height: 1em;
    fill: var(--vio-rating-color, var(--vio-color-text, #0a0a0a));
    stroke: var(--vio-rating-color, var(--vio-color-text, #0a0a0a));
    stroke-width: 1.3;
    stroke-linejoin: round;
  }
  .stars { position: relative; display: inline-flex; flex: 0 0 auto; }
  .stars-row { display: inline-flex; gap: var(--vio-rating-gap, 2px); }
  .stars-row:not(.stars-fill) svg { fill: none; }
  .stars-fill {
    position: absolute;
    top: 0;
    left: 0;
    overflow: hidden;
    white-space: nowrap;
  }
  .rating-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
`

/** The product page's: the line under the title, the size insight and the details. */
export const productFactsDetailStyles = css`
  .headline .rating {
    font-size: var(--vio-detail-rating-size, 14px);
    color: var(--vio-color-text-secondary, #666);
  }
  .size-insight {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: var(--vio-color-text-secondary, #666);
  }
  .product-facts {
    border-top: 1px solid var(--vio-color-border, #e5e5e5);
    padding: 14px 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--vio-color-text-secondary, #444);
  }
  .product-facts .fact { margin: 0; }
  .product-facts .fact-label { font-weight: 600; color: var(--vio-color-text, #0a0a0a); }
`
