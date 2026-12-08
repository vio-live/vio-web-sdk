/**
 * The studio's custom elements and their registration.
 *
 * Registration is a FUNCTION CALL, like `registerVioElements()` of the reader
 * UI (src/ui/elements.ts explains why): a called value survives a consumer's
 * tree-shaking wherever the classes end up chunked. The studio entry
 * (./index.ts) calls it on import.
 */

import { VioReelEditor } from './components/vio-reel-editor.js'
import { VioReelStudio } from './components/vio-reel-studio.js'

export { VioReelEditor, VioReelStudio }

/**
 * Register `<vio-reel-editor>` and `<vio-reel-studio>`. Idempotent (a tag
 * already defined is left alone) and SSR-safe (a no-op without
 * `customElements`).
 */
export function registerVioStudio(): void {
  if (
    typeof customElements === 'undefined' ||
    typeof customElements.get !== 'function' ||
    typeof customElements.define !== 'function'
  )
    return
  const defs: Array<[string, CustomElementConstructor]> = [
    ['vio-reel-editor', VioReelEditor],
    ['vio-reel-studio', VioReelStudio],
  ]
  for (const [tag, ctor] of defs) {
    if (!customElements.get(tag)) customElements.define(tag, ctor)
  }
}
