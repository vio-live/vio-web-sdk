// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioProductDetail } from './vio-product-detail.js'

/**
 * `size-guide-url`: the brand's size guide as a «Størrelsesguide» link beside
 * the size option's name, in a new tab — https only, nothing by default.
 */

const variant = (id: number, title: string, quantity: number) => ({
  id,
  title,
  quantity,
  price: { amount: 599, currency_code: 'NOK' },
  images: [],
})

const sized = {
  id: 9,
  brand: 'Merke',
  title: 'Vilde genser',
  quantity: 14,
  price: { amount: 599, currency_code: 'NOK' },
  images: [],
  options: [
    { id: 1, name: 'Størrelse', order: 0, values: ['S', 'M'] },
    { id: 2, name: 'Farge', order: 1, values: ['Brun', 'Blå'] },
  ],
  variants: [variant(101, 'S / Brun', 4), variant(102, 'M / Brun', 4), variant(103, 'S / Blå', 4), variant(104, 'M / Blå', 4)],
}

let product: any = sized

beforeEach(() => {
  product = sized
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
  unmountAll()
  vi.restoreAllMocks()
})

async function open(url?: string) {
  const el = await mount<HTMLElement & Record<string, any>>('vio-product-detail')
  if (url !== undefined) el.setAttribute('size-guide-url', url)
  document.dispatchEvent(new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: '4' } }))
  for (let i = 0; i < 6; i++) await settle(el)
  return el
}
const root = (el: HTMLElement) => el.shadowRoot!
const groups = (el: HTMLElement) => [...root(el).querySelectorAll<HTMLElement>('.option-group')]
const GUIDE = 'https://shop.test/pages/storrelsesguide'

describe('size-guide-url', () => {
  it('a «Størrelsesguide» link on the size\'s label line, in a new tab — not on the other options', async () => {
    const el = await open(GUIDE)
    const [size, colour] = groups(el)
    const link = size!.querySelector<HTMLAnchorElement>('.option-label a.size-guide')!
    expect(link.textContent?.trim()).toBe('Størrelsesguide')
    expect(link.getAttribute('href')).toBe(GUIDE)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(link.getAttribute('data-vio-cta')).toBe('size_guide')
    expect(colour!.querySelector('.size-guide')).toBeNull()
  })

  it('unset: no link, the label as it always was', async () => {
    const el = await open()
    expect(root(el).querySelector('.size-guide, .option-label-end')).toBeNull()
  })

  it('not an https URL: nothing', async () => {
    for (const bad of ['http://shop.test/guide', 'javascript:alert(1)', '/pages/guide', 'not a url']) {
      const el = await open(bad)
      expect(root(el).querySelector('.size-guide')).toBeNull()
      unmountAll()
    }
  })

  it('a buy button tapped without a size: the prompt and the link share the line', async () => {
    const el = await open(GUIDE)
    root(el).querySelector<HTMLButtonElement>('.add-to-cart')!.click()
    await settle(el)
    const label = groups(el)[0]!.querySelector('.option-label')!
    expect(label.querySelector('.option-prompt')?.textContent?.trim()).toBe('Velg størrelse')
    expect(label.querySelector('.size-guide')).not.toBeNull()
  })

  it('a product without a size option: no link', async () => {
    product = {
      ...sized,
      options: [{ id: 2, name: 'Farge', order: 0, values: ['Brun', 'Blå'] }],
      variants: [variant(301, 'Brun', 4), variant(302, 'Blå', 4)],
    }
    const el = await open(GUIDE)
    expect(root(el).querySelector('.size-guide')).toBeNull()
  })

  it('«Size» and «Str.» are sizes too', async () => {
    for (const name of ['SIZE', 'Str.']) {
      product = { ...sized, options: [{ id: 1, name, order: 0, values: ['S', 'M'] }], variants: [variant(101, 'S', 4), variant(102, 'M', 4)] }
      const el = await open(GUIDE)
      expect(root(el).querySelector('.size-guide')).not.toBeNull()
      unmountAll()
    }
  })
})
