// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

describe('a reel the document cannot see', () => {
  it('one created inside a shadow root is loaded by name: loadVioReel()', async () => {
    const ui = await import('./index.js')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const inside = host.attachShadow({ mode: 'open' })
    inside.innerHTML = '<vio-reel></vio-reel>'
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    expect(customElements.get('vio-reel')).toBeUndefined()
    const reel = await ui.loadVioReel()
    expect(customElements.get('vio-reel')).toBe(reel)
    expect(inside.querySelector('vio-reel')).toBeInstanceOf(reel)
  })
})
