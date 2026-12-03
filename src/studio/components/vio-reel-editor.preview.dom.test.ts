// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vio } from '../../core/client.js'
import { Configuration } from '../../core/configuration.js'
import { registerVioStudio } from '../elements.js'
import { FakeBackend } from '../test-backend.js'
import type { VioReelEditor } from './vio-reel-editor.js'

/**
 * The preview on a page that has NOT registered `<vio-reel>` (a CMS that only
 * mounts the studio): the editor loads the SDK's UI entry — the module every
 * page imports to register the elements — instead of carrying a reel of its
 * own. Its own file: nothing here imports the reader UI, so the tag starts
 * undefined; the UI entry is replaced by a stand-in that says it was loaded.
 */

const uiEntry = vi.hoisted(() => ({ loads: 0 }))
vi.mock('../../ui/index.js', () => {
  uiEntry.loads += 1
  class StandInReel extends HTMLElement {
    experience: unknown = null
  }
  if (!customElements.get('vio-reel')) customElements.define('vio-reel', StandInReel)
  return {}
})

registerVioStudio()

let backend: FakeBackend

async function settled(el: HTMLElement): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await new Promise<void>((r) => setTimeout(r, 0))
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete
  }
}

beforeEach(() => {
  backend = new FakeBackend()
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  document.body.innerHTML = ''
  Configuration.reset()
  vi.restoreAllMocks()
})

describe('vio-reel-editor — preview without the reader UI on the page', () => {
  it('registers <vio-reel> by loading the SDK’s UI entry, once, and only when a preview is asked for', async () => {
    Vio.init({ apiKey: 'surface-public-key', eventsBase: 'https://events.test' })
    const el = document.createElement('vio-reel-editor') as VioReelEditor
    Object.assign(el, { transport: backend.transport, experienceId: 5 })
    document.body.appendChild(el)
    await settled(el)
    // Editing alone needs no reel.
    expect(customElements.get('vio-reel')).toBeUndefined()
    expect(uiEntry.loads).toBe(0)

    el.shadowRoot!.querySelector<HTMLElement>('[data-action="preview"]')!.click()
    await settled(el)
    expect(uiEntry.loads).toBe(1)
    expect(customElements.get('vio-reel')).toBeDefined()
    const reel = el.shadowRoot!.querySelector<HTMLElement & { experience: unknown }>('[data-preview] vio-reel')!
    expect(reel.experience).toEqual(backend.previewDocument())

    // Closed and opened again: the element is there, nothing is loaded twice.
    el.shadowRoot!.querySelector<HTMLElement>('[data-preview] [data-cancel]')!.click()
    await settled(el)
    el.shadowRoot!.querySelector<HTMLElement>('[data-action="preview"]')!.click()
    await settled(el)
    expect(uiEntry.loads).toBe(1)
    expect(el.shadowRoot!.querySelector('[data-preview] vio-reel')).toBeTruthy()
  })
})
