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
    // The final price with the code: which promotion gives it.
    expect(text(root.querySelector('.price .price-with-promotion'))).toBe('med PARTY25')
    expect(root.querySelector('.card')!.getAttribute('aria-label')).toContain('PARTY25 899,25 Kr')
  })

  it('the badge in the brand\'s colours (bootstrap badge)', async () => {
    withPromotions([{ ...PARTY25, badge: { background: '#ff3366', text: '#ffffff' } }])
    const el = await card(DRESS)
    expect(el.shadowRoot!.querySelector('.promo-badge')!.getAttribute('style')).toBe('background:#ff3366;color:#ffffff')
  })

  it('a free-shipping promotion: no badge, no price on the product', async () => {
    withPromotions([{ ...PARTY25, kind: 'free_shipping', percentage: null }])
    const el = await card(DRESS)
    expect(el.shadowRoot!.querySelector('.promo-badge')).toBeNull()
    expect(text(el.shadowRoot!.querySelector('.price'))).toBe('1 199 Kr')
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
    vi.setSystemTime(Date.parse(PARTY25.endsAt!))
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
    quantity: 10,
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

  describe('does THIS purchase get it (PARTY25: 2 units, at least 699 Kr)', () => {
    const VIPPS = { name: 'Vipps', config: [{ name: 'discounts', value: true }] }
    const KLARNA = { name: 'Klarna', config: [{ name: 'discounts', value: false }] }
    let added: ReturnType<typeof vi.fn>
    let opened: CustomEvent[]
    const onOpen = (e: Event) => opened.push(e as CustomEvent)

    beforeEach(() => {
      added = vi.fn()
      opened = []
      vi.spyOn(Vio.cart, 'addProduct').mockImplementation(added as any)
      vi.spyOn(Vio.checkout, 'getVippsExpressEnabled').mockResolvedValue(true)
      vi.spyOn(Vio.checkout, 'prepareApplePayFor').mockResolvedValue({ available: false, show: async () => {} } as any)
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      document.addEventListener('vio:checkout-open', onOpen)
    })
    afterEach(() => {
      document.removeEventListener('vio:checkout-open', onOpen)
      document.querySelectorAll('.vio-redirect-overlay').forEach((n) => n.remove())
    })

    async function openWith(methods: unknown[] = [VIPPS, KLARNA]) {
      const el = await open()
      el.availableMethods = (methods as Array<{ name: string }>).map((m) => m.name)
      el.offeredMethodInfo = methods
      await settle(el)
      return el
    }

    it('«−25%» beside the struck price', async () => {
      withPromotions([PARTY25])
      const el = await openWith()
      expect(text(el.shadowRoot!.querySelector('.price-row .promo-pct'))).toBe('−25%')
    })

    it('the percent is against the price it sits beside: a «før-pris» of 1 500 struck → −40 %, not the promotion\'s 25 %', async () => {
      withPromotions([PARTY25])
      const el = await open()
      el.product = { ...el.product, price: { ...el.product.price, compare_at_incl_taxes: 1500 } }
      await settle(el)
      expect(text(el.shadowRoot!.querySelector('.price-row .compare-at'))).toBe('Ordinær pris 1 500 Kr')
      expect(text(el.shadowRoot!.querySelector('.price-row .promo-pct'))).toBe('−40%')
    })

    it('with the brand\'s badge colour: its block — «Rabatten din på 25 % er aktivert» and the conditions underlined — in place of the plain line', async () => {
      withPromotions([{ ...PARTY25, badge: { background: '#ff3366', text: '#000000' } }])
      const el = await openWith()
      const block = el.shadowRoot!.querySelector<HTMLElement>('.promo-activated')!
      // The brand's own text colour on its badge colour.
      expect(block.getAttribute('style')).toBe('background:#ff3366;color:#000000')
      expect(text(block.querySelector('.promo-activated-title'))).toBe('Rabatten din på 25 % er aktivert')
      expect(text(block.querySelector('.promo-applies u'))).toBe('Gjelder ved kjøp av 2 varer over 699 Kr totalt')
      expect(el.shadowRoot!.querySelector('.promo-condition')).toBeNull()
    })

    it('a product already on sale: «Rabatten din på 25 % ekstra er aktivert», as the brand\'s web says it', async () => {
      withPromotions([{ ...PARTY25, badge: { background: '#ff3366', text: '#000000' } }])
      const el = await openWith()
      el.product = { ...el.product, price: { ...el.product.price, compare_at_incl_taxes: 1500 } }
      await settle(el)
      expect(text(el.shadowRoot!.querySelector('.promo-activated .promo-activated-title'))).toBe('Rabatten din på 25 % ekstra er aktivert')
    })

    it('one unit: badge and price stay, the conditions under the price', async () => {
      withPromotions([PARTY25])
      const el = await openWith()
      expect(text(el.shadowRoot!.querySelector('.promo-badge'))).toBe('Kampanje PARTY25')
      expect(text(el.shadowRoot!.querySelector('.promo-condition'))).toBe('Kampanjepris ved kjøp av 2 varer for minst 699 Kr')
    })

    it('one unit: «Kjøp nå med Vipps» does not go straight to Vipps at the list price — the product goes in the cart and the checkout opens', async () => {
      withPromotions([PARTY25])
      const express = vi.spyOn(Vio.checkout, 'startVippsExpress').mockResolvedValue({ payment_url: 'https://vipps.test' } as any)
      const el = await openWith()
      expect(el.vippsGoesStraightToApp()).toBe(false)
      el.buyWithVipps()
      await settle(el)
      expect(express).not.toHaveBeenCalled()
      expect(added).toHaveBeenCalledTimes(1)
      expect(opened.map((e) => e.detail.paymentMethod)).toEqual(['vipps'])
    })

    it('one unit: the Apple Pay sheet (list price) does not open — the checkout does', async () => {
      withPromotions([PARTY25])
      const el = await openWith([VIPPS, { name: 'Apple Pay', config: [{ name: 'discounts', value: false }] }])
      const show = vi.fn()
      el.applePayHandle = { show }
      el.applePayAmount = 1199
      el.buyWithApplePay()
      expect(show).not.toHaveBeenCalled()
      expect(opened.map((e) => e.detail.paymentMethod)).toEqual(['apple-pay'])
    })

    it('two units: no conditions line; Klarna off with the promotion\'s note; Vipps Express goes on', async () => {
      withPromotions([PARTY25])
      const express = vi.spyOn(Vio.checkout, 'startVippsExpress').mockResolvedValue({ payment_url: 'https://vipps.test' } as any)
      const el = await openWith()
      el.quantity = 2
      await settle(el)
      expect(el.shadowRoot!.querySelector('.promo-condition')).toBeNull()
      expect(el.discountOff('klarna')).toBe(true)
      expect(el.discountOff('vipps')).toBe(false)
      expect(text(el.shadowRoot!.querySelector('.vipps-only-note'))).toBe('Med kampanjerabatt kan du bare betale med Vipps.')
      el.buyWithVipps()
      await vi.waitFor(() => expect(express).toHaveBeenCalledTimes(1))
      expect(opened).toEqual([])
    })

    it('one unit with a qualifying line already in the brand\'s cart: it gets it (the cart\'s lines count)', async () => {
      withPromotions([{ ...PARTY25, productIds: [422163, 422164] }])
      vi.spyOn(Vio.cart, 'getCart').mockReturnValue({
        sponsorId: SPONSOR,
        currency: 'NOK',
        items: [{ id: 't', productId: 422164, sponsorId: SPONSOR, brand: 'Villoid', name: 'Top', quantity: 1, unitPrice: 599, currency: 'NOK', imageUrl: '' }],
      } as any)
      const el = await openWith()
      expect(el.shadowRoot!.querySelector('.promo-condition')).toBeNull()
      expect(el.discountOff('klarna')).toBe(true)
    })

    describe('the note under Vipps, which pays the whole cart', () => {
      const topLine = (extra: Record<string, unknown> = {}) => ({
        id: 't', productId: 422164, sponsorId: SPONSOR, brand: 'Villoid', name: 'Top', quantity: 1, unitPrice: 599, currency: 'NOK', imageUrl: '', ...extra,
      })
      const withCart = (...items: unknown[]) =>
        vi.spyOn(Vio.cart, 'getCart').mockReturnValue({ sponsorId: SPONSOR, currency: 'NOK', items } as any)
      const note = (el: HTMLElement) => text(el.shadowRoot!.querySelector('.vipps-note-cart'))

      it('this purchase unlocks the promotion: the total with it, as Commerce will charge it', async () => {
        withPromotions([{ ...PARTY25, productIds: [422163, 422164] }])
        withCart(topLine())
        const el = await openWith()
        // 599 × 75 % + 1 199 × 75 % = 449,25 + 899,25.
        expect(note(el)).toBe('Betaler hele handlekurven · 2 varer · 1 348,50 Kr')
      })

      it('the promotion is on the cart already: the server\'s amount for its lines, the promotion\'s price for this one', async () => {
        withPromotions([{ ...PARTY25, productIds: [422163, 422164] }])
        withCart(topLine({ discount: 149.75, promotionId: '1641234567890' }))
        const el = await openWith()
        expect(note(el)).toBe('Betaler hele handlekurven · 2 varer · 1 348,50 Kr')
      })

      it('it cannot be worked out (a line in another currency): no amount rather than a wrong one', async () => {
        withPromotions([{ ...PARTY25, productIds: [422163, 422164], minSubtotal: null }])
        withCart(topLine({ currency: 'SEK' }))
        const el = await openWith()
        expect(note(el)).toBe('Betaler hele handlekurven · 2 varer')
      })

      it('this purchase does not get it: the list prices, as before', async () => {
        withPromotions([{ ...PARTY25, productIds: [422163, 422164], minQuantity: 3 }])
        withCart(topLine())
        const el = await openWith()
        expect(note(el)).toBe('Betaler hele handlekurven · 2 varer · 1 798 Kr')
      })
    })

    it('more units than the promotion discounts (maxQuantity): the promotion stays — Commerce discounts that many, the cheapest first', async () => {
      withPromotions([{ ...PARTY25, maxQuantity: 3 }])
      const el = await openWith()
      el.quantity = 4
      await settle(el)
      expect(text(el.shadowRoot!.querySelector('.promo-badge'))).toBe('Kampanje PARTY25')
      expect(text(el.shadowRoot!.querySelector('.price-row .price'))).toBe('Kampanjepris 899,25 Kr')
    })
  })

  it('without a promotion the row is the one it always was', async () => {
    withPromotions([])
    const el = await open()
    const row = el.shadowRoot!.querySelector('.price-row')!
    expect(text(row.querySelector('.price'))).toBe('1 199 Kr')
    expect(row.querySelector('.compare-at, .promo-badge')).toBeNull()
  })
})

