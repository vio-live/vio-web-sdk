// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

describe('@vio-live/web-sdk/reel', () => {
  it('importing it defines <vio-reel> at once, with the rest of the UI', async () => {
    expect(customElements.get('vio-reel')).toBeUndefined()
    const entry = await import('./index.js')
    // No wait: the reel is part of what the page loaded.
    expect(customElements.get('vio-reel')).toBe(entry.VioReel)
    expect(customElements.get('vio-product')).toBeTruthy()
    const ui = await import('../ui/index.js')
    expect(await ui.loadVioReel()).toBe(entry.VioReel)
  })
})
