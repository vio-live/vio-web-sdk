// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { mount, unmountAll, settle } from '../test-harness.js'
import { Vio } from '../../core/client.js'
import { VioProductDetail } from './vio-product-detail.js'
import { CART_HINT_REST_MS, HINT_MS, HINT_SEEN_MS, HINT_TRIES } from './first-time-hint.js'

/**
 * `cart-hint` (Angelo, 2026-12-11: «enseñarles el cómo agregar al carrito»):
 * asked for it, the product page draws a finger that presses «Legg i
 * handlekurv», with a text, the first times — and tells how it went
 * (`vio:cart-hint`). A page that does not ask gets the product page of always.
 */

class FakeIntersectionObserver {
  static all: FakeIntersectionObserver[] = []
  observed: Element[] = []
  disconnected = false
  constructor(readonly cb: (entries: unknown[]) => void) {
    FakeIntersectionObserver.all.push(this)
  }
  observe(el: Element): void {
    this.observed.push(el)
  }
  disconnect(): void {
    this.disconnected = true
  }
  show(ratio: number): void {
    for (const target of this.observed) this.cb([{ target, isIntersecting: ratio > 0, intersectionRatio: ratio }])
  }
}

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
const soldOut = { ...plain, quantity: 0 }

type Detail = HTMLElement & Record<string, any>
let product: any = plain
let said: string[] = []
const hear = (e: Event) => said.push((e as CustomEvent).detail.state)

beforeEach(() => {
  product = plain
  said = []
  FakeIntersectionObserver.all = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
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
  vi.spyOn(Vio.cart, 'addProduct').mockReturnValue({} as any)
  document.addEventListener('vio:cart-hint', hear)
})

afterEach(() => {
  document.removeEventListener('vio:cart-hint', hear)
  unmountAll()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A finger is what presses here (and, for some readers, less motion is asked). */
const phone = (reduced = false) =>
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: /pointer: coarse/.test(q) || (reduced && /reduced-motion/.test(q)), addEventListener() {}, removeEventListener() {} }))

const root = (el: HTMLElement) => el.shadowRoot!
const add = (el: HTMLElement) => root(el).querySelector<HTMLButtonElement>('.add-to-cart')!
const hint = (el: HTMLElement) => root(el).querySelector<HTMLElement>('.cart-hint')
const row = (el: HTMLElement) => root(el).querySelector<HTMLElement>('.qty-cta-row')!

/** The product page, opened by a card — one of a reel that asks for the hint, unless `card` says otherwise. The clock is the test's from here. */
async function open(card: Record<string, unknown> = { cartHint: true }, props: Record<string, unknown> = {}) {
  const el = await mount<Detail>('vio-product-detail', props as any)
  await click(el, card)
  return el
}
async function click(el: Detail, card: Record<string, unknown> = {}) {
  vi.useRealTimers()
  document.dispatchEvent(new CustomEvent('vio:product-click', { detail: { productId: '9', sponsorId: '4', ...card } }))
  for (let i = 0; i < 6; i++) await settle(el)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
}
/** Time passes, and what it changed is drawn. */
async function pass(el: Detail, ms: number) {
  let left = ms
  do {
    const step = Math.min(left, 400)
    left -= step
    vi.advanceTimersByTime(step)
    for (let i = 0; i < 4; i++) {
      await el.updateComplete
      await Promise.resolve()
    }
  } while (left > 0)
}
/** The button comes into view (or leaves it), as the browser tells. */
async function sight(el: Detail, ratio = 1) {
  FakeIntersectionObserver.all.filter((o) => !o.disconnected && o.observed.includes(add(el))).forEach((o) => o.show(ratio))
  await pass(el, 0)
}
const touch = (target: Element, type = 'pointerdown') => target.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true }))
/** A whole touch that is no tap on a button: down and up again. */
async function touchAway(el: Detail) {
  const somewhere = root(el).querySelector('.modal')!
  touch(somewhere)
  touch(somewhere, 'pointerup')
  await pass(el, 0)
}

describe('vio-product-detail — a page that does not ask for the hint gets none of it', () => {
  it('no drawing, no event, nothing watched — on a phone, with the button in view, however long it stays open', async () => {
    phone()
    const el = await open({})
    await sight(el)
    await pass(el, CART_HINT_REST_MS + HINT_MS + 2000)
    expect(el.cartHint).toBe(false)
    expect(el.hasAttribute('cart-hint')).toBe(false)
    expect(hint(el)).toBeNull()
    expect(row(el).className).toBe('qty-cta-row')
    expect(said).toEqual([])
    // Nothing observes the button: the watcher exists only while the hint is asked for.
    expect(FakeIntersectionObserver.all.some((o) => o.observed.includes(add(el)))).toBe(false)
    add(el).click()
    await pass(el, 0)
    expect(Vio.cart.addProduct).toHaveBeenCalledTimes(1)
    expect(said).toEqual([])
  })
})