describe('<vio-promotion-banner>', () => {
  async function banner(attrs: Record<string, string> = { 'sponsor-id': String(SPONSOR) }): Promise<El> {
    const el = await mount<El>('vio-promotion-banner')
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    await settle(el)
    return el
  }

  it('the title, «25 % ekstra», the last day (Oslo) and the conditions, in the badge colours', async () => {
    // PARTY25's real end in Shopify (02:00 Oslo on the 7th): «t.o.m. 06.12», as villoid.no says it.
    withPromotions([{ ...PARTY25, endsAt: '2026-12-07T01:00:00Z', badge: { background: '#ff3366', text: '#ffffff' } }])
    const el = await banner()
    const row = el.shadowRoot!.querySelector<HTMLElement>('.banner')!
    expect(text(row.querySelector('.title'))).toBe('PARTY25')
    expect(text(row.querySelector('.gives'))).toBe('25 % ekstra')
    expect(text(row.querySelector('.details'))).toBe('t.o.m. 06.12 · ved kjøp av 2 varer for minst 699 Kr')
    expect(row.getAttribute('style')).toBe('background:#ff3366;color:#ffffff')
  })

  it('free shipping with a cap: «Gratis frakt på levering opptil 99 Kr»', async () => {
    withPromotions([{ ...PARTY25, kind: 'free_shipping', percentage: null, endsAt: null, minQuantity: null, productIds: [], maxShippingPrice: { amount: 99, currency: 'NOK' } }])
    const el = await banner()
    expect(text(el.shadowRoot!.querySelector('.gives'))).toBe('Gratis frakt på levering opptil 99 Kr')
  })

  it('free shipping: «Gratis frakt»; no end, no date', async () => {
    withPromotions([{ ...PARTY25, kind: 'free_shipping', percentage: null, endsAt: null, minQuantity: null, productIds: [] }])
    const el = await banner()
    expect(text(el.shadowRoot!.querySelector('.gives'))).toBe('Gratis frakt')
    expect(text(el.shadowRoot!.querySelector('.details'))).toBe('ved kjøp for minst 699 Kr')
  })

  it('nothing live: nothing, and it takes no room; it goes when the promotion ends', async () => {
    withPromotions([])
    let el = await banner()
    expect(el.shadowRoot!.querySelector('.banner')).toBeNull()
    expect(el.hasAttribute('data-empty')).toBe(true)
    unmountAll()

    withPromotions([{ ...PARTY25, endsAt: new Date(NOW + 60_000).toISOString() }])
    el = await banner()
    expect(el.shadowRoot!.querySelector('.banner')).not.toBeNull()
    await vi.advanceTimersByTimeAsync(61_000)
    await settle(el)
    expect(el.shadowRoot!.querySelector('.banner')).toBeNull()
  })
})

