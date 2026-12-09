// @vitest-environment jsdom
/**
 * ADR-0047 §4: the brand's promotions on a host's own markup — Replit's
 * server-rendered `.seo-product-card` with `data-vio-product-id`,
 * `data-vio-sponsor-id` and `data-vio-price` — and the campaign banner in
 * `[data-vio-campaign]`, with no code on the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { settle } from './test-harness.js'
import { Vio } from '../core/client.js'
import { decorateCampaign, decorateCard, decorateHostPage } from './host-promotions.js'
import type { BootstrapResponse } from '../core/types.js'

const SPONSOR = 1323
const NOW = Date.parse('2026-12-03T12:00:00Z')
const PARTY25 = {
  id: 'p25', title: 'PARTY25', percentage: 25, startsAt: '2026-12-01T23:00:00Z', endsAt: '2026-12-07T01:00:00Z',
  minQuantity: 2, minSubtotal: { amount: 699, currency: 'NOK' }, markets: ['NO'], productIds: [422163],
}
const DRESS = { id: 422163, title: 'Hedvig Mini Dress', price: { amount: 959.2, amount_incl_taxes: 1199, currency_code: 'NOK' }, images: [], variants: [], options: [] }
const facade = () => Vio as unknown as { cachedBootstrap: BootstrapResponse | null }
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()

function block(commerce: Record<string, unknown>) {
  vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({ id: SPONSOR, name: 'Villoid', commerce: { apiKey: 'k', ...commerce } } as any)
}

/** Replit's card, as its server renders it, with the three attributes added. */
function replitCard(attrs: Record<string, string> = {}): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = `<article class="seo-product-card" data-vio-product-id="422163" data-vio-sponsor-id="${SPONSOR}">
    <img src="x.jpg" alt="" /><h3>Hedvig Mini Dress</h3><p class="price" data-vio-price>1 199 kr</p>
  </article>`
  const card = host.firstElementChild as HTMLElement
  for (const [k, v] of Object.entries(attrs)) card.setAttribute(k, v)
  document.body.appendChild(card)
  return card
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  vi.setSystemTime(NOW)
  facade().cachedBootstrap = { campaign: { id: 5, name: 'Mote' } } as never
  vi.spyOn(Vio, 'channelProducts').mockReturnValue([DRESS] as any)
})