describe('vio-product-detail — asked for it (`cart-hint`), the first-time hint shows on «Legg i handlekurv»', () => {
  it('after a pause with the button in view: a finger and the text, over the button\'s row — a drawing, not a control', async () => {
    phone()
    const el = await open()
    expect(el.cartHint).toBe(true)
    await sight(el)
    // Not at once: the page is at rest for a moment first.
    await pass(el, CART_HINT_REST_MS - 100)
    expect(hint(el)).toBeNull()
    await pass(el, 100)
    const drawn = hint(el)!
    expect(drawn).not.toBeNull()
    expect(drawn.parentElement).toBe(row(el))
    expect(row(el).classList.contains('hinted')).toBe(true)
    expect(drawn.querySelector('b')?.textContent).toBe('Trykk for å legge i handlekurven')
    expect(drawn.querySelector('i svg')).not.toBeNull()
    expect(drawn.getAttribute('aria-hidden')).toBe('true')
    expect(drawn.tagName).toBe('SPAN')
    expect(drawn.querySelector('button, a, [data-vio-cta], [tabindex]')).toBeNull()
    expect(drawn.hasAttribute('data-vio-cta')).toBe(false)
    // The button is the button of always under it.
    expect(add(el).textContent?.trim()).toBe('Legg i handlekurv')
    expect(add(el).disabled).toBe(false)
    expect(said).toEqual(['shown'])
  })

  it('it stays its seconds, counts as read after a while, and then the ask is over: it does not come again', async () => {
    phone()
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS)
    await pass(el, HINT_SEEN_MS - 100)
    expect(said).toEqual(['shown'])
    await pass(el, 100)
    expect(said).toEqual(['shown', 'read'])
    expect(hint(el)).not.toBeNull()
    await pass(el, HINT_MS - HINT_SEEN_MS)
    expect(hint(el)).toBeNull()
    expect(row(el).className).toBe('qty-cta-row')
    expect(el.cartHint).toBe(false)
    expect(el.hasAttribute('cart-hint')).toBe(false)
    await pass(el, CART_HINT_REST_MS + HINT_MS)
    expect(hint(el)).toBeNull()
    expect(said).toEqual(['shown', 'read'])
    // …and nothing of it is left watching.
    expect(FakeIntersectionObserver.all.every((o) => o.disconnected)).toBe(true)
  })

  it('the text is the asker\'s — with the card\'s click or on the element — and an empty one leaves the finger alone', async () => {
    phone()
    const el = await open({ cartHint: true, cartHintLabel: 'Legg den i kurven her' })
    await sight(el)
    await pass(el, CART_HINT_REST_MS)
    expect(hint(el)!.querySelector('b')?.textContent).toBe('Legg den i kurven her')
    el.close()
    await pass(el, 500)

    el.cartHintLabel = ''
    el.cartHint = true
    await click(el)
    await sight(el)
    await pass(el, CART_HINT_REST_MS)
    expect(hint(el)).not.toBeNull()
    expect(hint(el)!.querySelector('b')).toBeNull()
    expect(hint(el)!.querySelector('i svg')).not.toBeNull()
  })

  it('a page asks with the attribute too; the element takes it off when the ask is over', async () => {
    phone()
    const el = await mount<Detail>('vio-product-detail')
    el.setAttribute('cart-hint', '')
    el.setAttribute('cart-hint-label', 'Trykk her')
    await click(el)
    await sight(el)
    await pass(el, CART_HINT_REST_MS)
    expect(hint(el)!.querySelector('b')?.textContent).toBe('Trykk her')
    await pass(el, HINT_MS)
    expect(el.hasAttribute('cart-hint')).toBe(false)
  })

  it('a reader who asked for less motion gets it too (drawn still: the motion is the stylesheet\'s)', async () => {
    phone(true)
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS)
    expect(hint(el)).not.toBeNull()
  })
})

