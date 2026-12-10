// @vitest-environment jsdom
/**
 * The editor's label on a card's image: a host text (`descriptions` of
 * `<vio-product-carousel>`) that starts with «[Bestseller]» puts the label
 * where the promotion badge goes — under it when the product has one — and
 * the rest under the name. The catalogue's description is never read this
 * way, and a text without a label shows as it always did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, settle, unmountAll } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import type { SponsorPromotion } from '../../core/types.js'

type El = HTMLElement & Record<string, any>
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()

const PRODUCTS = [
  { id: 101, title: 'Genser', description: '[Bestseller] fra katalogen', price: { amount: 899, currency_code: 'NOK' }, images: [], variants: [] },
  { id: 102, title: 'Skjerf', description: 'Katalogens tekst', price: { amount: 299, currency_code: 'NOK' }, images: [], variants: [] },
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

afterEach(() => {
  unmountAll()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** A carousel of the two products with the editor's texts; its cards, rendered. */
async function carousel(descriptions: Record<string, string>, extra: Record<string, unknown> = {}): Promise<El[]> {
  const el = await mount<El>('vio-product-carousel', { productRefs: '5:101,5:102', descriptions, ...extra } as any)
  for (let i = 0; i < 4; i++) await settle(el)
  const cards = [...el.shadowRoot!.querySelectorAll<El>('vio-product')]
  for (const c of cards) await settle(c)
  return cards
}
const label = (card: El) => card.shadowRoot!.querySelector('.image .card-label')
const description = (card: El) => card.shadowRoot!.querySelector('.description')

describe('the editor\'s [Label] in the carousel', () => {
  it('«[Bestseller]» alone: the label on the image, no description line', async () => {
    const [, card] = await carousel({ '102': '[Bestseller]' })
    expect(card!.badge).toBe('Bestseller')
    expect(text(label(card!))).toBe('Bestseller')
    expect(label(card!)!.getAttribute('part')).toBe('card-label')
    expect(description(card!)).toBeNull()
  })

  it('«[Bestseller] Myk ull»: the label, and the rest under the name', async () => {
    const [, card] = await carousel({ '102': '[Bestseller] Myk ull' })
    expect(text(label(card!))).toBe('Bestseller')
    expect(text(description(card!))).toBe('Myk ull')
  })

  it('no brackets: nothing changes', async () => {
    const [, card] = await carousel({ '102': 'Myk ull' })
    expect(card!.badge).toBe('')
    expect(card!.shadowRoot!.querySelector('.image .badges')).toBeNull()
    expect(text(description(card!))).toBe('Myk ull')
  })

  it('a label over 24 characters: no label, the text as it is', async () => {
    const long = '[Denne etiketten er altfor lang] Myk ull'
    const [, card] = await carousel({ '102': long })
    expect(label(card!)).toBeNull()
    expect(text(description(card!))).toBe(long)
  })

  it('an invisible character still draws nothing — no line, no label, and not the catalogue\'s text', async () => {
    const [, card] = await carousel({ '102': '\u200b' }, { showDescription: true })
    expect(description(card!)).toBeNull()
    expect(label(card!)).toBeNull()
    const [, labelled] = await carousel({ '102': '[Nyhet]\u200b' })
    expect(text(label(labelled!))).toBe('Nyhet')
    expect(description(labelled!)).toBeNull()
  })

  it('brackets with only an invisible character: no label, the text as if they were not there', async () => {
    const [, card] = await carousel({ '102': '[\u200b] Myk ull' })
    expect(label(card!)).toBeNull()
    expect(text(description(card!))).toBe('Myk ull')
  })

  it('the catalogue\'s description in brackets is NOT a label: it shows as it is', async () => {
    const [card] = await carousel({}, { showDescription: true })
    expect(label(card!)).toBeNull()
    expect(text(description(card!))).toBe('[Bestseller] fra katalogen')
  })
})

describe('<vio-product badge> beside the brand\'s promotion', () => {
  const SPONSOR = 77
  const NOW = Date.parse('2026-12-03T12:00:00Z')
  const PROMO: SponsorPromotion = {
    id: 'p-1',
    title: 'VINTER20',
    percentage: 20,
    startsAt: '2026-12-01T00:00:00Z',
    endsAt: '2026-12-31T00:00:00Z',
    markets: ['NO'],
    productIds: [555],
  }

  async function card(attrs: Record<string, string>): Promise<El> {
    const el = await mount<El>('vio-product')
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    await settle(el)
    return el
  }
  const ITEM = { 'product-id': '555', 'sponsor-id': String(SPONSOR), brand: 'Merke', name: 'Jakke', price: '1 000 Kr', 'price-amount': '1000', 'price-currency': 'NOK' }

  it('both in the same corner, one under the other: the promotion first, then the editor\'s', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    vi.setSystemTime(NOW)
    vi.spyOn(Vio, 'sponsorCommerce').mockReturnValue({ id: SPONSOR, name: 'Merke', commerce: { apiKey: 'k', promotions: [PROMO] } } as any)
    const el = await card({ ...ITEM, badge: 'Bestseller' })
    const badges = el.shadowRoot!.querySelector('.image .badges')!
    expect([...badges.children].map((c) => c.className)).toEqual(['promo-badge', 'card-label'])
    expect(text(badges.children[0])).toBe('Kampanje VINTER20')
    expect(text(badges.children[1])).toBe('Bestseller')
    // In the image box, absolutely placed: the card is as tall as without them.
    expect(badges.parentElement!.className).toBe('image')
  })

  it('set by a host directly; read out with the card; empty or invisible: none', async () => {
    const el = await card({ ...ITEM, 'product-id': '556', badge: 'Nyhet' })
    expect(text(label(el))).toBe('Nyhet')
    expect(el.shadowRoot!.querySelector('.card')!.getAttribute('aria-label')).toBe('Merke Jakke 1 000 Kr, Nyhet')
    for (const none of ['', '\u200b']) {
      el.setAttribute('badge', none)
      await settle(el)
      expect(el.shadowRoot!.querySelector('.image .badges'), JSON.stringify(none)).toBeNull()
    }
  })
})
