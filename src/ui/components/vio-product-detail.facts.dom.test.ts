// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioProductDetail } from './vio-product-detail.js'

/**
 * The product page with what the shop says of the product
 * (core/product-facts.ts): its reviews under the title, how the size runs
 * under the size picker, «Passform» and «Materiale» in its details — in the
 * page's language — and, less noise, no picker for an option of the shop's
 * with a single value that is not a colour or a size (still chosen: the
 * variant is the same). A product that says none of it: the page as always.
 */

const variant = (id: number, title: string, quantity = 4) => ({
  id,
  title,
  quantity,
  price: { amount: 599, currency_code: 'NOK' },
  images: [],
})

const BASE = {
  id: 9,
  brand: 'Merke',
  title: 'Strikket genser',
  description: 'Myk og varm.',
  quantity: 16,
  price: { amount: 599, currency_code: 'NOK' },
  images: [],
  options: [
    { id: 1, name: 'Størrelse', order: 0, values: ['S', 'M'] },
    { id: 2, name: 'Farge', order: 1, values: ['Brun', 'Blå'] },
  ],
  variants: [variant(101, 'S / Brun'), variant(102, 'M / Brun'), variant(103, 'S / Blå'), variant(104, 'M / Blå')],
}

let product: any = BASE
const g = globalThis as { __VIO_LOCALE__?: string }

beforeEach(() => {
  product = BASE
  const proto = VioProductDetail.prototype as any
  vi.spyOn(proto, 'loadVippsButton').mockResolvedValue(undefined)
  vi.spyOn(proto, 'loadAvailablePaymentMethods').mockImplementation(async function (this: any) {
    this.availableMethods = ['Vipps']
  })
  vi.spyOn(Vio.checkout, 'prepareApplePayFor').mockResolvedValue({ available: false, show: async () => {} } as any)
  vi.spyOn(Vio, 'commerceFor').mockImplementation(
    () =>
      ({
        channel: {
          product: {
            getByIds: vi.fn().mockImplementation(async () => [product]),
            getSellerCompany: vi.fn().mockResolvedValue(null),
          },
        },
      }) as any,
  )
})

afterEach(() => {
  delete g.__VIO_LOCALE__
  unmountAll()
  vi.restoreAllMocks()
})

async function open() {
  const el = await mount<HTMLElement & Record<string, any>>('vio-product-detail')
  document.dispatchEvent(new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: '4' } }))
  for (let i = 0; i < 6; i++) await settle(el)
  return el
}
const root = (el: HTMLElement) => el.shadowRoot!
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
const groups = (el: HTMLElement) => [...root(el).querySelectorAll<HTMLElement>('.option-group')]
const labels = (el: HTMLElement) => groups(el).map((gr) => text(gr.querySelector('.option-label')))

