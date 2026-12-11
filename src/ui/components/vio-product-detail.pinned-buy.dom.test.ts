// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioProductDetail } from './vio-product-detail.js'

/**
 * `pinned-buy` (Angelo, 2026-12-11: «fija el botón de compra abajo», then «y
 * meter el botón de vipps»): quantity + «Legg i handlekurv», and «Kjøp nå med
 * Vipps» under them, leave the buy zone and stay at the bottom of the product
 * page, in view from the moment it opens. A page asks with the attribute; a
 * reel's card asks for the product it opens, with its click. A page that
 * does not ask gets the product page of always.
 */

const plain = {
  id: 9,
  brand: 'Faves',
  title: 'Élégance Mascara',
  quantity: 10,
  price: { amount: 209, currency_code: 'NOK' },
  images: [{ id: 1, url: 'https://img.test/1.jpg', order: 0 }],
  options: [],
  variants: [],
}
const variant = (id: number, size: string, quantity: number) => ({ id, title: size, quantity, price: { amount: 599, currency_code: 'NOK' }, images: [] })
const sized = {
  ...plain,
  options: [{ id: 1, name: 'Størrelse', order: 0, values: ['S', 'M'] }],
  variants: [variant(101, 'S', 2), variant(102, 'M', 12)],
}

type Detail = HTMLElement & Record<string, any>
let product: any = plain
let addProduct: any

beforeEach(() => {
  product = plain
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
            getShippingRates: vi.fn().mockResolvedValue(null),
          },
        },
      }) as any,
  )
  addProduct = vi.spyOn(Vio.cart, 'addProduct').mockReturnValue({} as any)
})

afterEach(() => {
  unmountAll()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const root = (el: HTMLElement) => el.shadowRoot!
const rows = (el: HTMLElement) => [...root(el).querySelectorAll<HTMLElement>('.qty-cta-row')]
const bar = (el: HTMLElement) => root(el).querySelector<HTMLElement>('.buy-bar')

async function click(el: Detail, card: Record<string, unknown> = {}) {
  document.dispatchEvent(new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: '4', ...card } }))
  for (let i = 0; i < 6; i++) await settle(el)
}
async function open(card: Record<string, unknown> = {}, props: Record<string, unknown> = {}) {
  const el = await mount<Detail>('vio-product-detail', props as any)
  await click(el, card)
  return el
}

