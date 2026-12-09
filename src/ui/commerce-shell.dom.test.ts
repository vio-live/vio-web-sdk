// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vio } from '../core/client.js'
import { SHELL_ATTR, ensureCommerceShell, openCommerceCart, resetCommerceShell } from './commerce-shell.js'

/**
 * The product page, the cart and the checkout mounted by the SDK itself
 * (commerce-shell.ts): what the page has is the page's; only what is missing
 * is added, and only the checkout the shell added is opened by it.
 */

const added = () => Array.from(document.querySelectorAll(`[${SHELL_ATTR}]`)).map((el) => el.localName)

beforeEach(() => {
  document.body.innerHTML = ''
})
afterEach(() => {
  resetCommerceShell()
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the commerce shell', () => {
  it('a page with none of the three gets them once, in the body', () => {
    const shell = ensureCommerceShell()!
    expect(added()).toEqual(['vio-product-detail', 'vio-cart', 'vio-checkout'])
    expect(shell.cart.parentElement).toBe(document.body)
    ensureCommerceShell()
    expect(added()).toHaveLength(3)
  })

  it('what the page has is the page\'s: only the missing ones are added', () => {
    document.body.innerHTML = '<vio-product-detail id="own-detail"></vio-product-detail><vio-cart id="own-cart"></vio-cart>'
    const shell = ensureCommerceShell()!
    expect(shell.detail.id).toBe('own-detail')
    expect(shell.cart.id).toBe('own-cart')
    expect(added()).toEqual(['vio-checkout'])
  })

  it('a host that keeps its elements inside its own component is seen too', () => {
    const host = document.createElement('div')
    host.attachShadow({ mode: 'open' }).innerHTML = '<vio-product-detail></vio-product-detail><vio-cart></vio-cart><vio-checkout></vio-checkout>'
    document.body.appendChild(host)
    ensureCommerceShell()
    expect(added()).toEqual([])
  })

  it('the reel\'s look carries over to what the shell added, never to the page\'s own elements', () => {
    document.body.innerHTML = '<vio-cart id="own-cart"></vio-cart>'
    const shell = ensureCommerceShell([['--vio-color-accent', '#ff0066']])!
    expect(shell.checkout.style.getPropertyValue('--vio-color-accent')).toBe('#ff0066')
    expect(shell.cart.style.getPropertyValue('--vio-color-accent')).toBe('')
  })

  it('«Til kassen» opens the checkout the shell added: the cart closes, the brand\'s checkout opens with the method asked', () => {
    vi.useFakeTimers()
    const open = vi.spyOn(Vio.checkout, 'open').mockReturnValue({} as never)
    const select = vi.spyOn(Vio.checkout, 'selectPaymentMethod').mockImplementation(() => {})
    const shell = ensureCommerceShell()!
    const close = vi.fn()
    const show = vi.fn()
    shell.cart.close = close
    shell.checkout.show = show
    document.dispatchEvent(new CustomEvent('vio:checkout-open', { detail: { sponsorId: 1338, paymentMethod: 'vipps', express: true } }))
    expect(close).toHaveBeenCalled()
    expect(open).toHaveBeenCalledWith(1338)
    expect(select).toHaveBeenCalledWith('vipps')
    expect(shell.checkout.express).toBe(true)
    expect(show).not.toHaveBeenCalled()
    vi.advanceTimersByTime(200)
    expect(show).toHaveBeenCalledTimes(1)
  })

  it('a host with its own checkout opens it its own way: the shell does not answer', () => {
    document.body.innerHTML = '<vio-checkout id="own"></vio-checkout>'
    const open = vi.spyOn(Vio.checkout, 'open').mockReturnValue({} as never)
    ensureCommerceShell()
    document.dispatchEvent(new CustomEvent('vio:checkout-open', { detail: { sponsorId: 1338 } }))
    expect(open).not.toHaveBeenCalled()
  })

  it('a checkout that cannot open is said in the console and nothing is shown', () => {
    vi.useFakeTimers()
    vi.spyOn(Vio.checkout, 'open').mockImplementation(() => {
      throw new Error('empty cart')
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const shell = ensureCommerceShell()!
    const show = vi.fn()
    shell.checkout.show = show
    document.dispatchEvent(new CustomEvent('vio:checkout-open', { detail: { sponsorId: 1338 } }))
    vi.advanceTimersByTime(500)
    expect(show).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalled()
  })

  describe('a host that mounts its own elements after the shell did', () => {
    /** MutationObserver callbacks are microtasks. */
    const seen = () => new Promise((resolve) => setTimeout(resolve, 0))

    it('the shell steps back: what it added of that kind goes, the rest stays', async () => {
      ensureCommerceShell()
      expect(added()).toHaveLength(3)
      const host = document.createElement('div')
      host.innerHTML = '<vio-product-detail id="own-detail"></vio-product-detail><vio-cart id="own-cart"></vio-cart>'
      document.body.appendChild(host)
      await seen()
      expect(added()).toEqual(['vio-checkout'])
      expect(document.querySelectorAll('vio-product-detail')).toHaveLength(1)
      expect(document.querySelectorAll('vio-cart')).toHaveLength(1)
      // …and from then on the page's are the ones used.
      const shell = ensureCommerceShell()!
      expect(shell.detail.id).toBe('own-detail')
      expect(shell.cart.id).toBe('own-cart')
      expect(added()).toEqual(['vio-checkout'])
    })

    it('with all three the page\'s, nothing of the shell is left and it stops watching', async () => {
      ensureCommerceShell()
      const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
      document.body.insertAdjacentHTML('beforeend', '<vio-product-detail></vio-product-detail><vio-cart></vio-cart><vio-checkout></vio-checkout>')
      await seen()
      expect(added()).toEqual([])
      expect(disconnect).toHaveBeenCalled()
    })

    it('one the reader has open is not taken from under them: it goes at the next need, once closed', async () => {
      const shell = ensureCommerceShell()!
      ;(shell.cart as HTMLElement & { open?: boolean }).open = true
      document.body.insertAdjacentHTML('beforeend', '<vio-cart id="own-cart"></vio-cart>')
      await seen()
      expect(document.querySelectorAll('vio-cart')).toHaveLength(2)
      expect(ensureCommerceShell()!.cart.id).toBe('own-cart') // the page's is the one opened from now on
      ;(shell.cart as HTMLElement & { open?: boolean }).open = false
      ensureCommerceShell()
      expect(document.querySelectorAll('vio-cart')).toHaveLength(1)
      expect(document.querySelector('vio-cart')!.id).toBe('own-cart')
    })

    it('a host inside its own shadow root is found at the next need', () => {
      ensureCommerceShell()
      const host = document.createElement('div')
      host.attachShadow({ mode: 'open' }).innerHTML = '<vio-product-detail></vio-product-detail><vio-cart></vio-cart><vio-checkout></vio-checkout>'
      document.body.appendChild(host)
      ensureCommerceShell()
      expect(added()).toEqual([])
    })

    it('what the shell adds itself, and anything else added to the page, changes nothing', async () => {
      ensureCommerceShell()
      document.body.insertAdjacentHTML('beforeend', '<section><p>An article</p><vio-product></vio-product></section>')
      await seen()
      expect(added()).toEqual(['vio-product-detail', 'vio-cart', 'vio-checkout'])
    })
  })

  it('opening the cart adds the shell when the page has none, and shows the cart', () => {
    const show = vi.fn()
    document.body.innerHTML = '<vio-cart id="own-cart"></vio-cart>'
    ;(document.getElementById('own-cart') as HTMLElement & { show: () => void }).show = show
    openCommerceCart()
    expect(show).toHaveBeenCalledTimes(1)
    expect(added()).toEqual(['vio-product-detail', 'vio-checkout'])
  })
})
