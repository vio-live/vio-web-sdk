// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioProductDetail } from './vio-product-detail.js'

/**
 * The product page opened in jumps (Angelo, 2026-12-09): the panel came up
 * with an empty grey box and the photo popped into it afterwards. It now opens
 * with the photo in it — a file of that photo the browser already has stands
 * under the 1024 px one until that one has loaded — and photos fade in.
 */

const SPONSOR = 5
const file = (n: string) => `https://cdn.test/${n}`
const photo = (n: string) => ({
  url: file(`${n}.jpg`),
  sizes: { thumbnail_webp: file(`${n}-150.webp`), medium_webp: file(`${n}-500.webp`), large_webp: file(`${n}-1024.webp`) },
})
const product = (images: unknown[]) => ({
  id: 9,
  brand: 'Faves',
  title: 'Élégance Mascara',
  price: { amount: 209, currency_code: 'NOK' },
  images,
  variants: [],
  options: [],
})

let getByIds: ReturnType<typeof vi.fn>

beforeEach(() => {
  const proto = VioProductDetail.prototype as any
  for (const m of ['loadAvailablePaymentMethods', 'loadVippsButton']) {
    if (typeof proto[m] === 'function') vi.spyOn(proto, m).mockResolvedValue(undefined)
  }
  getByIds = vi.fn()
  vi.spyOn(Vio, 'commerceFor').mockReturnValue({
    channel: { product: { getByIds, getSellerCompany: vi.fn().mockResolvedValue(null) } },
  } as any)
})

afterEach(() => {
  unmountAll()
  vi.restoreAllMocks()
})

async function open(images: unknown[], card: Record<string, string> = {}) {
  getByIds.mockResolvedValue([product(images)])
  const el = await mount<HTMLElement>('vio-product-detail')
  document.dispatchEvent(
    new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: String(SPONSOR), ...card } }),
  )
  for (let i = 0; i < 5; i++) await settle(el)
  return el
}

const standIn = (el: HTMLElement) => el.shadowRoot!.querySelector<HTMLImageElement>('.gallery img.stand-in')
const main = (el: HTMLElement) => el.shadowRoot!.querySelector<HTMLImageElement>('.gallery img[data-hero]')!

describe('the product page opens with its photo in it', () => {
  it('the file the card drew stands under the large photo, and goes once that one is in', async () => {
    const el = await open([photo('a')], { imageSrc: file('a-500.webp'), imageUrl: file('a.jpg') })
    expect(main(el).getAttribute('src')).toBe(file('a-1024.webp'))
    expect(standIn(el)?.getAttribute('src')).toBe(file('a-500.webp'))
    expect(standIn(el)?.getAttribute('aria-hidden')).toBe('true')
    expect(main(el).classList.contains('in')).toBe(false)

    main(el).dispatchEvent(new Event('load'))
    expect(main(el).classList.contains('in')).toBe(true)
    // It stays for the fade, so nothing shows through in between.
    expect(standIn(el)).not.toBeNull()
    await new Promise((r) => setTimeout(r, 340))
    await settle(el)
    expect(standIn(el)).toBeNull()
    expect(main(el).classList.contains('in')).toBe(true)
  })

  it('a card that drew another picture (its own override) lends nothing, and nothing is downloaded only for this', async () => {
    const el = await open([photo('a')], { imageSrc: file('override.jpg'), imageUrl: file('override.jpg') })
    expect(standIn(el)).toBeNull()
    expect(main(el).getAttribute('src')).toBe(file('a-1024.webp'))
  })

  it('with several photos the strip’s small file of the first one stands in: the strip loads it anyway', async () => {
    const el = await open([photo('a'), photo('b')])
    expect(standIn(el)?.getAttribute('src')).toBe(file('a-150.webp'))
  })

  it('a card that drew the large file itself needs no stand-in', async () => {
    const el = await open([photo('a')], { imageSrc: file('a-1024.webp') })
    expect(standIn(el)).toBeNull()
  })

  it('every gallery photo fades in when it has loaded, also one that failed', async () => {
    const el = await open([photo('a'), photo('b')])
    const thumbs = Array.from(el.shadowRoot!.querySelectorAll<HTMLImageElement>('.gallery-thumb img'))
    expect(thumbs).toHaveLength(2)
    thumbs[0]!.dispatchEvent(new Event('load'))
    thumbs[1]!.dispatchEvent(new Event('error'))
    expect(thumbs.map((t) => t.classList.contains('in'))).toEqual([true, true])
  })

  it('opening again starts over: the stand-in is back for the next product', async () => {
    const el = await open([photo('a')], { imageSrc: file('a-500.webp') })
    main(el).dispatchEvent(new Event('load'))
    await new Promise((r) => setTimeout(r, 340))
    await settle(el)
    expect(standIn(el)).toBeNull()
    ;(el as unknown as { close(): void }).close()
    await new Promise((r) => setTimeout(r, 420))
    await settle(el)
    document.dispatchEvent(
      new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: String(SPONSOR), imageSrc: file('a-500.webp') } }),
    )
    for (let i = 0; i < 5; i++) await settle(el)
    expect(standIn(el)?.getAttribute('src')).toBe(file('a-500.webp'))
  })
})