describe('the shop\'s reviews, under the title', () => {
  it('five stars filled to the rating and «4,4 · 133 anmeldelser», between the title and the price', async () => {
    product = { ...BASE, review_rating: 4.4, review_count: 133 }
    const el = await open()
    const headline = root(el).querySelector('.headline')!
    expect([...headline.children].map((c) => c.className)).toEqual(['title-row', 'rating', 'price-row'])
    const line = headline.querySelector('.rating')!
    expect(text(line.querySelector('.rating-text'))).toBe('4,4 · 133 anmeldelser')
    const stars = line.querySelector('.stars')!
    expect(stars.getAttribute('role')).toBe('img')
    expect(stars.getAttribute('aria-label')).toBe('4,4 av 5 stjerner')
    expect(stars.querySelectorAll('.stars-row:not(.stars-fill) svg')).toHaveLength(5)
    // Four whole stars and four tenths of the fifth.
    expect(stars.querySelector<HTMLElement>('.stars-fill')!.getAttribute('style')).toBe(
      'width: calc(4 * (1em + var(--vio-rating-gap, 2px)) + 0.4em)',
    )
  })

  it('camelCase too; one review says so in the singular', async () => {
    product = { ...BASE, reviewRating: 5, reviewCount: 1 }
    const el = await open()
    expect(text(root(el).querySelector('.rating-text'))).toBe('5,0 · 1 anmeldelse')
  })

  it('in the page\'s language: en, sv, da', async () => {
    product = { ...BASE, review_rating: 4.4, review_count: 133 }
    for (const [locale, shown, label] of [
      ['en-GB', '4.4 · 133 reviews', '4.4 out of 5 stars'],
      ['sv-SE', '4,4 · 133 recensioner', '4,4 av 5 stjärnor'],
      ['da-DK', '4,4 · 133 anmeldelser', '4,4 ud af 5 stjerner'],
    ] as const) {
      g.__VIO_LOCALE__ = locale
      const el = await open()
      expect(text(root(el).querySelector('.rating-text')), locale).toBe(shown)
      expect(root(el).querySelector('.stars')!.getAttribute('aria-label'), locale).toBe(label)
      unmountAll()
    }
  })

  it('no reviews yet (a count of 0), or no rating: nothing', async () => {
    for (const extra of [{ review_rating: 0, review_count: 0 }, { review_count: 12 }]) {
      product = { ...BASE, ...extra }
      const el = await open()
      expect(root(el).querySelector('.rating'), JSON.stringify(extra)).toBeNull()
      unmountAll()
    }
  })
})

describe('how the size runs, under the size picker', () => {
  it('«Stor i størrelsen», «Liten i størrelsen», «Normal i størrelsen» — under the size\'s pills, not the colour\'s', async () => {
    for (const [insight, shown] of [
      ['large', 'Stor i størrelsen'],
      ['small', 'Liten i størrelsen'],
      ['true', 'Normal i størrelsen'],
    ] as const) {
      product = { ...BASE, specs: { size_insight: insight } }
      const el = await open()
      const [size, colour] = groups(el)
      const note = size!.querySelector('.size-insight')!
      expect(text(note), insight).toBe(shown)
      expect(note.previousElementSibling?.className).toBe('option-values')
      expect(note.getAttribute('part')).toBe('size-insight')
      expect(colour!.querySelector('.size-insight')).toBeNull()
      unmountAll()
    }
  })

  it('in en, sv and da (camelCase too)', async () => {
    const cases = [
      ['en-GB', 'large', 'Runs large'],
      ['en-GB', 'small', 'Runs small'],
      ['en-GB', 'true', 'True to size'],
      ['sv-SE', 'large', 'Stor i storleken'],
      ['sv-SE', 'small', 'Liten i storleken'],
      ['da-DK', 'small', 'Lille i størrelsen'],
      ['da-DK', 'true', 'Normal i størrelsen'],
    ] as const
    for (const [locale, insight, shown] of cases) {
      g.__VIO_LOCALE__ = locale
      product = { ...BASE, specs: { sizeInsight: insight } }
      const el = await open()
      expect(text(root(el).querySelector('.size-insight')), `${locale} ${insight}`).toBe(shown)
      unmountAll()
    }
  })

  it('a Swedish «Storlek» is a size too', async () => {
    product = {
      ...BASE,
      options: [{ id: 1, name: 'Storlek', order: 0, values: ['S', 'M'] }],
      variants: [variant(101, 'S'), variant(102, 'M')],
      specs: { size_insight: 'small' },
    }
    const el = await open()
    expect(text(groups(el)[0]!.querySelector('.size-insight'))).toBe('Liten i størrelsen')
  })

  it('a size option named with more words — «Størrelse EU», «Size (EU)», «Str. 36–44» — or «Taille», «Größe»', async () => {
    for (const name of ['Størrelse EU', 'Size (EU)', 'Str. 36–44', 'Taille', 'Größe', 'Groesse']) {
      product = { ...BASE, options: [{ id: 1, name, order: 0, values: ['S', 'M'] }], variants: [variant(101, 'S'), variant(102, 'M')], specs: { size_insight: 'large' } }
      const el = await open()
      expect(text(groups(el)[0]!.querySelector('.size-insight')), name).toBe('Stor i størrelsen')
      expect(root(el).querySelector('.product-facts'), name).toBeNull()
      unmountAll()
    }
  })

  it('…but not a word that only starts like one («Stripe», «Sizes»): no size there', async () => {
    for (const name of ['Stripe', 'Sizes']) {
      product = { ...BASE, options: [{ id: 1, name, order: 0, values: ['A', 'B'] }], variants: [variant(101, 'A'), variant(102, 'B')], specs: { size_insight: 'small' } }
      const el = await open()
      expect(root(el).querySelector('.option-group .size-insight'), name).toBeNull()
      unmountAll()
    }
  })

  it('no size picker — no size option, an unknown name, or a single variant without options: a line in the details', async () => {
    const cases = [
      { options: [{ id: 2, name: 'Farge', order: 0, values: ['Brun', 'Blå'] }], variants: [variant(301, 'Brun'), variant(302, 'Blå')] },
      { options: [{ id: 4, name: 'Lengde', order: 0, values: ['Kort', 'Lang'] }], variants: [variant(311, 'Kort'), variant(312, 'Lang')] },
      { options: [], variants: [variant(321, 'Default Title')] },
    ]
    for (const shape of cases) {
      product = { ...BASE, ...shape, specs: { fit: 'Oversized', size_insight: 'large' } }
      const el = await open()
      expect(root(el).querySelector('.option-group .size-insight')).toBeNull()
      expect([...root(el).querySelectorAll('.product-facts .fact')].map(text)).toEqual(['Passform: Oversized', 'Størrelse: Stor i størrelsen'])
      unmountAll()
    }
  })

  it('…in the page\'s language', async () => {
    for (const [locale, shown] of [
      ['en-GB', 'Size: Runs small'],
      ['sv-SE', 'Storlek: Liten i storleken'],
      ['da-DK', 'Størrelse: Lille i størrelsen'],
    ] as const) {
      g.__VIO_LOCALE__ = locale
      product = { ...BASE, options: [], variants: [variant(321, 'Default Title')], specs: { size_insight: 'small' } }
      const el = await open()
      expect(text(root(el).querySelector('.product-facts .fact-size')), locale).toBe(shown)
      unmountAll()
    }
  })
})

