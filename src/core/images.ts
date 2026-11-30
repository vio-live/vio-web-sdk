/**
 * Which file of a product image to load for where it is painted.
 *
 * Commerce keeps three size variants of every image in its own storage — boxes
 * of 150, 500 and 1024 px, never cropped and never enlarged — and gives their
 * WebP urls in `image.sizes` (2026-11-30, `Image.sizes` in the gateway and in
 * the CDN snapshot). `image.url` alone is the 1024 px one in the original
 * format: a card two columns wide on a phone paints ~165 px, and a feed photo
 * saved as a 2000x2000 PNG weighs hundreds of KB there against ~20 KB as the
 * 500 px WebP.
 *
 * `sizes` is null for an image that has no variants of its own — one still on
 * the merchant's host — and absent on an older API: then it is `url`, as before.
 */
import type { Product, ProductImage, ProductImageSizes } from './types.js'

/** Where the image is painted. */
export type ImageRole =
  /** A product card, a carousel or reel tile: the 500 px variant. */
  | 'card'
  /** The main image of the product detail, or a card as wide as the page: the 1024 px variant. */
  | 'detail'
  /** A small fixed thumbnail — the detail's gallery strip, a cart line: the 150 px variant. */
  | 'thumb'

/**
 * What to put on the `<img>`: one file, `src`.
 *
 * `srcset` and `sizes` are never set (they stay in the type for hosts written
 * against 0.44.0, which leave them out when undefined). 0.44.0 offered the
 * 500 px and the 1024 px files in a `srcset` and let the browser choose —
 * measured on Boots' article the same day (Lighthouse, 412 px wide at 1.75x):
 * every card image was downloaded TWICE, the 500 px file first and the 1024 px
 * one when the page mounted, 450 KB on top of the 130 KB that were needed; and
 * on a 3x phone a two-column card asked for 585 px, so it loaded the 1024 px
 * file (118 KB where the old 500 px JPEG was 34 KB). One file per place has
 * neither problem, and a card loads what it loaded before, as WebP.
 */
export interface ImageSources {
  src: string
  /** Never set since 0.44.1. */
  srcset?: string
  /** Never set since 0.44.1. */
  sizes?: string
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined

/**
 * The file of one image for a role. Undefined without an image url.
 *
 *   const s = imageSources(product.images[0], 'card')
 *   html`<img src=${s.src} loading="lazy" />`
 *
 * A card as wide as the page (one column on a phone) is better served by
 * `'detail'`: 500 px across 380 px of a dense screen looks soft.
 */
export function imageSources(
  image: Pick<ProductImage, 'url' | 'sizes'> | null | undefined,
  role: ImageRole,
): ImageSources | undefined {
  const url = text(image?.url)
  if (!url) return undefined

  const sizes = (image?.sizes ?? null) as ProductImageSizes | null
  const thumbnail = text(sizes?.thumbnail_webp)
  const medium = text(sizes?.medium_webp)
  const large = text(sizes?.large_webp)

  // The variant of the role, else the nearest bigger one, else `url`.
  const src =
    role === 'thumb' ? (thumbnail ?? medium ?? large) : role === 'card' ? (medium ?? large) : (large ?? medium)
  return { src: src ?? url }
}

/**
 * The first image of a product, as an object: the first variant's, else the
 * product's — the same one `primaryImageUrl` gives the url of. Undefined when
 * the product carries its images in a loose shape (plain strings, `imageUrl`):
 * use `primaryImageUrl` then.
 */
export function primaryImage(product: Product | null | undefined): ProductImage | undefined {
  const isImage = (value: unknown): value is ProductImage =>
    !!value && typeof value === 'object' && typeof (value as ProductImage).url === 'string'
  const fromVariant = product?.variants?.[0]?.images?.[0]
  if (isImage(fromVariant) && fromVariant.url) return fromVariant
  const own = product?.images?.[0]
  return isImage(own) && own.url ? own : undefined
}
