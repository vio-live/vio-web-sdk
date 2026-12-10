// @vitest-environment jsdom
/**
 * The shop's reviews on a product card: «★ 4,4 (133)» under the name, from
 * CARD_MIN_REVIEWS (5) reviews, the number as the page's locale writes it.
 * The carousel hands each card its product's `review_rating` /
 * `review_count` (either spelling). A product without them — every product
 * of an API that predates them — gets the card as always.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { CARD_MIN_REVIEWS } from '../product-facts.js'

type El = HTMLElement & Record<string, any>
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
const g = globalThis as { __VIO_LOCALE__?: string }

async function card(attrs: Record<string, string>): Promise<El> {
  const el = await mount<El>('vio-product')
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  await settle(el)
  return el
}

const SWEATER = { 'product-id': '11', brand: 'Merke', name: 'Strikket genser', price: '899 Kr', description: 'Myk ull.' }
const rating = (el: El) => el.shadowRoot!.querySelector('.rating')

afterEach(() => {
  delete g.__VIO_LOCALE__
  unmountAll()
  vi.restoreAllMocks()
})

describe('<vio-product> with the shop\'s reviews', () => {
  it('«★ 4,4 (133)» under the name, before the price', async () => {
    const el = await card({ ...SWEATER, 'review-rating': '4.4', 'review-count': '133' })
    const line = rating(el)!
    expect(text(line)).toBe('4,4 (133)')
    expect(line.querySelector('svg')).not.toBeNull()
    expect(line.getAttribute('part')).toBe('rating')
    const meta = [...el.shadowRoot!.querySelector('.meta')!.children].map((c) => c.className)
    expect(meta).toEqual(['brand', 'name', 'rating', 'price'])
  })

  it('…and with the description on, it stays under the name and the description keeps its line', async () => {
    const el = await card({ ...SWEATER, 'review-rating': '4.4', 'review-count': '133', 'show-description': '' })
    const meta = [...el.shadowRoot!.querySelector('.meta')!.children].map((c) => c.className)
    expect(meta).toEqual(['brand', 'name', 'rating', 'description', 'price'])
    expect(text(el.shadowRoot!.querySelector('.description'))).toBe('Myk ull.')
  })

  it('the card read out says it too', async () => {
    const el = await card({ ...SWEATER, 'review-rating': '4.4', 'review-count': '133' })
    expect(el.shadowRoot!.querySelector('.card')!.getAttribute('aria-label')).toBe(
      'Merke Strikket genser 899 Kr, 4,4 av 5 stjerner, 133 anmeldelser',
    )
  })

  it(`from ${CARD_MIN_REVIEWS} reviews: 4 say nothing, 5 do`, async () => {
    expect(CARD_MIN_REVIEWS).toBe(5)
    const few = await card({ ...SWEATER, 'review-rating': '5', 'review-count': '4' })
    expect(rating(few)).toBeNull()
    expect(few.shadowRoot!.querySelector('.card')!.getAttribute('aria-label')).toBe('Merke Strikket genser 899 Kr')
    unmountAll()
    const enough = await card({ ...SWEATER, 'review-rating': '5', 'review-count': '5' })
    expect(text(rating(enough))).toBe('5,0 (5)')
  })

  it('a count without a rating, a rating without a count or one outside 0–5: nothing', async () => {
    const cases: Array<Record<string, string>> = [{ 'review-count': '40' }, { 'review-rating': '4.2' }, { 'review-rating': '7', 'review-count': '40' }]
    for (const attrs of cases) {
      const el = await card({ ...SWEATER, ...attrs })
      expect(rating(el), JSON.stringify(attrs)).toBeNull()
      unmountAll()
    }
  })

  it('the number as the page writes it: a comma in nb, sv and da, a point in en', async () => {
    for (const [locale, shown] of [
      ['nb-NO', '4,4 (1 234)'],
      ['sv-SE', '4,4 (1 234)'],
      ['da-DK', '4,4 (1.234)'],
      ['en-GB', '4.4 (1,234)'],
    ] as const) {
      g.__VIO_LOCALE__ = locale
      const el = await card({ ...SWEATER, 'review-rating': '4.4', 'review-count': '1234' })
      expect(text(rating(el))?.replace(/[\u00a0\u202f]/g, ' '), locale).toBe(shown)
      unmountAll()
    }
  })

  it('hide-meta (image only): no line', async () => {
    const el = await card({ ...SWEATER, 'review-rating': '4.4', 'review-count': '133', 'hide-meta': '' })
    expect(rating(el)).toBeNull()
  })

  it('a card without reviews: as always', async () => {
    const el = await card(SWEATER)
    expect(rating(el)).toBeNull()
    expect(el.shadowRoot!.querySelector('.card')!.getAttribute('aria-label')).toBe('Merke Strikket genser 899 Kr')
  })
})

describe('<vio-product-carousel> hands its cards the reviews of their products', () => {
  const PRODUCTS = [
    { id: 101, title: 'Genser', price: { amount: 899, currency_code: 'NOK' }, images: [], variants: [], review_rating: 4.4, review_count: 133 },
    { id: 102, title: 'Skjerf', price: { amount: 299, currency_code: 'NOK' }, images: [], variants: [], reviewRating: '3.9', reviewCount: '12' },
    { id: 103, title: 'Lue', price: { amount: 199, currency_code: 'NOK' }, images: [], variants: [], review_rating: 4.9, review_count: 2 },
    { id: 104, title: 'Votter', price: { amount: 249, currency_code: 'NOK' }, images: [], variants: [] },
  ]

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    Vio.init({ apiKey: 'test-key', eventsBase: 'https://events.test' })
    vi.spyOn(Vio, 'commerceFor').mockImplementation(
      () =>
        ({
          channel: {
            product: {
              getByIds: vi.fn(async ({ product_ids }: { product_ids: number[] }) => PRODUCTS.filter((p) => product_ids.includes(p.id))),
            },
          },
        }) as any,
    )
  })

  it('either spelling; under 5 reviews or none, no line — the other cards as always', async () => {
    const el = await mount<El>('vio-product-carousel', { productRefs: '5:101,5:102,5:103,5:104' } as any)
    for (let i = 0; i < 4; i++) await settle(el)
    const cards = [...el.shadowRoot!.querySelectorAll<El>('vio-product')]
    expect(cards).toHaveLength(4)
    for (const c of cards) await settle(c)
    expect(cards.map((c) => text(rating(c)) ?? null)).toEqual(['4,4 (133)', '3,9 (12)', null, null])
    expect(cards.map((c) => c.reviewCount)).toEqual([133, 12, 2, null])
  })
})