afterEach(() => {
  document.body.innerHTML = ''
  facade().cachedBootstrap = null
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a host\'s own card', () => {
  it('the badge first in the card, the promotion\'s price in [data-vio-price] with the list price struck', () => {
    block({ promotions: [PARTY25] })
    const card = replitCard()
    decorateCard(card)
    expect(card.firstElementChild!.getAttribute('data-vio-generated')).toBe('badge')
    expect(text(card.firstElementChild)).toBe('PARTY25')
    expect(text(card.querySelector('[data-vio-price]'))).toBe('899,25 Kr med PARTY25 1 199 Kr')
    expect(text(card.querySelector('[data-vio-price] s'))).toBe('1 199 Kr')
  })

  it('in [data-vio-badge-slot] when the card has one; in the brand\'s colours', () => {
    block({ promotions: [{ ...PARTY25, badge: { background: '#ff3366', text: '#ffffff' } }] })
    const card = replitCard()
    const slot = document.createElement('div')
    slot.setAttribute('data-vio-badge-slot', '')
    card.prepend(slot)
    decorateCard(card)
    const badge = slot.querySelector('[data-vio-generated="badge"]') as HTMLElement
    expect(badge).not.toBeNull()
    expect(badge.style.background).toContain('rgb(255, 51, 102)')
  })

  it('idempotent: decorated again, one badge and one price', () => {
    block({ promotions: [PARTY25] })
    const card = replitCard()
    decorateCard(card)
    decorateCard(card)
    decorateHostPage()
    expect(card.querySelectorAll('[data-vio-generated="badge"]')).toHaveLength(1)
    expect(card.querySelectorAll('[data-vio-generated="price"]')).toHaveLength(1)
  })

  it('a product the page does not have: the card\'s own price attributes, else only the badge', () => {
    block({ promotions: [PARTY25] })
    vi.spyOn(Vio, 'channelProducts').mockReturnValue([])
    const priced = replitCard({ 'data-vio-price-amount': '1199' })
    decorateCard(priced)
    expect(text(priced.querySelector('[data-vio-price]'))).toBe('899,25 Kr med PARTY25 1 199 Kr')
    priced.remove()

    const bare = replitCard()
    decorateCard(bare)
    expect(bare.querySelector('[data-vio-generated="badge"]')).not.toBeNull()
    expect(text(bare.querySelector('[data-vio-price]'))).toBe('1 199 kr')
  })

  it('nothing to show (no promotion for it): the server\'s card untouched', () => {
    block({ promotions: [{ ...PARTY25, productIds: [1] }] })
    const card = replitCard()
    const before = card.innerHTML
    decorateCard(card)
    expect(card.innerHTML).toBe(before)
  })

  it('the promotion ends while the page is open: the server\'s price and no badge again', async () => {
    block({ promotions: [{ ...PARTY25, endsAt: new Date(NOW + 60_000).toISOString() }] })
    const card = replitCard()
    decorateHostPage()
    expect(card.querySelector('[data-vio-generated="badge"]')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(61_000)
    await settle()
    expect(card.querySelector('[data-vio-generated="badge"]')).toBeNull()
    expect(text(card.querySelector('[data-vio-price]'))).toBe('1 199 kr')
  })

  it('the CDN snapshot still loading at the first pass: the badge now, the prices when it settles', async () => {
    block({ promotions: [PARTY25] })
    const products = vi.spyOn(Vio, 'channelProducts').mockReturnValue([])
    let arrive!: () => void
    const loading = new Promise<void>((resolve) => (arrive = resolve))
    const facadeWait = Vio as unknown as { whenSnapshotSettles: () => Promise<void> | null }
    vi.spyOn(facadeWait, 'whenSnapshotSettles').mockReturnValueOnce(loading).mockReturnValue(null)
    const card = replitCard()
    decorateHostPage()
    // The observer's pass for the card just added, before the snapshot is here.
    await settle()
    expect(card.querySelector('[data-vio-generated="badge"]')).not.toBeNull()
    expect(text(card.querySelector('[data-vio-price]'))).toBe('1 199 kr')
    products.mockReturnValue([DRESS] as any)
    arrive()
    await settle()
    expect(text(card.querySelector('[data-vio-price]'))).toBe('899,25 Kr med PARTY25 1 199 Kr')
    expect(card.querySelectorAll('[data-vio-generated="badge"]')).toHaveLength(1)
  })

  it('a card added later is decorated as it comes (MutationObserver)', async () => {
    block({ promotions: [PARTY25] })
    const card = replitCard()
    await vi.waitFor(() => expect(card.querySelector('[data-vio-generated="badge"]')).not.toBeNull())
  })

  it('the brand\'s price before and after (ADR-0046), when it is on', () => {
    block({ promotions: [PARTY25], priceDisplay: { enabled: true, showLowest: false, saveType: 'percent', infoNote: false } })
    vi.spyOn(Vio, 'channelProducts').mockReturnValue([{ ...DRESS, price: { ...DRESS.price, compare_at_incl_taxes: 1199 } }] as any)
    const card = replitCard()
    decorateCard(card)
    const price = card.querySelector('[data-vio-price]')!
    // Whole kroner, as the brand's web: 899,25 → 899.
    expect(text(price.querySelector('.vio-price-main'))).toBe('899 Kr')
    // The final price with the code: which promotion gives it.
    expect(text(price.querySelector('.vio-price-with'))).toBe('med PARTY25')
    expect(text(price.querySelector('.vio-price-ref'))).toBe('Opprinnelig: 1 199 Kr −25 %')
  })

  it('a price that is not the promotion\'s says no promotion after it', () => {
    block({ promotions: [], priceDisplay: { enabled: true, showLowest: false, saveType: 'percent', infoNote: false } })
    vi.spyOn(Vio, 'channelProducts').mockReturnValue([{ ...DRESS, price: { ...DRESS.price, compare_at_incl_taxes: 1499 } }] as any)
    const card = replitCard()
    decorateCard(card)
    const price = card.querySelector('[data-vio-price]')!
    expect(text(price.querySelector('.vio-price-main'))).toBe('1 199 Kr')
    expect(price.querySelector('.vio-price-with')).toBeNull()
  })
})

describe('the campaign banner', () => {
  function bootWith(promotionBanner: boolean) {
    facade().cachedBootstrap = {
      campaign: { id: 5, name: 'Mote' },
      campaigns: [{ id: 5, name: 'Mote', primarySponsor: { id: SPONSOR, name: 'Villoid', commerce: { apiKey: 'k', promotionBanner } } }],
    } as never
  }

  it('the brand asks for it: one banner first in [data-vio-campaign], once', () => {
    bootWith(true)
    block({ promotions: [PARTY25], promotionBanner: true })
    const article = document.createElement('main')
    article.setAttribute('data-vio-campaign', '5')
    article.innerHTML = '<h1>Artikkel</h1>'
    document.body.appendChild(article)
    decorateCampaign(article)
    decorateCampaign(article)
    const banners = article.querySelectorAll(':scope > vio-promotion-banner')
    expect(banners).toHaveLength(1)
    expect(article.firstElementChild!.tagName).toBe('VIO-PROMOTION-BANNER')
    expect(banners[0]!.getAttribute('sponsor-id')).toBe(String(SPONSOR))
    expect(banners[0]!.getAttribute('campaign-id')).toBe('5')
  })

  it('the flag goes, or no promotion is live: the banner goes', () => {
    bootWith(true)
    block({ promotions: [PARTY25], promotionBanner: true })
    const article = document.createElement('main')
    article.setAttribute('data-vio-campaign', '5')
    document.body.appendChild(article)
    decorateCampaign(article)
    expect(article.querySelector('vio-promotion-banner')).not.toBeNull()
    bootWith(false)
    decorateCampaign(article)
    expect(article.querySelector('vio-promotion-banner')).toBeNull()
    bootWith(true)
    block({ promotions: [], promotionBanner: true })
    decorateCampaign(article)
    expect(article.querySelector('vio-promotion-banner')).toBeNull()
  })
})

describe('a page without the attributes', () => {
  it('nothing at all — not even the bootstrap is asked', () => {
    facade().cachedBootstrap = null
    const boot = vi.spyOn(Vio, 'bootstrap')
    document.body.innerHTML = '<article class="seo-product-card"><p class="price">1 199 kr</p></article>'
    decorateHostPage()
    expect(boot).not.toHaveBeenCalled()
    expect(document.body.querySelector('[data-vio-generated]')).toBeNull()
  })
})