describe('vio-product-detail — where the hint does not show', () => {
  it('never with a mouse', async () => {
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS + HINT_MS)
    expect(hint(el)).toBeNull()
    expect(said).toEqual([])
  })

  it('not while the button is out of view: it waits for the reader to get to it', async () => {
    phone()
    const el = await open()
    await pass(el, CART_HINT_REST_MS + HINT_MS)
    expect(hint(el)).toBeNull()
    // Half of it in view is not the button in view.
    await sight(el, 0.5)
    await pass(el, CART_HINT_REST_MS + 200)
    expect(hint(el)).toBeNull()
    await sight(el, 1)
    await pass(el, CART_HINT_REST_MS)
    expect(hint(el)).not.toBeNull()
    // Scrolled away while it showed, before it could be read: taken away, to come back.
    await sight(el, 0)
    expect(hint(el)).toBeNull()
    expect(said).toEqual(['shown', 'dismissed'])
    expect(el.cartHint).toBe(true)
  })

  it('not on a button that asks for a size first: it comes once the size is chosen', async () => {
    phone()
    product = sized
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS + 1000)
    expect(hint(el)).toBeNull()
    const pill = [...root(el).querySelectorAll<HTMLButtonElement>('.option-pill')].find((b) => b.textContent?.trim() === 'M')!
    touch(pill)
    pill.click()
    touch(pill, 'pointerup')
    await pass(el, 0)
    await pass(el, CART_HINT_REST_MS)
    expect(hint(el)).not.toBeNull()
    expect(said).toEqual(['shown'])
  })

  it('not on «Utsolgt»', async () => {
    phone()
    product = soldOut
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS + HINT_MS)
    expect(add(el).disabled).toBe(true)
    expect(hint(el)).toBeNull()
    expect(said).toEqual([])
  })

  /** The product page scrolls to `top`, `ms` after its last move (the clock a scroll's speed is read from is the test's). */
  const scrollTo = (el: Detail, clock: { now: number }, top: number, ms: number) => {
    const page = root(el).querySelector<HTMLElement>('.modal')!
    clock.now += ms
    Object.defineProperty(page, 'scrollTop', { configurable: true, value: top })
    page.dispatchEvent(new Event('scroll'))
  }
  const clockOf = () => {
    const clock = { now: 1000 }
    vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
    return clock
  }

  it('not while the page moves fast: the pause starts over with every move', async () => {
    phone()
    const clock = clockOf()
    const el = await open()
    await sight(el)
    // A scroll let go at speed: 30 px every 16 ms, for longer than the pause.
    for (let i = 1; i <= 30; i++) {
      scrollTo(el, clock, i * 30, 16)
      await pass(el, 16)
    }
    expect(hint(el)).toBeNull()
    await pass(el, CART_HINT_REST_MS - 100)
    expect(hint(el)).toBeNull()
    await pass(el, 100)
    expect(hint(el)).not.toBeNull()
  })

  it('a page gliding to a stop does not hold it back: it comes while the last of the scroll is still moving', async () => {
    phone()
    const clock = clockOf()
    const el = await open()
    // Fast at first, the button not yet in view; then it is, and the page only creeps on (2 px every 16 ms).
    scrollTo(el, clock, 0, 16)
    scrollTo(el, clock, 40, 16)
    await sight(el)
    for (let i = 1; i <= 30; i++) {
      scrollTo(el, clock, 40 + i * 2, 16)
      await pass(el, 16)
    }
    expect(hint(el)).not.toBeNull()
    expect(said).toEqual(['shown'])
  })

  it('one move after a long stillness says nothing about speed: the pause starts over', async () => {
    phone()
    const clock = clockOf()
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS - 100)
    scrollTo(el, clock, 1, 5000)
    await pass(el, CART_HINT_REST_MS - 100)
    expect(hint(el)).toBeNull()
    await pass(el, 100)
    expect(hint(el)).not.toBeNull()
  })

  it('not while a finger is on the page: a pointer held down, or a touch that scrolls after its pointer was taken away', async () => {
    phone()
    const el = await open()
    await sight(el)
    const page = root(el).querySelector('.modal')!
    touch(page)
    await pass(el, CART_HINT_REST_MS + 1000)
    expect(hint(el)).toBeNull()
    touch(page, 'pointerup')
    await pass(el, CART_HINT_REST_MS)
    expect(hint(el)).not.toBeNull()
    await pass(el, HINT_MS)

    // A phone: the finger goes down, starts to scroll (the browser takes the pointer away), and stays down.
    el.cartHint = true
    await pass(el, 0)
    await sight(el)
    const fingers = (type: string, count: number) => page.dispatchEvent(Object.assign(new Event(type, { bubbles: true, composed: true }), { touches: new Array(count).fill({}) }))
    fingers('touchstart', 1)
    touch(page)
    touch(page, 'pointercancel')
    await pass(el, CART_HINT_REST_MS + 1000)
    expect(hint(el)).toBeNull()
    fingers('touchend', 0)
    await pass(el, CART_HINT_REST_MS - 100)
    expect(hint(el)).toBeNull()
    await pass(el, 100)
    expect(hint(el)).not.toBeNull()
  })

  it('the product page closed before it could show: the ask was for that product, the next one opens without it', async () => {
    phone()
    const el = await open()
    expect(el.cartHint).toBe(true)
    el.close()
    await pass(el, 500)
    expect(el.cartHint).toBe(false)
    expect(el.hasAttribute('cart-hint')).toBe(false)
    expect(said).toEqual([])
    // A card that does not ask (a card in the article, say).
    await click(el)
    await sight(el)
    await pass(el, CART_HINT_REST_MS + HINT_MS)
    expect(hint(el)).toBeNull()
    expect(said).toEqual([])
  })
})

