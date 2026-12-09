// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

/**
 * `<vio-reel>` on demand (lazy-reel.ts): a page without a reel never loads its
 * code; one that gets a reel later loads it then. One story, in order — the
 * registry of a page cannot forget a tag.
 */

let asked = 0
vi.doMock('./components/vio-reel.js', async (importOriginal) => {
  asked += 1
  return await importOriginal()
})

const turns = async (n = 5) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0))
}

describe('the reel only where a page has one', () => {
  let ui: typeof import('./index.js')

  it('a page without a reel: ./ui defines the cards, and the reel\'s code is not even asked for', async () => {
    document.body.innerHTML = '<vio-product product-id="1"></vio-product><div id="article"></div>'
    ui = await import('./index.js')
    await turns()
    expect(customElements.get('vio-product')).toBeTruthy()
    expect(customElements.get('vio-product-carousel')).toBeTruthy()
    expect(customElements.get('vio-reel')).toBeUndefined()
    // Other things coming into the page do not bring it either.
    document.getElementById('article')!.innerHTML = '<p>Tekst</p><vio-product-carousel></vio-product-carousel>'
    await turns()
    expect(customElements.get('vio-reel')).toBeUndefined()
    expect(asked).toBe(0)
  })

  it('a reel that comes into the page later is loaded then, and keeps what was set on it while it waited', async () => {
    const wrapper = document.createElement('section')
    const reel = document.createElement('vio-reel') as HTMLElement & { currency?: string; cueLabel?: string }
    reel.setAttribute('cue-label', 'Nå i videoen')
    reel.currency = 'SEK'
    wrapper.appendChild(reel)
    // Inside something else, as a framework adds it.
    document.getElementById('article')!.appendChild(wrapper)
    await vi.waitFor(() => expect(customElements.get('vio-reel')).toBeTruthy())
    expect(asked).toBe(1)
    await turns()
    expect(reel).toBeInstanceOf(customElements.get('vio-reel')!)
    expect(reel.currency).toBe('SEK')
    expect(reel.cueLabel).toBe('Nå i videoen')
  })

  it('loadVioReel() gives the same class, without loading it twice', async () => {
    const reel = await ui.loadVioReel()
    expect(reel).toBe(customElements.get('vio-reel'))
    expect(asked).toBe(1)
  })
})
