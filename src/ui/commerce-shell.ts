/**
 * The product page, the cart and the checkout, mounted by the SDK itself.
 *
 * A page that places one `<vio-reel>` gets the whole purchase with it, as it
 * gets the checkout: a product card opens the product page, the reel's cart
 * button opens the cart, «Til kassen» opens the checkout. Nothing else to
 * place and nothing to wire.
 *
 * The rule: what the page already has is the page's. The shell only adds the
 * elements that are missing (to `document.body`, marked `data-vio-shell`) and
 * only opens the checkout it added itself — a host with its own
 * `<vio-checkout>` opens it its own way. It is made at the first need (a
 * product card, the cart button), never before, so a host that mounts its own
 * elements a moment after the reel is not doubled.
 *
 * And a host that mounts them later still is not doubled either: the shell
 * steps back. What it added of a kind the page now has is taken away (two
 * product pages would both answer one click) — unless the reader has it open
 * right then; that one goes once it is closed.
 */

import { Vio } from '../core/client.js'
import type { PaymentMethod } from '../core/checkout/types.js'

const TAGS = ['vio-product-detail', 'vio-cart', 'vio-checkout'] as const
type ShellTag = (typeof TAGS)[number]

/** On the elements the shell added (the page's own never carry it). */
export const SHELL_ATTR = 'data-vio-shell'

export interface CommerceShell {
  detail: HTMLElement
  cart: HTMLElement & { show?: () => void; close?: () => void }
  checkout: HTMLElement & { show?: () => void; express?: boolean }
}

interface ShellState {
  onCheckoutOpen: ((e: Event) => void) | null
  /** Watches for the page's own elements while the shell has any of its own. */
  watcher?: MutationObserver | null
}

function state(): ShellState {
  const g = globalThis as { __VIO_COMMERCE_SHELL__?: ShellState }
  if (!g.__VIO_COMMERCE_SHELL__) g.__VIO_COMMERCE_SHELL__ = { onCheckoutOpen: null, watcher: null }
  return g.__VIO_COMMERCE_SHELL__
}

/** The page's own `tag`: the shell's never count. */
const ownSelector = (tag: ShellTag): string => `${tag}:not([${SHELL_ATTR}])`
const ANY_OWN = TAGS.map(ownSelector).join(',')

/** The page's own first `tag` — in the document, or inside an open shadow root (a host that keeps its elements in its own component). */
function find(tag: ShellTag): HTMLElement | null {
  const selector = ownSelector(tag)
  const direct = document.querySelector<HTMLElement>(selector)
  if (direct) return direct
  const within = (root: ParentNode, depth: number): HTMLElement | null => {
    if (depth > 4) return null
    for (const el of Array.from(root.querySelectorAll('*'))) {
      const shadow = (el as Element).shadowRoot
      if (!shadow) continue
      const hit = shadow.querySelector<HTMLElement>(selector) ?? within(shadow, depth + 1)
      if (hit) return hit
    }
    return null
  }
  return within(document, 0)
}

/**
 * The page's product page, cart and checkout — adding the ones it does not
 * have. `theme`: `--vio-*` tokens for the elements the shell added (the
 * reel's own look carries over to them). Null outside a browser.
 */
export function ensureCommerceShell(theme: Iterable<readonly [string, string]> = []): CommerceShell | null {
  try {
    if (typeof document === 'undefined' || !document.body) return null
    const els = {} as Record<ShellTag, HTMLElement>
    for (const tag of TAGS) {
      const pages = find(tag)
      let mine = document.querySelector<HTMLElement>(`${tag}[${SHELL_ATTR}]`)
      // The page brought its own since: the shell's goes (unless the reader has it open).
      if (pages && mine && stepBack(mine)) mine = null
      let el = pages ?? mine
      if (!el) {
        el = document.createElement(tag)
        el.setAttribute(SHELL_ATTR, '')
        document.body.appendChild(el)
      }
      els[tag] = el
    }
    watchForThePagesOwn()
    const tokens = Array.from(theme)
    for (const el of Object.values(els)) {
      if (!el.hasAttribute(SHELL_ATTR)) continue
      for (const [name, value] of tokens) el.style.setProperty(name, value)
    }
    if (els['vio-checkout'].hasAttribute(SHELL_ATTR)) wireCheckout()
    return { detail: els['vio-product-detail'], cart: els['vio-cart'], checkout: els['vio-checkout'] }
  } catch {
    return null
  }
}

