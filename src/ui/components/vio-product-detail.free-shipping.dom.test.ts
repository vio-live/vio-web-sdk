// @vitest-environment jsdom
/**
 * The cart's free shipping from a code, on the product page (Angelo,
 * 2026-12-04): under the price, after the brand's promotion, as the cart names
 * it — «ALLERFRAKT · Gratis frakt» when the campaign shows its code, just
 * «Gratis frakt» when it does not — and «Frakt fra 39 Kr» says «Gratis frakt»
 * when the code takes the cheapest delivery off. Only once the cart has a line:
 * before, the page knows the campaign's code only by reference.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const gql = vi.hoisted(() => ({
  getCartGraphQLOptions: vi.fn(async () => ({ sponsorResolved: true })),
  createCart: vi.fn(async () => ({ cart_id: 'cart-1', line_items: [] })),
  addItem: vi.fn(async () => ({ cart_id: 'cart-1', currency: 'NOK', line_items: [] })),
  updateItem: vi.fn(),
  deleteItem: vi.fn(),
  getCart: vi.fn(),
}))

vi.mock('../../core/api/cart-queries.js', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...gql,
}))

import { Vio } from '../../core/client.js'
import { VioProductDetail } from './vio-product-detail.js'
import { resetFailedLogos } from '../sponsor-identity.js'
import { ensureLocalStorage } from '../../core/cart/storage.testutil.js'
import { mount, unmountAll, settle } from '../test-harness.js'
import type { BootstrapResponse } from '../../core/types.js'

const SPONSOR = 4
const storage = ensureLocalStorage()

const product = {
  id: 9,
  brand: 'Careless',
  title: 'Vilde',
  quantity: 5,
  price: { amount: 899, currency_code: 'NOK' },
  images: [],
  variants: [],
  options: [],
}

const BOOT: BootstrapResponse = {
  campaign: { id: 10, name: 'Default' },
  primarySponsor: { id: SPONSOR, name: 'Careless', logoUrl: null, avatarUrl: null, commerce: { apiKey: 'key-4' } },
} as never

const facade = () => Vio as unknown as { cachedBootstrap: BootstrapResponse | null }

async function openDetail(): Promise<HTMLElement & { open: boolean; buyWithVipps: () => void }> {
  const el = await mount<HTMLElement & { open: boolean; buyWithVipps: () => void }>('vio-product-detail')
  document.dispatchEvent(
    new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: String(SPONSOR) } }),
  )
  for (let i = 0; i < 5; i++) await settle(el)
  expect(el.open).toBe(true)
  return el
}

type ShippingDiscount = { source: 'CODE' | 'PROMOTION'; code?: string; title?: string; amount: number; currency?: string }

/** The brand's cart with one line and, when given, its free shippings. */
function seedCart(shippingDiscounts?: ShippingDiscount[], items = 1) {
  const carts = (Vio.cart as unknown as { cartsBySponsor: Map<number, unknown> }).cartsBySponsor
  carts.set(SPONSOR, {
    sponsorId: SPONSOR,
    sponsorName: 'Careless',
    currency: 'NOK',
    items: items > 0
      ? [{ id: 'l1', productId: 77, sponsorId: SPONSOR, brand: 'Careless', name: 'Genser', unitPrice: 1299, quantity: 1, currency: 'NOK' }]
      : [],
    ...(shippingDiscounts ? { shippingDiscounts } : {}),
  })
  ;(Vio.cart as unknown as { emit: () => void }).emit()
}

const SHOWN: ShippingDiscount = { source: 'CODE', code: 'ALLERFRAKT', title: 'ALLERFRAKT', amount: 39, currency: 'NOK' }
const HIDDEN: ShippingDiscount = { source: 'CODE', title: 'Gratis frakt', amount: 39, currency: 'NOK' }

const freeNote = (el: HTMLElement) => el.shadowRoot!.querySelector('.free-shipping-note')
const text = (n: Element | null | undefined) => n?.textContent?.replace(/\s+/g, ' ').trim()

describe('vio-product-detail — the cart\'s free shipping from a code', () => {
  beforeEach(() => {
    storage.clear()
    Vio.cart.clearAllCarts()
    resetFailedLogos()
    facade().cachedBootstrap = BOOT
    const proto = VioProductDetail.prototype as unknown as Record<string, unknown>
    for (const m of ['loadAvailablePaymentMethods', 'loadVippsButton']) {
      if (typeof proto[m] === 'function') vi.spyOn(proto as never, m as never).mockResolvedValue(undefined as never)
    }
    vi.spyOn(Vio.checkout, 'prepareApplePayFor').mockResolvedValue({ available: false, show: async () => {} } as never)
    vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true)
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({
      channel: {
        product: {
          getByIds: vi.fn().mockResolvedValue([product]),
          getSellerCompany: vi.fn().mockResolvedValue('Careless AS'),
        },
      },
    } as never)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(async () => {
    await Vio.cart.waitForCartMutations(SPONSOR)
    unmountAll()
    Vio.cart.clearAllCarts()
    facade().cachedBootstrap = null
    vi.restoreAllMocks()
  })

  it('a campaign that shows its code: «ALLERFRAKT · Gratis frakt» under the price', async () => {
    seedCart([SHOWN])
    const el = await openDetail()
    expect(text(freeNote(el))).toBe('ALLERFRAKT Gratis frakt')
    expect(freeNote(el)?.closest('.headline')).toBeTruthy()
  })

  it('a campaign that hides its code: just «Gratis frakt», the code nowhere', async () => {
    seedCart([HIDDEN])
    const el = await openDetail()
    expect(text(freeNote(el))).toBe('Gratis frakt')
    expect(el.shadowRoot!.textContent).not.toContain('ALLERFRAKT')
  })

  it('nothing without a free shipping from a code, nor with an empty cart', async () => {
    seedCart()
    const el = await openDetail()
    expect(freeNote(el)).toBeNull()
    unmountAll()
    seedCart([SHOWN], 0)
    const empty = await openDetail()
    expect(freeNote(empty)).toBeNull()
  })

  it('the brand\'s own free shipping (a promotion) is not this note', async () => {
    seedCart([{ source: 'PROMOTION', title: 'Fri frakt', amount: 39, currency: 'NOK' }])
    const el = await openDetail()
    expect(freeNote(el)).toBeNull()
  })

  it('shows up when the cart gets it while the page is open', async () => {
    const el = await openDetail()
    expect(freeNote(el)).toBeNull()
    seedCart([SHOWN])
    await settle(el)
    expect(text(freeNote(el))).toBe('ALLERFRAKT Gratis frakt')
  })

  it('«Frakt fra 39 Kr» says «Gratis frakt» when the code takes the cheapest delivery off', async () => {
    const el = await openDetail()
    ;(el as unknown as { shippingFrom: { price: number; currency: string } }).shippingFrom = { price: 39, currency: 'NOK' }
    await settle(el)
    const shipping = () => text(el.shadowRoot!.querySelector('[part="delivery-shipping"]'))
    expect(shipping()).toBe('Frakt fra 39 Kr')
    seedCart([SHOWN])
    await settle(el)
    expect(shipping()).toBe('Gratis frakt')
  })
})
