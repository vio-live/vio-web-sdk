// @vitest-environment jsdom
/**
 * The size variants of a cart line's image (`imageSizes`): the line is added
 * from a product whose image has them, and keeps them when Commerce answers
 * about the cart — its read model has one url per line. The cart and the
 * checkout paint their thumbnail from the small one. `imageUrl` never
 * changes: it is what the payment providers get.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gql = vi.hoisted(() => ({
  getCartGraphQLOptions: vi.fn(async () => ({ sponsorResolved: true })),
  createCart: vi.fn(async () => ({ cart_id: 'cart-1', line_items: [] })),
  addItem: vi.fn(),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
  getCart: vi.fn(),
}))

vi.mock('../api/cart-queries.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...gql,
}))

import { CartManager } from './cart-manager.js'
import { ensureLocalStorage } from './storage.testutil.js'
import type { Product, ProductImage } from '../types.js'

const SPONSOR = 5
const BASE = 'https://container.vio.live/reachu-uploads-production/product-images/ab12'
const sizesOf = (base: string) => ({
  thumbnail_webp: `${base}thumbnail.webp`,
  medium_webp: `${base}medium.webp`,
  large_webp: `${base}large.webp`,
})
const OURS: ProductImage = { id: '1', url: `${BASE}large.jpg`, sizes: sizesOf(BASE) }
const MERCHANT: ProductImage = { id: '2', url: 'https://www.boots.no/media/no7.jpg?size=large', sizes: null }
const price = { amount: 100, amount_incl_taxes: 125, currency_code: 'NOK' }

const PRODUCT = (images: ProductImage[], variants: unknown[] = []) =>
  ({ id: 420210, title: 'No7 Restore & Renew', brand: 'No7', price, images, variants, options: [] }) as unknown as Product
const serverCart = (image?: unknown) => ({
  cart_id: 'cart-1',
  currency: 'NOK',
  line_items: [{ id: 'srv-1', product_id: 420210, title: 'No7 Restore & Renew', quantity: 1, price, ...(image ? { image } : {}) }],
})
const only = (m: CartManager) => m.getCart(SPONSOR)!.items[0]!

beforeEach(() => {
  ensureLocalStorage().clear()
  gql.getCartGraphQLOptions.mockReset().mockImplementation(async () => ({ sponsorResolved: true }))
  gql.createCart.mockReset().mockImplementation(async () => ({ cart_id: 'cart-1', line_items: [] }))
  for (const fn of [gql.addItem, gql.updateItem, gql.deleteItem, gql.getCart]) fn.mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the image sizes of a cart line', () => {
  it('a product whose image has variants: the line keeps them, and imageUrl is the same as ever', async () => {
    const m = new CartManager()
    gql.addItem.mockResolvedValueOnce(serverCart())
    const line = m.addProduct({ product: PRODUCT([OURS]), sponsorId: SPONSOR })
    expect(line.imageUrl).toBe(OURS.url)
    expect(line.imageSizes).toEqual(sizesOf(BASE))
    await m.waitForCartMutations(SPONSOR)
    expect(only(m).imageSizes).toEqual(sizesOf(BASE))
  })

  it('Commerce answers with its own url for the line: the sizes the line was added with stay', async () => {
    const m = new CartManager()
    gql.addItem.mockResolvedValueOnce(serverCart([{ url: `${BASE}.jpg?size=large` }]))
    m.addProduct({ product: PRODUCT([OURS]), sponsorId: SPONSOR })
    await m.waitForCartMutations(SPONSOR)
    expect(only(m).imageUrl).toBe(`${BASE}.jpg?size=large`)
    expect(only(m).imageSizes).toEqual(sizesOf(BASE))
  })

  it('the variant’s own image and its sizes, not the product’s', async () => {
    const m = new CartManager()
    gql.addItem.mockResolvedValueOnce(serverCart())
    const V = 'https://container.vio.live/reachu-uploads-production/product-images/cd34'
    const variant = { id: 9, title: '50 ml', price, images: [{ id: '9', url: `${V}large.jpg`, sizes: sizesOf(V) }] }
    const line = m.addProduct({ product: PRODUCT([OURS], [variant]), sponsorId: SPONSOR, variantId: 9 })
    expect(line.imageUrl).toBe(`${V}large.jpg`)
    expect(line.imageSizes).toEqual(sizesOf(V))
    await m.waitForCartMutations(SPONSOR)
  })

  it('an image still on the merchant host, or an older API: no sizes on the line', async () => {
    for (const image of [MERCHANT, { id: '3', url: OURS.url } as ProductImage]) {
      ensureLocalStorage().clear()
      const m = new CartManager()
      gql.addItem.mockResolvedValueOnce(serverCart())
      const line = m.addProduct({ product: PRODUCT([image]), sponsorId: SPONSOR })
      expect(line.imageUrl).toBe(image.url)
      expect('imageSizes' in line).toBe(false)
      await m.waitForCartMutations(SPONSOR)
      expect('imageSizes' in only(m)).toBe(false)
    }
  })

  it('a host’s own line (`addManual`) may give them too', async () => {
    const m = new CartManager()
    gql.addItem.mockResolvedValueOnce(serverCart())
    const line = m.addManual({
      productId: 420210,
      sponsorId: SPONSOR,
      brand: 'No7',
      name: 'No7 Restore & Renew',
      unitPrice: 125,
      currency: 'NOK',
      imageUrl: OURS.url,
      imageSizes: sizesOf(BASE),
    })
    expect(line.imageSizes).toEqual(sizesOf(BASE))
    await m.waitForCartMutations(SPONSOR)
  })
})
