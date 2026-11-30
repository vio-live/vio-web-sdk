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
  /** A product card, a carousel or reel tile: up to about half a phone, or ~320 px. */
  | 'card'
  /** The main image of the product detail. */
  | 'detail'
  /** A small fixed thumbnail: the detail's gallery strip, a cart line. */
  | 'thumb'

/** What to put on the `<img>`: `srcset` and `sizes` are absent when only `url` is known. */
export interface ImageSources {
  src: string
  srcset?: string
  sizes?: string
}

/** The widths of the boxes the variants fit in (the real width may be smaller: nothing is enlarged). */
const THUMBNAIL_W = 150
const MEDIUM_W = 500
const LARGE_W = 1024

/**
 * The `sizes` attribute of each role. `auto` lets a browser that knows it use
 * the laid-out width of a lazy image; the rest is for the others.
 */
const SIZES: Record<ImageRole, string> = {
  card: 'auto, (max-width: 640px) 50vw, 320px',
  detail: 'auto, (max-width: 640px) 100vw, 640px',
  thumb: '80px',
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined

/** `url 500w, url 1024w`, skipping the ones that are missing. */
const srcsetOf = (entries: [string | undefined, number][]): string | undefined => {
  const parts = entries.filter(([url]) => url).map(([url, width]) => `${url} ${width}w`)
  return parts.length > 0 ? parts.join(', ') : undefined
}

/**
 * The sources of one image for a role. Undefined without an image url.
 *
 *   const s = imageSources(product.images[0], 'card')
 *   html`<img src=${s.src} srcset=${ifDefined(s.srcset)} sizes=${ifDefined(s.sizes)} loading="lazy" />`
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
  if (!thumbnail && !medium && !large) return { src: url }

  if (role === 'thumb') {
    return {
      src: thumbnail ?? medium ?? url,
      srcset: srcsetOf([
        [thumbnail, THUMBNAIL_W],
        [medium, MEDIUM_W],
      ]),
      sizes: SIZES.thumb,
    }
  }
  return {
    src: (role === 'card' ? (medium ?? large) : (large ?? medium)) ?? url,
    srcset: srcsetOf([
      [medium, MEDIUM_W],
      [large, LARGE_W],
    ]),
    sizes: SIZES[role],
  }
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
