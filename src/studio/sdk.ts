/**
 * What the studio needs to know of the Vio SDK on the page — without
 * importing it. The editor is its own bundle: pulling `Vio` in would drag the
 * cart, the checkout and the analytics into every CMS that mounts the editor.
 *
 * `Vio` is one instance per page, anchored on `globalThis` (core/client.ts:
 * "Cross-bundle singleton"). Reading it from there gives the configuration
 * `Vio.init()` resolved (`apiBase` comes from `environment` there), whichever
 * bundle called it.
 */

interface FacadeLike {
  isInitialized?: boolean
  config?: { apiBase?: unknown; environment?: unknown }
}

export interface PageSdk {
  /** REST base `Vio.init()` resolved, e.g. `https://api.vio.live`. */
  apiBase: string
}

/** The initialised SDK of this page, or null when `Vio.init()` has not run (or no SDK is loaded). */
export function pageSdk(): PageSdk | null {
  try {
    const facade = (globalThis as { __VIO_FACADE__?: FacadeLike }).__VIO_FACADE__
    if (!facade || facade.isInitialized !== true) return null
    const apiBase = facade.config?.apiBase
    return typeof apiBase === 'string' && apiBase ? { apiBase } : null
  } catch {
    return null
  }
}