describe('«Passform» and «Materiale» in the details', () => {
  it('right before the description, both lines', async () => {
    product = { ...BASE, specs: { fit: 'Regular fit', material: '100 % ull' } }
    const el = await open()
    const facts = root(el).querySelector('.product-facts')!
    expect([...facts.querySelectorAll('.fact')].map(text)).toEqual(['Passform: Regular fit', 'Materiale: 100 % ull'])
    expect(facts.getAttribute('part')).toBe('product-facts')
    expect(facts.nextElementSibling?.getAttribute('part')).toBe('description')
  })

  it('only the one it says; without a description it still shows', async () => {
    product = { ...BASE, description: '', specs: { material: 'Bomull' } }
    const el = await open()
    expect([...root(el).querySelectorAll('.product-facts .fact')].map(text)).toEqual(['Materiale: Bomull'])
    expect(root(el).querySelector('[part="description"]')).toBeNull()
  })

  it('in en, sv and da', async () => {
    product = { ...BASE, specs: { fit: 'Slim', material: 'Linen' } }
    for (const [locale, shown] of [
      ['en-GB', ['Fit: Slim', 'Material: Linen']],
      ['sv-SE', ['Passform: Slim', 'Material: Linen']],
      ['da-DK', ['Pasform: Slim', 'Materiale: Linen']],
    ] as const) {
      g.__VIO_LOCALE__ = locale
      const el = await open()
      expect([...root(el).querySelectorAll('.product-facts .fact')].map(text), locale).toEqual(shown)
      unmountAll()
    }
  })

  it('a material of exactly 200 characters was cut on import: it ends in «…»; 199 does not', async () => {
    product = { ...BASE, specs: { material: 'm'.repeat(200) } }
    const cut = await open()
    expect(text(cut.shadowRoot!.querySelector('.fact-material'))).toBe(`Materiale: ${'m'.repeat(200)}…`)
    unmountAll()
    product = { ...BASE, specs: { material: 'm'.repeat(199) } }
    const whole = await open()
    expect(text(whole.shadowRoot!.querySelector('.fact-material'))).toBe(`Materiale: ${'m'.repeat(199)}`)
  })

  it('only a size insight, with a size picker: no details block (it goes by the size)', async () => {
    product = { ...BASE, specs: { size_insight: 'true' } }
    const el = await open()
    expect(root(el).querySelector('.product-facts')).toBeNull()
  })
})