describe('vio-product-detail — quantity + «Legg i handlekurv» pinned to the bottom (`pinned-buy`)', () => {
  it('not asked for: the row is in the buy zone, under Vipps, and nothing is pinned', async () => {
    const el = await open()
    expect(bar(el)).toBeNull()
    expect(rows(el)).toHaveLength(1)
    expect(rows(el)[0]!.closest('.buy')).not.toBeNull()
    const vipps = root(el).querySelector('.buy [data-vio-cta="vipps"]')!
    expect(vipps.compareDocumentPosition(rows(el)[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(root(el).querySelector('.body')!.classList.contains('pins-buy')).toBe(false)
  })

  it('a page asks with the attribute: the one row is the last thing of the panel, outside the body and the buy zone', async () => {
    const el = await open({}, { pinnedBuy: true })
    expect(el.hasAttribute('pinned-buy')).toBe(true)
    const pinned = bar(el)!
    expect(pinned.getAttribute('part')).toBe('buy-bar')
    expect(pinned.parentElement).toBe(root(el).querySelector('.modal'))
    expect(pinned.previousElementSibling).toBe(root(el).querySelector('.body'))
    expect(rows(el)).toHaveLength(1)
    expect(rows(el)[0]!.parentElement).toBe(pinned)
    expect(root(el).querySelectorAll('.add-to-cart')).toHaveLength(1)
    expect(root(el).querySelector('.buy .qty-cta-row')).toBeNull()
    // The row is the same one: its parts, its quantity, its button.
    expect(rows(el)[0]!.getAttribute('part')).toBe('quantity-row')
    expect(pinned.querySelector('.add-to-cart')!.textContent).toContain('Legg i handlekurv')
    // «Kjøp nå med Vipps» comes with it: one button, under the row (the row's first-time hint points at the row).
    expect(root(el).querySelectorAll('[data-vio-cta="vipps"]')).toHaveLength(1)
    expect(root(el).querySelector('.buy [data-vio-cta="vipps"]')).toBeNull()
    expect(pinned.lastElementChild!.getAttribute('data-vio-cta')).toBe('vipps')
    expect(pinned.firstElementChild).toBe(rows(el)[0])
    // What it says about Vipps stays in the page, with the other ways to pay.
    expect(root(el).querySelector('.buy-bar .vipps-note')).toBeNull()
  })

  it('a brand without Vipps: the pinned bar is the row alone; while the ways to pay load, the room of the button is held', async () => {
    const proto = VioProductDetail.prototype as any
    proto.loadAvailablePaymentMethods.mockImplementation(async function (this: any) {
      this.availableMethods = ['Klarna']
    })
    const el = await open({}, { pinnedBuy: true })
    expect(bar(el)!.children).toHaveLength(1)
    expect(root(el).querySelector('[data-vio-cta="vipps"]')).toBeNull()
    // The other ways to pay are the buy zone's, as always.
    expect(root(el).querySelector('.buy [data-vio-cta="klarna"]')).not.toBeNull()

    ;(el as any).availableMethods = null
    ;(el as any).methodsLoading = true
    el.requestUpdate()
    await settle(el)
    expect(bar(el)!.querySelector('.buy-pending')).not.toBeNull()
    expect(root(el).querySelector('.buy .buy-pending')).toBeNull()
  })

  it('the pinned button adds, with the quantity chosen next to it', async () => {
    const el = await open({}, { pinnedBuy: true })
    bar(el)!.querySelector<HTMLButtonElement>('[data-vio-cta="quantity_plus"]')!.click()
    await settle(el)
    expect(bar(el)!.querySelector('.qty-value')!.textContent).toBe('2')
    bar(el)!.querySelector<HTMLButtonElement>('.add-to-cart')!.click()
    for (let i = 0; i < 4; i++) await settle(el)
    expect(addProduct).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(addProduct.mock.calls[0])).toContain('"quantity":2')
  })

  it('a card asks for the product it opens (`pinnedBuy` in its click): pinned for that one, and the next click says again', async () => {
    const el = await open({ pinnedBuy: true })
    expect(el.hasAttribute('pinned-buy')).toBe(false)
    expect(bar(el)).not.toBeNull()
    expect(root(el).querySelector('.buy .qty-cta-row')).toBeNull()

    // Another card of the page, that does not ask: the product page of always.
    await click(el)
    expect(bar(el)).toBeNull()
    expect(rows(el)[0]!.closest('.buy')).not.toBeNull()
  })

  it('with a size to choose: the pinned button asks for it, and the picker comes to the middle of the page — never under the row', async () => {
    product = sized
    const el = await open({ pinnedBuy: true })
    const into = vi.fn()
    ;(Element.prototype as any).scrollIntoView = into
    bar(el)!.querySelector<HTMLButtonElement>('.add-to-cart')!.click()
    for (let i = 0; i < 4; i++) await settle(el)
    expect(addProduct).not.toHaveBeenCalled()
    expect(root(el).querySelector('.option-group.needs-choice')).not.toBeNull()
    expect(into).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
    expect(root(el).querySelector('.body')!.classList.contains('pins-buy')).toBe(true)
    delete (Element.prototype as any).scrollIntoView
  })

  it('the first-time hint is drawn on the pinned row', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: /pointer: coarse/.test(q), addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal('IntersectionObserver', undefined)
    const el = await open({ pinnedBuy: true, cartHint: true })
    await new Promise((done) => setTimeout(done, 400))
    await settle(el)
    expect(bar(el)!.querySelector('.qty-cta-row.hinted .cart-hint')).not.toBeNull()
  })
})
