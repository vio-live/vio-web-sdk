/**
 * What a product says about itself besides its price, imported from the
 * brand's shop: its reviews (the average, 0–5, and how many) and its specs
 * (fit, material, how the size runs).
 *
 * THE ONE PLACE that knows how they arrive. The cards and the product page
 * read them only through `productReviewsOf` / `productSpecsOf`; what the
 * products query asks for them is `PRODUCT_FACTS_SELECTION`. If the gateway
 * names them otherwise, this file is what changes:
 *
 *   review_rating   Float  (0–5)         also reviewRating
 *   review_count    Int                  also reviewCount
 *   specs           ProductSpecs { fit, material, size_insight: "small" | "true" | "large" }
 *                                        also sizeInsight; a JSON string of it too
 *
 * The CDN snapshot (campaigns) writes the products with the gateway's own
 * names — `review_rating`, `review_count`, `specs.size_insight` — so both
 * sources read the same; camelCase is taken too, in case. Missing, null or
 * malformed: nothing — an API that predates them sends none, and the product
 * reads as before.
 *
 * Pure, no DOM.
 */

/** How the size runs, as the shop says it: small, true to size, large. */
export type SizeInsight = 'small' | 'true' | 'large'

/** A product's reviews in its shop: the average (0–5) and how many it is of. */
export interface ProductReviews {
  rating: number
  count: number
}

/** `specs` as the gateway and the CDN snapshot send it (`ProductSpecs`). */
export interface ProductSpecsWire {
  fit?: string | null
  material?: string | null
  size_insight?: string | null
}

/** A product's specs, as the shop wrote them, read (`productSpecsOf`). Only what it says is here. */
export interface ProductSpecs {
  fit?: string
  material?: string
  sizeInsight?: SizeInsight
}

/**
 * What `GetProductsByIds` asks for them, right after `lowest_price`'s place
 * (the `product_reviews_specs` gateway feature: a gateway without them refuses the
 * whole query, so it is asked once more without them).
 */
export const PRODUCT_FACTS_SELECTION = (indent: string): string =>
  [
    'review_rating',
    'review_count',
    'specs {',
    '  fit',
    '  material',
    '  size_insight',
    '}',
  ]
    .map((line) => `${indent}${line}`)
    .join('\n')

/**
 * Products cuts a material longer than this when it imports it, without
 * saying so: one of exactly this length is very likely cut (`wasCut`).
 */
export const MATERIAL_MAX_LENGTH = 200

/** Whether a text the shop wrote was cut at `max` on the way in: exactly that long (characters or UTF-16 units). */
export function wasCut(text: string | undefined, max = MATERIAL_MAX_LENGTH): boolean {
  if (!text) return false
  return text.length === max || [...text].length === max
}

/** A number from a number or a numeric string (a DECIMAL column arrives as one); null otherwise. */
function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value.trim())
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** The first of `keys` the object has a value for (null and undefined skipped). */
function field(source: unknown, ...keys: string[]): unknown {
  if (!source || typeof source !== 'object') return undefined
  const record = source as Record<string, unknown>
  for (const key of keys) {
    const value = record[key]
    if (value !== undefined && value !== null) return value
  }
  return undefined
}

/**
 * The product's reviews: the average (0–5) and the count (a whole number,
 * 0 or more), both or nothing. A rating outside 0–5 is not one.
 */
export function productReviewsOf(product: unknown): ProductReviews | null {
  const rating = numberOf(field(product, 'review_rating', 'reviewRating'))
  const count = numberOf(field(product, 'review_count', 'reviewCount'))
  if (rating === null || count === null) return null
  if (rating < 0 || rating > 5 || count < 0) return null
  return { rating, count: Math.floor(count) }
}

const SIZE_INSIGHTS: ReadonlyArray<SizeInsight> = ['small', 'true', 'large']

/** A text the shop wrote, trimmed; undefined when empty or not text. */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text ? text : undefined
}

/** The product's specs — only what it says; null when it says none. */
export function productSpecsOf(product: unknown): ProductSpecs | null {
  let specs = field(product, 'specs')
  if (typeof specs === 'string') {
    try {
      specs = JSON.parse(specs)
    } catch {
      return null
    }
  }
  if (!specs || typeof specs !== 'object' || Array.isArray(specs)) return null
  const out: ProductSpecs = {}
  const fit = textOf(field(specs, 'fit'))
  const material = textOf(field(specs, 'material'))
  const insight = textOf(field(specs, 'size_insight', 'sizeInsight'))?.toLowerCase()
  if (fit) out.fit = fit
  if (material) out.material = material
  if (insight && (SIZE_INSIGHTS as readonly string[]).includes(insight)) out.sizeInsight = insight as SizeInsight
  return Object.keys(out).length > 0 ? out : null
}