describe('an option of the shop\'s with a single value', () => {
  // A decoy variant first: «M» without the season. Only a choice that still
  // carries «26-4» resolves to 202.
  const SEASONED = {
    ...BASE,
    options: [
      { id: 1, name: 'Størrelse', order: 0, values: ['S', 'M'] },
      { id: 3, name: 'Season', order: 1, values: ['26-4'] },
    ],
    variants: [variant(203, 'M / 25-1'), variant(201, 'S / 26-4'), variant(202, 'M / 26-4')],
  }

  it('«Season: 26-4» is not drawn; the size is', async () => {
    product = SEASONED
    const el = await open()
    expect(labels(el)).toEqual(['Størrelse'])
    expect(root(el).textContent).not.toContain('26-4')
  })

  it('…and is still chosen: the variant added is the one with it', async () => {
    product = SEASONED
    const add = vi.spyOn(Vio.cart, 'addProduct').mockReturnValue({} as any)
    const el = await open()
    expect(el.selectedOptions).toEqual({ Season: '26-4' })
    const m = [...groups(el)[0]!.querySelectorAll<HTMLButtonElement>('.option-pill')].find((b) => text(b) === 'M')!
    m.click()
    await settle(el)
    expect(el.selectedOptions).toEqual({ Season: '26-4', Størrelse: 'M' })
    root(el).querySelector<HTMLButtonElement>('.add-to-cart')!.click()
    await settle(el)
    expect(add).toHaveBeenCalledTimes(1)
    expect(add.mock.calls[0]![0]).toMatchObject({ variantId: 202 })
  })

  it('the only option: no pickers at all, and «Legg i handlekurv» adds that variant straight away', async () => {
    product = {
      ...BASE,
      options: [{ id: 3, name: 'Season', order: 0, values: ['26-4'] }],
      variants: [variant(401, '26-4')],
    }
    const add = vi.spyOn(Vio.cart, 'addProduct').mockReturnValue({} as any)
    const el = await open()
    expect(root(el).querySelector('.buy-options, .option-group')).toBeNull()
    expect(root(el).querySelector('.purchase')!.className).toBe('purchase')
    root(el).querySelector<HTMLButtonElement>('.add-to-cart')!.click()
    await settle(el)
    expect(add.mock.calls[0]![0]).toMatchObject({ variantId: 401 })
  })

  it('a colour or a size with one value is still drawn — in en, nb, sv and da names', async () => {
    for (const name of ['Farge', 'Color', 'colour', 'Färg', 'Farve', 'Størrelse', 'Size', 'Storlek', 'Str.']) {
      product = { ...BASE, options: [{ id: 1, name, order: 0, values: ['One'] }], variants: [variant(501, 'One')] }
      const el = await open()
      expect(labels(el), name).toEqual([`${name}: One`])
      unmountAll()
    }
  })
})

describe('a product that says none of it', () => {
  it('the page as always: no stars, no size note, no details block, every picker', async () => {
    const el = await open()
    expect(root(el).querySelector('.rating, .size-insight, .product-facts')).toBeNull()
    expect([...root(el).querySelector('.headline')!.children].map((c) => c.className)).toEqual(['title-row', 'price-row'])
    expect(labels(el)).toEqual(['Størrelse', 'Farge'])
  })
})
