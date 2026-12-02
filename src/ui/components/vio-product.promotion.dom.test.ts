// @vitest-environment jsdom
/**
 * The brand's promotion on a product (ADR-0044): the card and the product
 * page show a badge with its title and the price with it, the price before
 * struck through. Only shown — the card's events and the cart keep the list
 * price — and only while it is live: a page left open drops it when it ends.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioProductDetail } from './vio-product-detail.js'
import type { SponsorPromotion } from '../../core/types.js'

const SPONSOR = 1323
const NOW = Date.parse('2026-12-03T12:00:00Z')
const PARTY25: SponsorPromotion = {
  id: '1641234567890',
  title: 'PARTY25',
  percentage: 25,
  startsAt: '2026-12-01T23:00:00Z',
  endsAt: '2026-12-07T01:00:00Z',
  minQuantity: 2,
  minSubtotal: { amount: 699, currency: 'NOK' },
  markets: ['NO'],
  productIds: [422163],
}

type El = HTMLElement & Record<string, any>
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()

function withPromotions(promotions: unknown[]) {
  vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({ id: SPONSOR, name: 'Villoid', commerce: { apiKey: 'k', promotions } } as any)
}

async function card(attrs: Record<string, string>): Promise<El> {
  const el = await mount<El>('vio-product')
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  await settle(el)
  return el
}

const DRESS = { 'product-id': '422163', 'sponsor-id': String(SPONSOR), brand: 'Villoid', name: 'Hedvig Mini Dress', price: '1 199 Kr', 'price-amount': '1199', 'price-currency': 'NOK' }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  unmountAll()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('<vio-product> with the brand\'s promotion', () => {
  it('a badge with the title, the price with it, the list price struck through', async () => {
    withPromotions([PARTY25])
    const el = await card(DRESS)
    const root = el.shadowRoot!
    expect(text(root.querySelector('.image .promo-badge'))).toBe('Kampanje PARTY25')
    expect(text(root.querySelector('.price .promo-price-now'))).toBe('Kampanjepris 899,25 Kr')
    expect(text(root.querySelector('.price .promo-price-before'))).toBe('Ordinær pris 1 199 Kr')
    expect(root.querySelector('.card')!.getAttribute('aria-label')).toContain('PARTY25 899,25 Kr')
  })

  it('the shop\'s own «før-pris» above the price is the one struck through', async () => {
    withPromotions([PARTY25])
    const el = await card({ ...DRESS, 'compare-at-amount': '1499' })
    expect(text(el.shadowRoot!.querySelector('.promo-price-before'))).toBe('Ordinær pris 1 499 Kr')
  })

  it('the card\'s events still carry the list price (analytics, the cart)', async () => {
    withPromotions([PARTY25])
    const el = await card(DRESS)
    const added = vi.fn()
    el.addEventListener('vio:product-add', (e) => added((e as CustomEvent).detail))
    el.shadowRoot!.querySelector<HTMLButtonElement>('.add-btn')!.click()
    expect(added.mock.calls[0]![0].price).toBe('1 199 Kr')
  })

  it('no badge for a product the promotion is not for, on a page of another market, or without the price as a number', async () => {
    withPromotions([PARTY25])
    let el = await card({ ...DRESS, 'product-id': '999' })
    expect(el.shadowRoot!.querySelector('.promo-badge')).toBeNull()
    expect(text(el.shadowRoot!.querySelector('.price'))).toBe('1 199 Kr')
    unmountAll()

    el = await card({ ...DRESS, 'price-amount': '' })
    expect(el.shadowRoot!.querySelector('.promo-badge')).toBeNull()
    unmountAll()

    ;(globalThis as { __VIO_COUNTRY__?: string }).__VIO_COUNTRY__ = 'SE'
    try {
      el = await card(DRESS)
      expect(el.shadowRoot!.querySelector('.promo-badge')).toBeNull()
    } finally {
      delete (globalThis as { __VIO_COUNTRY__?: string }).__VIO_COUNTRY__
    }
  })

  it('a page left open drops the badge when the promotion ends', async () => {
    withPromotions([{ ...PARTY25, endsAt: new Date(NOW + 60_000).toISOString() }])
    const el = await card(DRESS)
    expect(el.shadowRoot!.querySelector('.promo-badge')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(61_000)
    await settle(el)
    expect(el.shadowRoot!.querySelector('.promo-badge')).toBeNull()
    expect(text(el.shadowRoot!.querySelector('.price'))).toBe('1 199 Kr')
  })

  it('…and a render after the end does not show it either (cached page, no timer)', async () => {
    withPromotions([PARTY25])
    vi.setSystemTime(Date.parse(PARTY25.endsAt))
    const el = await card(DRESS)
    expect(el.shadowRoot!.querySelector('.promo-badge')).toBeNull()
  })
})

describe('<vio-product-detail> with the brand\'s promotion', () => {
  const product = {
    id: 422163,
    brand: 'Villoid',
    title: 'Hedvig Mini Dress',
    price: { amount: 959.2, amount_incl_taxes: 1199, currency_code: 'NOK' },
    images: [],
    variants: [],
    options: [],
  }

  beforeEach(() => {
    const proto = VioProductDetail.prototype as any
    for (const m of ['loadAvailablePaymentMethods', 'loadVippsButton']) {
      if (typeof proto[m] === 'function') vi.spyOn(proto, m).mockResolvedValue(undefined)
    }
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({
      channel: { product: { getByIds: vi.fn().mockResolvedValue([product]), getSellerCompany: vi.fn() } },
    } as any)
  })

  async function open() {
    const el = await mount<El>('vio-product-detail')
    document.dispatchEvent(new CustomEvent('vio:product-click', { detail: { productId: '422163', sponsorId: String(SPONSOR) } }))
    for (let i = 0; i < 5; i++) await settle(el)
    return el
  }

  it('the price row: the price with it, the list price struck through, and the badge', async () => {
    withPromotions([PARTY25])
    const el = await open()
    const row = el.shadowRoot!.querySelector('.price-row')!
    expect(text(row.querySelector('.price'))).toBe('Kampanjepris 899,25 Kr')
    expect(text(row.querySelector('.compare-at'))).toBe('Ordinær pris 1 199 Kr')
    expect(text(row.querySelector('.promo-badge'))).toBe('Kampanje PARTY25')
  })

  it('without a promotion the row is the one it always was', async () => {
    withPromotions([])
    const el = await open()
    const row = el.shadowRoot!.querySelector('.price-row')!
    expect(text(row.querySelector('.price'))).toBe('1 199 Kr')
    expect(row.querySelector('.compare-at, .promo-badge')).toBeNull()
  })
})
