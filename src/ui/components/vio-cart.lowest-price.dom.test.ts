// @vitest-environment jsdom
/**
 * The cart drawer of a brand that shows its lowest price of the last 30 days
 * (`priceDisplay.showLowest`, ADR-0046), as its own cart shows it (Angelo,
 * 2026-12-09): the lowest price struck through, the promotion's chip with all
 * the line saves, and «Varer / Rabatt / Frakt / Totalt» under the lines —
 * no «Du sparer», and «Dine rabatter» without amounts. Any other brand: the
 * cart as always.
 *
 * The figures are a real cart: two dresses at 684 and 1 299 kr (before:
 * 979 and 1 999, lowest of the last 30 days: 779 and 1 399) with a 25 %
 * promotion — its own cart says 779 → 513 (−266), 1 399 → 974,25 (−425),
 * Varer 2 178, Rabatt −691, Totalt 1 487,25.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'

const SPONSOR = 7
const LOWEST_ON = { showLowest: true, saveType: 'percent' as const, infoNote: false }
const PROMO = { id: 'p1', title: 'PROMO25', percentage: 25, saving: 495.75, currency: 'NOK' }
const free = { id: 'r', name: 'Posten', price: { amount: 23.2, amount_incl_taxes: 29, currency_code: 'NOK' } }
const SHORT = { id: 'a', productId: 1, sponsorId: SPONSOR, brand: 'B', name: 'Mini Dress — S', quantity: 1, unitPrice: 684, compareAtPrice: 979, lowestPrice: 779, discount: 171, promotionId: 'p1', currency: 'NOK', imageUrl: '', shipping: free }
const LONG = { id: 'b', productId: 2, sponsorId: SPONSOR, brand: 'B', name: 'Dress — XS', quantity: 1, unitPrice: 1299, compareAtPrice: 1999, lowestPrice: 1399, discount: 324.75, promotionId: 'p1', currency: 'NOK', imageUrl: '', shipping: free }

type CartEl = HTMLElement & Record<string, any>

async function cart(items: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): Promise<CartEl> {
  const el = await mount<CartEl>('vio-cart')
  el.carts = new Map([[SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items, promotions: [PROMO], ...extra }]])
  el.itemCount = items.reduce((n, i) => n + Number(i.quantity), 0)
  el.availableMethods = ['Vipps']
  el.open = true
  await settle(el)
  return el
}
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
const row = (el: HTMLElement, sel: string) => text(el.shadowRoot!.querySelector(sel))
const lines = (el: HTMLElement) => [...el.shadowRoot!.querySelectorAll<HTMLElement>('.item')]

let lowestOn = true
beforeEach(() => {
  lowestOn = true
  vi.spyOn(Vio, 'priceDisplay').mockImplementation(() => (lowestOn ? LOWEST_ON : null) as any)
  vi.spyOn(Vio, 'channelProducts').mockReturnValue([])
  vi.spyOn(Vio.checkout, 'getAvailablePaymentMethods').mockResolvedValue([{ name: 'Vipps' }] as any)
  vi.spyOn(Vio.cart, 'refreshFromServer').mockResolvedValue(undefined as any)
  vi.spyOn(Vio.cart, 'waitForCartMutations').mockResolvedValue(undefined as any)
})

afterEach(() => {
  unmountAll()
  document.querySelectorAll('.vio-redirect-overlay').forEach((n) => n.remove())
  vi.restoreAllMocks()
})

describe('a brand that shows its lowest price of the last 30 days', () => {
  it('strikes the lowest price through, and the chip says all the line saves', async () => {
    const el = await cart([SHORT, LONG])
    const [short, long] = lines(el)
    expect(text(short!.querySelector('.item-price s'))).toBe('779 Kr')
    expect(text(short!.querySelector('.item-price .net-price'))).toBe('513 Kr')
    expect(text(short!.querySelector('.promo-chip'))).toBe('PROMO25 −266 Kr')
    expect(text(long!.querySelector('.item-price s'))).toBe('1 399 Kr')
    expect(text(long!.querySelector('.item-price .net-price'))).toBe('974,25 Kr')
    // 424,75 saved: a shop of whole kroner says 425, as its web does.
    expect(text(long!.querySelector('.promo-chip'))).toBe('PROMO25 −425 Kr')
  })

  it('Varer, Rabatt, Frakt and Totalt under the lines — what is charged stays exact', async () => {
    // The campaign's free shipping (ADR-0051) takes the 29 kr off.
    const el = await cart([SHORT, LONG], { shippingDiscounts: [{ source: 'CAMPAIGN', amount: 29, currency: 'NOK' }] })
    expect(row(el, '.subtotal-row')).toBe('Varer 2 178 Kr')
    const discounts = [...el.shadowRoot!.querySelectorAll('.discount-row')].map(text)
    expect(discounts).toEqual(['Rabatt −691 Kr'])
    expect(row(el, '.shipping-row')).toContain('Gratis')
    expect(row(el, '.total-row')).toBe('Totalt 1 487,25 Kr')
  })

  it('no «Du sparer», and «Dine rabatter» names the promotion without an amount', async () => {
    const el = await cart([SHORT, LONG])
    expect(el.shadowRoot!.querySelector('[part="cart-savings"], .savings-row')).toBeNull()
    expect(el.shadowRoot!.textContent).not.toContain('Du sparer')
    expect(el.shadowRoot!.querySelector('.discount-entry-value')).toBeNull()
    expect(el.shadowRoot!.textContent).toContain('PROMO25')
  })

  it('a product that costs no less than in 30 days shows no cut: only the promotion, from its price', async () => {
    const el = await cart([{ ...SHORT, lowestPrice: 684 }])
    const [short] = lines(el)
    expect(text(short!.querySelector('.item-price s'))).toBe('684 Kr')
    expect(text(short!.querySelector('.promo-chip'))).toBe('PROMO25 −171 Kr')
    expect(row(el, '.subtotal-row')).toBe('Varer 684 Kr')
  })

  it('a line without its lowest price takes the one the page has; without either, its «før-pris»', async () => {
    vi.mocked(Vio.channelProducts).mockReturnValue([{ id: 2, lowest_price: 1399 } as any])
    const { lowestPrice: _a, ...short } = SHORT
    const { lowestPrice: _b, ...long } = LONG
    const el = await cart([short, long])
    const [first, second] = lines(el)
    expect(text(first!.querySelector('.item-price s'))).toBe('979 Kr')
    expect(text(second!.querySelector('.item-price s'))).toBe('1 399 Kr')
  })
})

describe('any other brand', () => {
  it('the cart as always: the «før-pris», what the promotion takes off, «Kampanje»', async () => {
    lowestOn = false
    const el = await cart([SHORT, LONG])
    const [short] = lines(el)
    expect(text(short!.querySelector('.item-price s'))).toBe('979 Kr')
    expect(text(short!.querySelector('.promo-chip'))).toBe('PROMO25 −171 Kr')
    expect(row(el, '.subtotal-row')).not.toContain('Varer')
    expect(el.shadowRoot!.querySelector('.discount-entry-value')).not.toBeNull()
  })
})

describe('beside another brand', () => {
  const OTHER = 8
  /** The other brand's product: the shop cut it, 279 → 209; its brand strikes the «før-pris». */
  const MASCARA = { id: 'm', productId: 3, sponsorId: OTHER, brand: 'C', name: 'Mascara', quantity: 1, unitPrice: 209, compareAtPrice: 279, currency: 'NOK', imageUrl: '' }

  it('each line as its own brand draws it; «Du sparer» counts only the cuts the lines strike as a «før-pris»', async () => {
    vi.mocked(Vio.priceDisplay).mockImplementation(((sponsorId: number) => (sponsorId === SPONSOR ? LOWEST_ON : null)) as any)
    const el = await mount<CartEl>('vio-cart')
    el.carts = new Map([
      [SPONSOR, { sponsorId: SPONSOR, currency: 'NOK', items: [SHORT, LONG], promotions: [PROMO] }],
      [OTHER, { sponsorId: OTHER, currency: 'NOK', items: [MASCARA] }],
    ])
    el.itemCount = 3
    el.availableMethods = ['Vipps']
    el.open = true
    await settle(el)
    const byName = (name: string) => lines(el).find((n) => text(n.querySelector('.item-name')) === name)!
    // The brand that shows its lowest price: its lowest price struck, not its «før-pris» (979, 1 999);
    // the chip all the line saves from it — as in a cart of its own.
    const short = byName('Mini Dress — S')
    expect(text(short.querySelector('.item-price s'))).toBe('779 Kr')
    expect(text(short.querySelector('.item-price .net-price'))).toBe('513 Kr')
    expect(text(short.querySelector('.promo-chip'))).toBe('PROMO25 −266 Kr')
    const long = byName('Dress — XS')
    expect(text(long.querySelector('.item-price s'))).toBe('1 399 Kr')
    expect(text(long.querySelector('.promo-chip'))).toBe('PROMO25 −425 Kr')
    // The other brand: its «før-pris», as always.
    const mascara = byName('Mascara')
    expect(text(mascara.querySelector('.item-price s'))).toBe('279 Kr')
    expect(text(mascara.querySelector('.item-price .net-price'))).toBe('209 Kr')
    // The rows as always (not «Varer»): the mascara's cut (70) and the promotion (171 + 324,75).
    expect(row(el, '.subtotal-row')).not.toContain('Varer')
    expect(row(el, '.savings-row')).toBe('Du sparer 565,75 Kr')
  })
})
