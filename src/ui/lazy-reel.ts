/**
 * `<vio-reel>` on demand.
 *
 * The reel — its player, its feed, the purchase it brings — is code only a
 * page with a reel needs. So `./ui` does not carry it: it is downloaded when a
 * `<vio-reel>` is in the document, or comes into it later, and a page without
 * one never asks for it.
 *
 * Three ways in, one class:
 *
 * - the tag alone: `./ui` sees it (now or when it is added) and loads the reel;
 * - `import '@vio-live/web-sdk/reel'` (or `/react/reel`): the reel is part of
 *   what the page loads, defined at once — no second request. What a page
 *   that knows it shows a reel should do;
 * - `loadVioReel()`: load it now. For a reel the document cannot see — one
 *   created inside a shadow root — or to have it ready before it is placed.
 *
 * A `<vio-reel>` that waits loses nothing: what was set on it before its code
 * arrived (its `experience`, its attributes) is applied when it is defined.
 */

export type ReelClass = CustomElementConstructor

const TAG = 'vio-reel'

interface ReelState {
  loader: (() => Promise<ReelClass>) | null
  loading: Promise<ReelClass> | null
  observer: MutationObserver | null
}

// One state for every copy of this module a page may load (the Vio client is shared the same way).
function state(): ReelState {
  const g = globalThis as { __VIO_LAZY_REEL__?: ReelState }
  if (!g.__VIO_LAZY_REEL__) g.__VIO_LAZY_REEL__ = { loader: null, loading: null, observer: null }
  return g.__VIO_LAZY_REEL__
}

function hasRegistry(): boolean {
  return typeof customElements !== 'undefined' && typeof customElements.get === 'function' && typeof customElements.define === 'function'
}

function stopWatching(): void {
  const s = state()
  s.observer?.disconnect()
  s.observer = null
}

/** Define `<vio-reel>` now with its class (skipped when it is defined already). */
export function defineVioReel(reel: ReelClass): void {
  if (!hasRegistry()) return
  stopWatching()
  if (!customElements.get(TAG)) customElements.define(TAG, reel)
}

/** Load `<vio-reel>` now (once) and define it; resolves with its class. */
export function loadVioReel(): Promise<ReelClass> {
  const s = state()
  if (hasRegistry()) {
    const defined = customElements.get(TAG)
    if (defined) return Promise.resolve(defined)
  }
  if (s.loading) return s.loading
  const loader = s.loader
  if (!loader || !hasRegistry()) return Promise.reject(new Error('[Vio] the UI is not registered (import @vio-live/web-sdk/ui)'))
  stopWatching()
  s.loading = loader().then(
    (reel) => {
      defineVioReel(reel)
      return reel
    },
    (err) => {
      // A failed download (offline, a deploy in between) is tried again on the next need.
      s.loading = null
      if (typeof console !== 'undefined') console.warn('[Vio] loading the reel failed:', err)
      watch()
      throw err
    },
  )
  return s.loading
}

function holds(node: Node): boolean {
  if (node.nodeType !== 1) return false
  const el = node as Element
  return el.localName === TAG || (typeof el.querySelector === 'function' && !!el.querySelector(TAG))
}

/** Wait for a `<vio-reel>` to come into the document; then load it. */
function watch(): void {
  const s = state()
  if (s.observer || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return
  s.observer = new MutationObserver((records) => {
    for (const r of records) {
      for (let i = 0; i < r.addedNodes.length; i++) {
        if (holds(r.addedNodes[i]!)) {
          void loadVioReel().catch(() => undefined)
          return
        }
      }
    }
  })
  s.observer.observe(document.documentElement, { childList: true, subtree: true })
}

/**
 * Register `<vio-reel>` on demand: loaded at once when the document has one,
 * otherwise when one is added. Nothing is downloaded on a page without a reel.
 */
export function registerReelLazily(loader: () => Promise<ReelClass>): void {
  if (!hasRegistry()) return
  const s = state()
  if (!s.loader) s.loader = loader
  if (customElements.get(TAG) || s.loading) return
  if (typeof document === 'undefined') return
  try {
    if (document.querySelector(TAG)) void loadVioReel().catch(() => undefined)
    else watch()
  } catch {
    // Without the watch the reel still comes with `loadVioReel()` or the `/reel` entry.
  }
}

/** Tests only. */
export function resetLazyReel(): void {
  stopWatching()
  delete (globalThis as { __VIO_LAZY_REEL__?: ReelState }).__VIO_LAZY_REEL__
}
