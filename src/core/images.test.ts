import { describe, expect, it } from 'vitest'
import { imageSources, primaryImage } from './images.js'
import type { Product, ProductImage } from './types.js'

/**
 * Boots, prod 2026-11-30: a card loaded `url`, the 1024 px file in the
 * original format (or the merchant's 2000x2000 PNG). The api now gives the
 * WebP size variants of an image of our storage; each place loads its own.
 */
const BASE = 'https://container.vio.live/reachu-uploads-production/product-images/ab12'
const OURS: ProductImage = {
  id: '1',
  url: `${BASE}large.jpg`,
  sizes: {
    thumbnail_webp: `${BASE}thumbnail.webp`,
    medium_webp: `${BASE}medium.webp`,
    large_webp: `${BASE}large.webp`,
  },
}
const MERCHANT: ProductImage = { id: '2', url: 'https://www.boots.no/media/no7.jpg?size=large', sizes: null }

describe('imageSources', () => {
  it('a card: the 500 px WebP, with the 1024 px one for a wide or dense screen', () => {
    expect(imageSources(OURS, 'card')).toEqual({
      src: `${BASE}medium.webp`,
      srcset: `${BASE}medium.webp 500w, ${BASE}large.webp 1024w`,
      sizes: 'auto, (max-width: 640px) 50vw, 320px',
    })
  })

  it('the detail: the 1024 px WebP, with the 500 px one for a narrow screen', () => {
    expect(imageSources(OURS, 'detail')).toEqual({
      src: `${BASE}large.webp`,
      srcset: `${BASE}medium.webp 500w, ${BASE}large.webp 1024w`,
      sizes: 'auto, (max-width: 640px) 100vw, 640px',
    })
  })

  it('a thumbnail: the 150 px WebP, with the 500 px one for a dense screen', () => {
    expect(imageSources(OURS, 'thumb')).toEqual({
      src: `${BASE}thumbnail.webp`,
      srcset: `${BASE}thumbnail.webp 150w, ${BASE}medium.webp 500w`,
      sizes: '80px',
    })
  })

  it('an image still on the merchant host (sizes null): its url, nothing else', () => {
    expect(imageSources(MERCHANT, 'card')).toEqual({ src: MERCHANT.url })
  })

  it('an older API (no sizes at all): its url, as before', () => {
    expect(imageSources({ url: OURS.url }, 'detail')).toEqual({ src: OURS.url })
  })

  it('uses what there is when a variant is missing', () => {
    const onlyLarge = { url: OURS.url, sizes: { large_webp: `${BASE}large.webp` } }
    expect(imageSources(onlyLarge, 'card')).toEqual({
      src: `${BASE}large.webp`,
      srcset: `${BASE}large.webp 1024w`,
      sizes: 'auto, (max-width: 640px) 50vw, 320px',
    })
    expect(imageSources(onlyLarge, 'thumb')).toEqual({ src: OURS.url, srcset: undefined, sizes: '80px' })
  })

  it('undefined without an image or without a url', () => {
    expect(imageSources(undefined, 'card')).toBeUndefined()
    expect(imageSources(null, 'card')).toBeUndefined()
    expect(imageSources({ url: '' }, 'card')).toBeUndefined()
  })
})

describe('primaryImage', () => {
  const product = (over: Partial<Product>): Product =>
    ({ id: 1, title: 't', sku: 's', price: { amount: 1, currency_code: 'NOK' }, variants: [], options: [], images: [], ...over }) as Product

  it("the first variant's image first, as primaryImageUrl", () => {
    const p = product({
      images: [MERCHANT],
      variants: [{ id: 2, price: { amount: 1, currency_code: 'NOK' }, images: [OURS] }],
    })
    expect(primaryImage(p)).toBe(OURS)
  })

  it("else the product's", () => {
    expect(primaryImage(product({ images: [OURS, MERCHANT] }))).toBe(OURS)
  })

  it('undefined for a product without images, or with them as plain strings', () => {
    expect(primaryImage(product({}))).toBeUndefined()
    expect(primaryImage(product({ images: ['https://x/a.jpg'] as unknown as ProductImage[] }))).toBeUndefined()
    expect(primaryImage(undefined)).toBeUndefined()
  })
})