describe('vio-product-detail — what takes the hint away, and what it tells', () => {
  it('a touch takes it away; taken away unread it comes back after the pause — three times at most, then the ask is over', async () => {
    phone()
    const el = await open()
    await sight(el)
    for (let n = 1; n <= HINT_TRIES; n++) {
      await pass(el, CART_HINT_REST_MS)
      expect(hint(el), `showing ${n}`).not.toBeNull()
      await pass(el, HINT_SEEN_MS - 300)
      await touchAway(el)
      expect(hint(el), `taken away ${n}`).toBeNull()
      expect(el.cartHint).toBe(n < HINT_TRIES)
    }
    expect(said).toEqual(['shown', 'dismissed', 'shown', 'dismissed', 'shown', 'dismissed'])
    await pass(el, CART_HINT_REST_MS + HINT_MS)
    expect(hint(el)).toBeNull()
    expect(said).toHaveLength(6)
  })

  it('a touch after it was read takes it away for good: nothing is «dismissed»', async () => {
    phone()
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS + HINT_SEEN_MS)
    await touchAway(el)
    expect(hint(el)).toBeNull()
    expect(el.cartHint).toBe(false)
    expect(said).toEqual(['shown', 'read'])
  })

  it('the shopper presses «Legg i handlekurv» while it shows: the product is added as always, and the hint says «added»', async () => {
    phone()
    const el = await open()
    const added = vi.fn()
    document.addEventListener('vio:added-to-cart', added)
    await sight(el)
    await pass(el, CART_HINT_REST_MS + 300)
    expect(hint(el)).not.toBeNull()
    // A real press: the finger goes down on the button (the drawing takes no touch), then the click.
    touch(add(el))
    await pass(el, 0)
    expect(hint(el)).toBeNull()
    add(el).click()
    touch(add(el), 'pointerup')
    await pass(el, 0)
    document.removeEventListener('vio:added-to-cart', added)
    expect(Vio.cart.addProduct).toHaveBeenCalledTimes(1)
    expect(added).toHaveBeenCalledTimes(1)
    expect(el.open).toBe(false)
    expect(said).toEqual(['shown', 'dismissed', 'added'])
    expect(el.cartHint).toBe(false)
  })

  it('…also without a press before the click (a keyboard, a script): «added», and never «dismissed»', async () => {
    phone()
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS + 300)
    add(el).click()
    await pass(el, 0)
    expect(said).toEqual(['shown', 'added'])
    expect(el.cartHint).toBe(false)
    expect(hint(el)).toBeNull()
  })

  it('an add when no hint showed says nothing', async () => {
    phone()
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS - 300)
    touch(add(el))
    add(el).click()
    await pass(el, 0)
    expect(Vio.cart.addProduct).toHaveBeenCalledTimes(1)
    expect(said).toEqual([])
  })

  it('the page that asked can take the ask back while it shows (`cartHint = false`): it goes, «dismissed»', async () => {
    phone()
    const el = await open()
    await sight(el)
    await pass(el, CART_HINT_REST_MS + 200)
    expect(hint(el)).not.toBeNull()
    el.cartHint = false
    await pass(el, 0)
    expect(hint(el)).toBeNull()
    expect(said).toEqual(['shown', 'dismissed'])
    await pass(el, CART_HINT_REST_MS + HINT_MS)
    expect(hint(el)).toBeNull()
  })

  it('`vio:cart-hint` bubbles out of the element with the product it was about', async () => {
    phone()
    const el = await open()
    const heard: Array<{ from: EventTarget | undefined; detail: unknown }> = []
    const on = (e: Event) => heard.push({ from: e.composedPath()[0], detail: (e as CustomEvent).detail })
    document.addEventListener('vio:cart-hint', on)
    await sight(el)
    await pass(el, CART_HINT_REST_MS)
    document.removeEventListener('vio:cart-hint', on)
    expect(heard).toEqual([{ from: el, detail: { state: 'shown', productId: 9, sponsorId: 4 } }])
  })
})
