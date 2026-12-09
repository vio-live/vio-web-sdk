/**
 * The page's scroll, held while something of Vio covers it: a sheet (the
 * product page, the cart, the checkout) or a reel that covers the screen.
 * Shared and counted, so they can open over one another and close in any
 * order: the page scrolls again when the last one is gone, where it was.
 */

let locks = 0
let saved: { scrollY: number; body: Partial<Record<LockedProperty, string>> } | null = null
const LOCKED = ['position', 'top', 'left', 'right', 'width', 'overflow'] as const
type LockedProperty = (typeof LOCKED)[number]

export function lockPageScroll(): void {
  if (typeof document === 'undefined') return
  locks += 1
  if (locks > 1) return
  const body = document.body
  const scrollY = window.scrollY || document.documentElement.scrollTop || 0
  saved = { scrollY, body: {} }
  for (const p of LOCKED) saved.body[p] = body.style[p]
  body.style.position = 'fixed'
  body.style.top = `-${scrollY}px`
  body.style.left = '0'
  body.style.right = '0'
  body.style.width = '100%'
  body.style.overflow = 'hidden'
}

export function unlockPageScroll(): void {
  if (typeof document === 'undefined' || locks === 0) return
  locks -= 1
  if (locks > 0 || !saved) return
  const { scrollY, body } = saved
  saved = null
  for (const p of LOCKED) document.body.style[p] = body[p] ?? ''
  // Back to the same place, instantly — a page with `scroll-behavior: smooth`
  // would otherwise glide there from the top.
  const root = document.documentElement
  const behavior = root.style.scrollBehavior
  root.style.scrollBehavior = 'auto'
  window.scrollTo(0, scrollY)
  root.style.scrollBehavior = behavior
}

/** Tests only: how many hold the lock. */
export function pageScrollLocks(): number {
  return locks
}