describe('the price before and after, switched on in Vio (ADR-0046)', () => {
  const PRICE_DISPLAY = { enabled: true, originalLabel: 'Opprinnelig', showLowest: true, lowestLabel: 'Siste laveste pris', saveType: 'percent', infoNote: true }
  function withBlock(commerce: Record<string, unknown>) {
    vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({ id: SPONSOR, name: 'Villoid', commerce: { apiKey: 'k', ...commerce } } as any)
  }

  it('a card with PARTY25: the promotion\'s price in red, «Opprinnelig: 1 199 Kr −25 %», «Siste laveste pris», and the note behind the info button', async () => {
    withBlock({ promotions: [PARTY25], priceDisplay: PRICE_DISPLAY })
    const el = await card({ ...DRESS, 'compare-at-amount': '1199', 'lowest-price-amount': '999' })
    const root = el.shadowRoot!
    // The shop's prices are whole kroner: shown rounded, as its web (899,25 → 899).
    expect(text(root.querySelector('.price-main'))).toBe('899 Kr')
    expect(root.querySelector('.price-main')!.classList.contains('reduced')).toBe(true)
    // The final price with the code: which promotion gives it.
    expect(text(root.querySelector('.price-with-promotion'))).toBe('med PARTY25')
    expect(text(root.querySelector('[part="price-original"]'))).toBe('Opprinnelig: 1 199 Kr −25 %')
    expect(text(root.querySelector('[part="price-lowest"]'))).toBe('Siste laveste pris: 999 Kr −10 %')
    expect(root.querySelector('.price-note')).toBeNull()
    const opened = vi.fn()
    el.addEventListener('vio:product-click', opened)
    root.querySelector<HTMLButtonElement>('.price-info')!.click()
    await settle(el)
    expect(text(root.querySelector('.price-note'))).toBe('Varens veiledende pris')
    // The note, not the product.
    expect(opened).not.toHaveBeenCalled()
    // The badge stays on the image.
    expect(text(root.querySelector('.image .promo-badge'))).toBe('Kampanje PARTY25')
  })

  it('the brand\'s own labels; the note «both» when the lowest is the compare-at price', async () => {
    withBlock({ priceDisplay: { ...PRICE_DISPLAY, originalLabel: 'Før', lowestLabel: 'Laveste' } })
    const el = await card({ ...DRESS, 'price-amount': '699', 'compare-at-amount': '999', 'lowest-price-amount': '999' })
    expect(text(el.shadowRoot!.querySelector('[part="price-original"]'))).toBe('Før: 999 Kr −30 %')
    expect(el.shadowRoot!.querySelector('[part="price-lowest"]')).toBeNull()
    // A sale price that is no promotion's: nothing after it.
    expect(el.shadowRoot!.querySelector('.price-with-promotion')).toBeNull()
    el.shadowRoot!.querySelector<HTMLButtonElement>('.price-info')!.click()
    await settle(el)
    expect(text(el.shadowRoot!.querySelector('.price-note'))).toBe('Varens veiledende pris og vår laveste pris siste 30 dager')
  })

  it('switched off (null): the card exactly as before', async () => {
    withBlock({ priceDisplay: null })
    const el = await card({ ...DRESS, 'price-amount': '699', 'compare-at-amount': '999' })
    expect(el.shadowRoot!.querySelector('.price-main, .price-refs')).toBeNull()
    expect(text(el.shadowRoot!.querySelector('.price'))).toBe('1 199 Kr')
  })

  it('the product page: the main price and «Opprinnelig» under it', async () => {
    const product = {
      id: 422163, brand: 'Villoid', title: 'Hedvig Mini Dress', quantity: 10, lowest_price: 899,
      price: { amount: 559.2, amount_incl_taxes: 699, compare_at_incl_taxes: 999, currency_code: 'NOK' },
      images: [], variants: [], options: [],
    }
    const proto = VioProductDetail.prototype as any
    for (const m of ['loadAvailablePaymentMethods', 'loadVippsButton']) {
      if (typeof proto[m] === 'function') vi.spyOn(proto, m).mockResolvedValue(undefined)
    }
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({
      channel: { product: { getByIds: vi.fn().mockResolvedValue([product]), getSellerCompany: vi.fn() } },
    } as any)
    withBlock({ priceDisplay: PRICE_DISPLAY })
    const el = await mount<El>('vio-product-detail')
    document.dispatchEvent(new CustomEvent('vio:product-click', { detail: { productId: '422163', sponsorId: String(SPONSOR) } }))
    for (let i = 0; i < 5; i++) await settle(el)
    const row = el.shadowRoot!.querySelector('.price-row.price-display')!
    expect(text(row.querySelector('.price-main'))).toBe('699 Kr')
    expect(text(row.querySelector('[part="price-original"]'))).toBe('Opprinnelig: 999 Kr −30 %')
    expect(text(row.querySelector('[part="price-lowest"]'))).toBe('Siste laveste pris: 899 Kr −22 %')
  })
})