/**
 * «Til kassen» (the cart, the product page) asks for the checkout with
 * `vio:checkout-open`; a host answers it by opening its `<vio-checkout>`. For
 * the checkout the shell added, the shell is that host.
 */
function wireCheckout(): void {
  const s = state()
  if (s.onCheckoutOpen || typeof document === 'undefined') return
  s.onCheckoutOpen = (e: Event) => {
    const checkout = document.querySelector<CommerceShell['checkout']>(`vio-checkout[${SHELL_ATTR}]`)
    if (!checkout) return
    const detail = ((e as CustomEvent).detail ?? {}) as { sponsorId?: number | string; paymentMethod?: string; express?: boolean }
    // The cart in use: the page's, else the one the shell added.
    const cart = (find('vio-cart') ?? document.querySelector(`vio-cart[${SHELL_ATTR}]`)) as CommerceShell['cart'] | null
    try {
      cart?.close?.()
    } catch {
      /* the cart decides */
    }
    try {
      Vio.checkout.open(Number(detail.sponsorId))
      if (detail.paymentMethod) Vio.checkout.selectPaymentMethod(detail.paymentMethod as PaymentMethod)
    } catch (err) {
      if (typeof console !== 'undefined') console.warn('[Vio] the checkout could not be opened:', err)
      return
    }
    checkout.express = detail.express === true
    // The cart finishes leaving before the checkout comes in.
    setTimeout(() => checkout.show?.(), 200)
  }
  document.addEventListener('vio:checkout-open', s.onCheckoutOpen)
}

/** Takes away an element the shell added. Not one the reader has open: false, and it stays for now. */
function stepBack(el: HTMLElement): boolean {
  if ((el as HTMLElement & { open?: boolean }).open === true) return false
  el.remove()
  return true
}

/** What the shell added of a kind the page has itself now, taken away. */
function stepBackWhereThePageHasItsOwn(): void {
  for (const tag of TAGS) {
    const mine = document.querySelector<HTMLElement>(`${tag}[${SHELL_ATTR}]`)
    if (mine && document.querySelector(ownSelector(tag))) stepBack(mine)
  }
  if (!document.querySelector(`[${SHELL_ATTR}]`)) stopWatching()
}

/**
 * While the shell has elements of its own, a host may still mount its own
 * (a component that renders once its own setup is done): the moment one
 * appears, the shell's of that kind goes. Elements inside a host's shadow
 * root are not seen here; `ensureCommerceShell` finds those at the next need.
 */
function watchForThePagesOwn(): void {
  const s = state()
  if (s.watcher || typeof MutationObserver === 'undefined') return
  if (!document.querySelector(`[${SHELL_ATTR}]`)) return
  s.watcher = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (node.nodeType !== 1) continue
        const el = node as Element
        if (el.matches(ANY_OWN) || el.querySelector(ANY_OWN)) {
          stepBackWhereThePageHasItsOwn()
          return
        }
      }
    }
  })
  s.watcher.observe(document.documentElement, { childList: true, subtree: true })
}

function stopWatching(): void {
  const s = state()
  s.watcher?.disconnect()
  s.watcher = null
}

/** Open the page's cart (adding the shell if the page has none). */
export function openCommerceCart(theme: Iterable<readonly [string, string]> = []): void {
  try {
    ensureCommerceShell(theme)?.cart.show?.()
  } catch {
    /* the cart decides */
  }
}

/** Tests only: what the shell added goes, and its listener with it. */
export function resetCommerceShell(): void {
  const s = state()
  if (s.onCheckoutOpen && typeof document !== 'undefined') document.removeEventListener('vio:checkout-open', s.onCheckoutOpen)
  s.onCheckoutOpen = null
  stopWatching()
  if (typeof document !== 'undefined') for (const el of Array.from(document.querySelectorAll(`[${SHELL_ATTR}]`))) el.remove()
}
