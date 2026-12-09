/**
 * Vio reel for React — `<VioReel>`.
 *
 *   import { VioReel } from '@vio-live/web-sdk/react/reel'
 *
 * Its own entry, so a React app without a reel does not carry the reel's
 * code: `@vio-live/web-sdk/react` has every other component. Importing this
 * one defines `<vio-reel>` at once (and registers the UI, as
 * `@vio-live/web-sdk/ui` does).
 */

import * as React from 'react'
import { createComponent } from '@lit/react'
// Not the `../ui/index.js` entry itself: see ../reel/index.ts.
import { registerVioElements } from '../ui/elements.js'
import { defineVioReel } from '../ui/lazy-reel.js'
import { VioReel as VioReelEl } from '../ui/components/vio-reel.js'

// The wrapper needs the class itself, so this entry defines it at once — the
// reel first: the UI then finds it defined and asks for nothing.
defineVioReel(VioReelEl)
registerVioElements()

/** `<vio-reel experience-id>`: a managed shoppable-video experience (ADR-0042). `experience` is a property: pass the JSON for a preview. */
export const VioReel = createComponent({
  react: React,
  tagName: 'vio-reel',
  elementClass: VioReelEl,
  events: {
    onProductClick: 'vio:product-click',
    onReelExpanded: 'vio:reel-expanded',
  },
})

// Not just a re-export — the import itself injects the default design tokens on `:root` (see tokens.ts).
export { VioTokens, applyVioTheme, type VioThemeOverrides } from '../ui/tokens.js'
