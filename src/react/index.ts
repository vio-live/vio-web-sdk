/**
 * Vio React adapter — typed React wrappers for the `<vio-*>` web components.
 *
 * Built on `@lit/react`'s `createComponent`, which gives each wrapper:
 *   - typed props derived from the element's reactive properties, and
 *   - typed event props (the `vio:*` CustomEvents below) as `onX` callbacks.
 *
 * Importing this entry also REGISTERS the custom elements (via the
 * `registerVioElements()` call below), so you do NOT need a separate
 * `import '@vio-live/web-sdk/ui'` when you use these.
 *
 * React 18+ is an (optional) peer dependency — only required if you import this
 * entry. `@lit/react` is bundled in, so consumers install nothing extra.
 *
 *   import { Vio } from '@vio-live/web-sdk'
 *   import { VioProductCarousel } from '@vio-live/web-sdk/react'
 *   Vio.init({ apiKey, apiBase, graphqlBase, stripePublishableKey })
 *   <VioProductCarousel onProductAdd={(e) => console.log(e.detail)} />
 *
 * Slots (ADR-0027): the element property is `vioSlot` (attribute `vio-slot`),
 * so in React it is `<VioProductCarousel vioSlot="hero" />`. `@lit/react`
 * passes every reactive property of the element class through as a prop and
 * sets it on the element after mount — the elements re-register the slot from
 * `updated()`, so the late set is fine. `slot` itself is React's/HTML's own
 * attribute (shadow DOM slotting) — do not use it for this.
 * Typed in `index.props.test.ts` (compile-time, checked by `npm run typecheck`).
 */

import * as React from 'react'
import { createComponent } from '@lit/react'
import {
  registerVioElements,
  VioProduct as VioProductEl,
  VioProductCarousel as VioProductCarouselEl,
  VioReel as VioReelEl,
  VioPromotionBanner as VioPromotionBannerEl,
} from '../ui/elements.js'
// The wrappers need the classes themselves, so this entry defines all of them at once.
import {
  VioProductDetail as VioProductDetailEl,
  VioCart as VioCartEl,
  VioCheckout as VioCheckoutEl,
} from '../ui/heavy-elements.js'
// Not just for the re-export below — the import itself injects the default
// design tokens as CSS custom properties on `:root` (see tokens.ts). Without
// it, `elements.js` alone never pulls tokens.ts in, so this entry (the one
// the Vev bundle actually goes through) never ran that injection.
import '../ui/tokens.js'

// Register the underlying custom elements when this entry is imported — all of them, now.
registerVioElements({ VioProductDetail: VioProductDetailEl, VioCart: VioCartEl, VioCheckout: VioCheckoutEl })

export const VioProduct = createComponent({
  react: React,
  tagName: 'vio-product',
  elementClass: VioProductEl,
  events: {
    onProductClick: 'vio:product-click',
    onProductAdd: 'vio:product-add',
    onCtaClick: 'vio:cta-click',
  },
})

/** The brand's live promotion as a campaign header (`<vio-promotion-banner>`, ADR-0045). */
export const VioPromotionBanner = createComponent({
  react: React,
  tagName: 'vio-promotion-banner',
  elementClass: VioPromotionBannerEl,
  events: {},
})

export const VioProductCarousel = createComponent({
  react: React,
  tagName: 'vio-product-carousel',
  elementClass: VioProductCarouselEl,
  events: {},
})

export const VioProductDetail = createComponent({
  react: React,
  tagName: 'vio-product-detail',
  elementClass: VioProductDetailEl,
  events: {
    onAddedToCart: 'vio:added-to-cart',
    onCheckoutOpen: 'vio:checkout-open',
    onLayoutApplied: 'vio:detail-layout-applied',
    onCtaClick: 'vio:cta-click',
  },
})

export const VioCart = createComponent({
  react: React,
  tagName: 'vio-cart',
  elementClass: VioCartEl,
  events: {
    onPaymentSuccess: 'vio:payment-success',
    onCheckoutOpen: 'vio:checkout-open',
    onCtaClick: 'vio:cta-click',
  },
})

export const VioCheckout = createComponent({
  react: React,
  tagName: 'vio-checkout',
  elementClass: VioCheckoutEl,
  events: {
    onPaymentSuccess: 'vio:payment-success',
    onCtaClick: 'vio:cta-click',
  },
})

/** `<vio-reel experience-id>`: a managed shoppable-video experience (ADR-0042). `experience` is a property: pass the JSON for a preview. */
export const VioReel = createComponent({
  react: React,
  tagName: 'vio-reel',
  elementClass: VioReelEl,
  events: {
    onProductClick: 'vio:product-click',
  },
})

export { VioTokens, applyVioTheme, type VioThemeOverrides } from '../ui/tokens.js'
