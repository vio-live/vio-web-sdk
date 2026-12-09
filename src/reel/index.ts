/**
 * Vio reel — `<vio-reel>` as part of what the page loads.
 *
 *   import '@vio-live/web-sdk/reel'
 *
 * Registers the UI (as `@vio-live/web-sdk/ui` does: the cards at once, the
 * product page, the cart and the checkout a moment later) and defines
 * `<vio-reel>` at once, with no second request. For a page that shows a reel.
 *
 * A page that imports only `@vio-live/web-sdk/ui` gets the reel too, when a
 * `<vio-reel>` is in the document — downloaded then. A page without a reel
 * never downloads it. See src/ui/lazy-reel.ts.
 */

// NOT `import '../ui/index.js'`: an entry imported by another entry is moved
// to a shared chunk, and its registration call with it — out of the file
// package.json `sideEffects` names, where a host's bundler may drop it. Each
// entry makes its own calls (see ../ui/elements).
import { registerVioElements } from '../ui/elements.js'
import { defineVioReel } from '../ui/lazy-reel.js'
import { VioReel } from '../ui/components/vio-reel.js'

/** Define `<vio-reel>` now, and register the rest of the UI. Idempotent; called on import. */
export function registerVioReel(): void {
  // The reel first: the UI then finds it defined and asks for nothing.
  defineVioReel(VioReel)
  registerVioElements()
}

// This call is what pins the registration into this entry.
registerVioReel()

export { VioReel }
// Not just a re-export — the import itself injects the default design tokens on `:root` (see tokens.ts).
export { VioTokens, applyVioTheme, type VioThemeOverrides } from '../ui/tokens.js'
export type { ReelExpandedDetail } from '../ui/components/vio-reel.js'
