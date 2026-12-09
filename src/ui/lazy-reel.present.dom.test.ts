// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

describe('the reel on a page that has one', () => {
  it('a <vio-reel> already in the document is loaded as soon as ./ui is', async () => {
    document.body.innerHTML = '<article><vio-reel vio-slot="article-1-reel"></vio-reel></article>'
    expect(customElements.get('vio-reel')).toBeUndefined()
    await import('./index.js')
    await vi.waitFor(() => expect(customElements.get('vio-reel')).toBeTruthy())
    expect(document.querySelector('vio-reel')).toBeInstanceOf(customElements.get('vio-reel')!)
  })
})
