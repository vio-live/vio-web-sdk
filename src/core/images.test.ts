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
  it('a card: the 500 px WebP, and nothing else to choose from', () => {
    expect(imageSources(OURS, 'card')).toEqual({ src: `${BASE}medium.webp` })
  })

  it('the detail: the 1024 px WebP', () => {
    expect(imageSources(OURS, 'detail')).toEqual({ src: `${BASE}large.webp` })
  })

  it('a thumbnail: the 150 px WebP', () => {
    expect(imageSources(OURS, 'thumb')).toEqual({ src: `${BASE}thumbnail.webp` })
  })

  it('never a srcset: offered two files, the browser downloaded both (Boots, 2026-11-30)', () => {
    for (const role of ['card', 'detail', 'thumb'] as const) {
      const sources = imageSources(OURS, role)!
      expect(sources.srcset).toBeUndefined()
      expect(sources.sizes).toBeUndefined()
    }
  })

  it('an image still on the merchant host (sizes null): its url, nothing else', () => {
    expect(imageSources(MERCHANT, 'card')).toEqual({ src: MERCHANT.url })
  })

  it('an older API (no sizes at all): its url, as before', () => {
    expect(imageSources({ url: OURS.url }, 'detail')).toEqual({ src: OURS.url })
  })

  it('a missing variant: the nearest bigger one, else the url', () => {
    const onlyLarge = { url: OURS.url, sizes: { large_webp: `${BASE}large.webp` } }
    expect(imageSources(onlyLarge, 'card')).toEqual({ src: `${BASE}large.webp` })
    expect(imageSources(onlyLarge, 'thumb')).toEqual({ src: `${BASE}large.webp` })
    const onlyThumb = { url: OURS.url, sizes: { thumbnail_webp: `${BASE}thumbnail.webp` } }
    expect(imageSources(onlyThumb, 'card')).toEqual({ src: OURS.url })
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
