// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unmountAll } from '../../ui/test-harness.js'
import { Vio } from '../../core/client.js'
import { Configuration } from '../../core/configuration.js'
import { StudioError } from '../errors.js'
import { registerVioStudio } from '../elements.js'
import { FakeBackend, rawExperience } from '../test-backend.js'
import type { StudioRequest } from '../client.js'
import type { VioReelEditor } from './vio-reel-editor.js'

/**
 * `<vio-reel-editor>` against the experiences routes in memory: what it
 * shows, what each action sends, and what it does when the service refuses.
 */

registerVioStudio()

let backend: FakeBackend
const events: Array<{ type: string; detail: any }> = []
const EVENT_NAMES = ['vio-studio-saved', 'vio-studio-published', 'vio-studio-deleted', 'vio-studio-error', 'vio-studio-close']
const onEvent = (e: Event) => events.push({ type: e.type, detail: (e as CustomEvent).detail })
const eventsOf = (type: string) => events.filter((e) => e.type === type).map((e) => e.detail)

/** One macrotask hop: with fake timers, without moving the clock. */
const tick = async (): Promise<void> => {
  if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0)
  else await new Promise<void>((r) => setTimeout(r, 0))
}
async function settled(el: HTMLElement): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick()
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete
  }
}

/** Not the harness's `mount`: it waits on a timer, and some of these tests run on fake ones. */
async function mountEditor(props: Record<string, unknown> = {}): Promise<VioReelEditor> {
  const el = document.createElement('vio-reel-editor') as VioReelEditor
  Object.assign(el, { transport: backend.transport, experienceId: 5, ...props })
  document.body.appendChild(el)
  await settled(el)
  return el
}

const root = (el: HTMLElement): ShadowRoot => el.shadowRoot!
const $ = <T extends HTMLElement = HTMLElement>(el: HTMLElement, selector: string): T | null => root(el).querySelector<T>(selector)
const $$ = <T extends HTMLElement = HTMLElement>(el: HTMLElement, selector: string): T[] => Array.from(root(el).querySelectorAll<T>(selector))
const need = <T extends HTMLElement = HTMLElement>(el: HTMLElement, selector: string): T => {
  const found = $<T>(el, selector)
  if (!found) throw new Error(`not found: ${selector}`)
  return found
}
const labelled = <T extends HTMLElement = HTMLElement>(el: HTMLElement, label: string): T => need<T>(el, `[aria-label="${label}"]`)
const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim()
/** What the element shows: its shadow root's text without the stylesheet (jsdom keeps it as a <style>). */
const shown = (el: HTMLElement): string =>
  Array.from(root(el).childNodes)
    .filter((n) => (n as Element).localName !== 'style')
    .map((n) => n.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
const button = (el: HTMLElement, action: string): HTMLButtonElement => need<HTMLButtonElement>(el, `[data-action="${action}"]`)

async function type(el: HTMLElement, input: HTMLInputElement, value: string, event = 'input'): Promise<void> {
  input.value = value
  input.dispatchEvent(new Event(event, { bubbles: true, composed: true }))
  await settled(el)
}
async function click(el: HTMLElement, target: HTMLElement): Promise<void> {
  target.click()
  await settled(el)
}
/** Answer the confirmation that is open. */
async function confirm(el: HTMLElement, index = 0): Promise<void> {
  await click(el, $$(el, '[data-dialog] [data-confirm]')[index]!)
}
const titleInput = (el: HTMLElement) => need<HTMLInputElement>(el, '[data-field="title"]')
const videoRows = (el: HTMLElement) => $$(el, '.video')
const draftPuts = (): StudioRequest[] => backend.sent('PUT', '/5/draft')

function setPlayerTime(el: HTMLElement, seconds: number, duration?: number): HTMLVideoElement {
  const video = need<HTMLVideoElement>(el, 'video[data-player]')
  Object.defineProperty(video, 'currentTime', { value: seconds, configurable: true, writable: true })
  if (duration !== undefined) Object.defineProperty(video, 'duration', { value: duration, configurable: true })
  return video
}

beforeEach(() => {
  backend = new FakeBackend()
  events.length = 0
  for (const name of EVENT_NAMES) document.addEventListener(name, onEvent)
  // jsdom plays no media.
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn().mockResolvedValue(undefined) })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  for (const name of EVENT_NAMES) document.removeEventListener(name, onEvent)
  unmountAll()
  Configuration.reset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('vio-reel-editor — loading', () => {
  it('asks for the whole experience and the catalogue, and shows title, status, videos with their media, and the selected video', async () => {
    const el = await mountEditor()
    expect(backend.requests).toEqual([
      { method: 'GET', path: '/5', query: { view: 'editor' } },
      { method: 'GET', path: '/5/catalog' },
    ])
    expect(titleInput(el).value).toBe('Winter looks')
    expect(text($(el, '[data-status-badge]'))).toBe('Published · r1')
    expect(need(el, '[data-status-badge]').getAttribute('title')).toBe('Draft version 3')

    const rows = videoRows(el)
    expect(rows).toHaveLength(2)
    expect(labelled<HTMLInputElement>(el, 'Title of video 1').value).toBe('Look 1')
    // The id is technical: shown as text, edited on request.
    expect($(el, '[aria-label="Id of video 1"]')).toBeNull()
    expect(text(rows[0]!.querySelector('[data-video-id]'))).toBe('look-1')
    expect(text(rows[0]!.querySelector('[data-media-status]'))).toBe('Ready 12 s')
    expect(rows[0]!.querySelector('.pick img')!.getAttribute('src')).toBe('https://cdn.x/look1.jpg')

    // The first video is selected: its player and its product, named by the catalogue.
    expect(rows[0]!.hasAttribute('data-selected')).toBe(true)
    expect(text($(el, '[data-selected-video] h2'))).toBe('Selected video · Look 1')
    expect(need(el, 'video[data-player]').getAttribute('src')).toBe('https://cdn.x/look1.mp4')
    const product = need(el, '[data-product-id="416052"]')
    expect(text(product)).toContain('Careless tights')
    expect(text(product)).toContain('CT-1')
    expect(text(product)).toContain('299')
    // In the picker it is already "Added".
    expect(need<HTMLButtonElement>(el, '[data-catalog-id="416052"]').disabled).toBe(true)
    expect(need<HTMLButtonElement>(el, '[data-catalog-id="416053"]').disabled).toBe(false)

    expect(button(el, 'save').disabled).toBe(true)
    expect(button(el, 'publish').disabled).toBe(false)
    expect($(el, '[data-unsaved]')).toBeNull()
    expect(events).toEqual([])
  })

  it('without a transport it says how to connect it; with one and no experience it shows nothing', async () => {
    const bare = await mountEditor({ transport: null })
    expect(shown(bare)).toContain('set its `transport` property')
    expect(backend.requests).toEqual([])
    const idle = await mountEditor({ experienceId: 0 })
    expect(shown(idle)).toBe('')
    // The experience named later loads then.
    idle.experienceId = 5
    await settled(idle)
    expect(titleInput(idle).value).toBe('Winter looks')
  })

  it('an experience that is not there says so; a failure offers to try again and reports it', async () => {
    backend.on((r) => r.path === '/5', new StudioError(404, { message: 'Experience not found' }), { once: true })
    const missing = await mountEditor()
    expect(text($(missing, '[data-load-error]'))).toContain("Couldn't find this experience")
    expect(eventsOf('vio-studio-error')[0]).toMatchObject({ action: 'load', experienceId: 5, error: { status: 404 } })

    backend.on((r) => r.path === '/5', new StudioError(0, { message: 'Failed to fetch', code: 'NETWORK' }), { once: true })
    const failed = await mountEditor()
    expect(text($(failed, '[data-load-error]'))).toContain("Couldn't reach Vio")
    await click(failed, need(failed, '[data-load-error] button'))
    expect(titleInput(failed).value).toBe('Winter looks')
  })

  it('a product of the draft that is not in the catalogue is flagged before publishing refuses it', async () => {
    backend.experience.draft.videos[0].products.push({ productId: 999, imageOverrideUrl: null, focal: null })
    const el = await mountEditor()
    const stranger = need(el, '[data-product-id="999"]')
    expect(stranger.hasAttribute('data-flagged')).toBe(true)
    expect(text(stranger)).toContain('Product #999')
    expect(text(stranger)).toContain("Not in the sponsor's catalogue")
    expect(need(el, '[data-product-id="416052"]').hasAttribute('data-flagged')).toBe(false)
  })

  it('the catalogue failing does not stop the editor: the picker says why and can try again', async () => {
    backend.on((r) => r.path === '/5/catalog', new StudioError(503, { message: 'Commerce did not answer the sponsor catalog; retry', code: 'CATALOG_UNAVAILABLE' }), { once: true })
    const el = await mountEditor()
    expect(titleInput(el).value).toBe('Winter looks')
    expect(text($(el, '[data-picker]'))).toContain('The product catalogue did not answer')
    expect(text(need(el, '[data-product-id="416052"]'))).toContain('Product #416052')
    await click(el, need(el, '[data-picker] button'))
    expect(text(need(el, '[data-product-id="416052"]'))).toContain('Careless tights')
  })
})

describe('vio-reel-editor — editing and saving', () => {
  it('editing the title makes the form unsaved; Save sends the normalised draft with If-Match and the form is clean again', async () => {
    const el = await mountEditor()
    await type(el, titleInput(el), '  Winter looks 2 ')
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')
    expect(button(el, 'save').disabled).toBe(false)
    // Preview and Publish act on the SAVED draft.
    expect(button(el, 'publish').disabled).toBe(true)
    expect(button(el, 'preview').disabled).toBe(true)

    await click(el, button(el, 'save'))
    expect(draftPuts()).toEqual([
      {
        method: 'PUT',
        path: '/5/draft',
        ifMatch: '3',
        body: {
          title: 'Winter looks 2',
          draft: {
            schemaVersion: 1,
            theme: {},
            player: { fullscreen: true, opens: 'load' },
            brand: { name: null, logoUrl: null },
            labels: { products: null, cue: null, sale: null, freeShipping: null },
            videos: [
              { id: 'look-1', title: 'Look 1', brand: null, mediaId: 1, products: [{ productId: 416052, imageOverrideUrl: null, focal: null }], cues: [] },
              { id: 'look-2', title: 'Look 2', brand: null, mediaId: 2, products: [], cues: [] },
            ],
          },
        },
      },
    ])
    expect($(el, '[data-unsaved]')).toBeNull()
    expect(titleInput(el).value).toBe('Winter looks 2')
    expect(text($(el, '[data-notice]'))).toBe('Draft saved')
    expect(button(el, 'publish').disabled).toBe(false)
    expect(eventsOf('vio-studio-saved')).toHaveLength(1)
    expect(eventsOf('vio-studio-saved')[0]).toMatchObject({ experienceId: 5, version: 4, experience: { title: 'Winter looks 2', version: 4 } })
    // The save answer has no revisions: the ones already read stay.
    expect(eventsOf('vio-studio-saved')[0].experience.revisions).toHaveLength(1)

    // The next save is based on the new version.
    await type(el, titleInput(el), 'Winter looks 3')
    await click(el, button(el, 'save'))
    expect(draftPuts()[1]!.ifMatch).toBe('4')
  })

  it('Ctrl/⌘ S saves when there are changes — and only then', async () => {
    const el = await mountEditor()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, cancelable: true }))
    await settled(el)
    expect(draftPuts()).toHaveLength(0)
    await type(el, titleInput(el), 'Winter looks 3')
    const press = new KeyboardEvent('keydown', { key: 'S', ctrlKey: true, cancelable: true })
    window.dispatchEvent(press)
    await settled(el)
    // The browser's own "Save page" does not open.
    expect(press.defaultPrevented).toBe(true)
    expect(draftPuts()).toHaveLength(1)
    expect(text($(el, '[data-notice]'))).toBe('Draft saved')
  })

  it('the shortcut is left alone while the focus is in a field of the host page', async () => {
    const el = await mountEditor()
    await type(el, titleInput(el), 'Changed')
    const outside = document.createElement('input')
    document.body.appendChild(outside)
    outside.focus()
    const press = new KeyboardEvent('keydown', { key: 's', metaKey: true, cancelable: true, bubbles: true, composed: true })
    outside.dispatchEvent(press)
    await settled(el)
    expect(press.defaultPrevented).toBe(false)
    expect(draftPuts()).toHaveLength(0)
  })

  it('a video added with an https URL: the media is created at once and travels in the next save', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'add-video'))
    const rows = videoRows(el)
    expect(rows).toHaveLength(3)
    expect(labelled<HTMLInputElement>(el, 'Title of video 3').value).toBe('Video 3')
    expect(text(rows[2]!.querySelector('[data-video-id]'))).toBe('video-3')
    expect(text(rows[2]!.querySelector('[data-media-status]'))).toBe('No video')
    // The new video is the selected one.
    expect(rows[2]!.hasAttribute('data-selected')).toBe(true)
    expect(text($(el, '[data-player-empty]'))).toContain('Upload a video or paste a URL')

    // This service has no streaming: the file stays at its address (the import is tried first).
    backend.streaming = false
    await click(el, rows[2]!.querySelector<HTMLElement>('[data-action="paste"]')!)
    const form = need<HTMLFormElement>(el, '[data-paste]')
    // Not https: said at the field, nothing sent.
    await type(el, need<HTMLInputElement>(el, '[data-field="paste-src"]'), 'http://cdn.example.com/a.mp4')
    form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await settled(el)
    expect(text(form)).toContain('Enter an https URL')
    expect(backend.sent('POST', '/5/media')).toHaveLength(0)

    await type(el, need<HTMLInputElement>(el, '[data-field="paste-src"]'), 'https://cdn.example.com/reel.mp4')
    await type(el, need<HTMLInputElement>(el, '[data-field="paste-poster"]'), 'https://cdn.example.com/reel.jpg')
    need<HTMLFormElement>(el, '[data-paste]').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await settled(el)
    expect(backend.sent('POST', '/5/media')).toEqual([
      { method: 'POST', path: '/5/media', body: { kind: 'import', src: 'https://cdn.example.com/reel.mp4', posterUrl: 'https://cdn.example.com/reel.jpg' } },
      { method: 'POST', path: '/5/media', body: { kind: 'url', src: 'https://cdn.example.com/reel.mp4', posterUrl: 'https://cdn.example.com/reel.jpg' } },
    ])
    expect($(el, '[data-paste]')).toBeNull()
    expect(text(videoRows(el)[2]!.querySelector('[data-media-status]'))).toBe('Ready')
    // Said, not hidden: one quality, it can stall.
    expect(text($(el, '[data-notice]'))).toContain('single file')
    expect(need(el, 'video[data-player]').getAttribute('src')).toBe('https://cdn.example.com/reel.mp4')

    await type(el, labelled<HTMLInputElement>(el, 'Title of video 3'), 'Party look')
    // The id follows the title until it is edited by hand.
    expect(text(videoRows(el)[2]!.querySelector('[data-video-id]'))).toBe('party-look')
    await click(el, button(el, 'save'))
    expect((draftPuts()[0]!.body as any).draft.videos[2]).toEqual({ id: 'party-look', title: 'Party look', brand: null, mediaId: 9, products: [], cues: [] })
  })

  it('a pasted file is copied into Vio\'s streaming: it is followed like an upload until it is ready', async () => {
    vi.useFakeTimers()
    const el = await mountEditor()
    await click(el, button(el, 'add-video'))
    const row = () => videoRows(el)[2]!
    await click(el, row().querySelector<HTMLElement>('[data-action="paste"]')!)
    await type(el, need<HTMLInputElement>(el, '[data-field="paste-src"]'), 'https://cdn.example.com/reel.mp4')
    need<HTMLFormElement>(el, '[data-paste]').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await settled(el)
    expect(backend.sent('POST', '/5/media')).toEqual([{ method: 'POST', path: '/5/media', body: { kind: 'import', src: 'https://cdn.example.com/reel.mp4' } }])
    expect($(el, '[data-paste]')).toBeNull()
    expect(text($(el, '[data-notice]'))).toContain('copying the video')
    expect(text(row().querySelector('[data-media-status]'))).not.toBe('Ready')

    // The provider finishes: the next reading says so.
    const media = backend.experience.media[backend.experience.media.length - 1]
    Object.assign(media, { status: 'ready', playbackUrl: 'https://videodelivery.test/x/manifest/video.m3u8', durationSeconds: 12 })
    await vi.advanceTimersByTimeAsync(5000)
    await settled(el)
    expect(text(row().querySelector('[data-media-status]'))).toBe('Ready 12 s')
  })

  it('an HLS manifest is streaming already: it stays at its address; an address that gives no video is said at the field', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'add-video'))
    await click(el, videoRows(el)[2]!.querySelector<HTMLElement>('[data-action="paste"]')!)
    backend.on(
      (r) => r.method === 'POST' && r.path === '/5/media' && (r.body as { kind?: string }).kind === 'import',
      new StudioError(400, { message: 'The video could not be imported from that URL', code: 'MEDIA_IMPORT_REFUSED' }),
      { once: true },
    )
    await type(el, need<HTMLInputElement>(el, '[data-field="paste-src"]'), 'https://example.com/a-page-not-a-video')
    need<HTMLFormElement>(el, '[data-paste]').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await settled(el)
    expect(text(need(el, '[data-paste]'))).toContain('could not get a video from that address')
    // Not tried again as a plain file.
    expect(backend.sent('POST', '/5/media')).toHaveLength(1)

    await type(el, need<HTMLInputElement>(el, '[data-field="paste-src"]'), 'https://videos.example.com/abc/master.m3u8')
    need<HTMLFormElement>(el, '[data-paste]').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await settled(el)
    expect(backend.sent('POST', '/5/media')[1]!.body).toEqual({ kind: 'url', src: 'https://videos.example.com/abc/master.m3u8' })
    expect(text($(el, '[data-notice]'))).toBe('Video linked')
  })

  it('a service from before the import takes the file at its address', async () => {
    const el = await mountEditor()
    backend.knowsImport = false
    await click(el, button(el, 'add-video'))
    await click(el, videoRows(el)[2]!.querySelector<HTMLElement>('[data-action="paste"]')!)
    await type(el, need<HTMLInputElement>(el, '[data-field="paste-src"]'), 'https://cdn.example.com/reel.mp4')
    need<HTMLFormElement>(el, '[data-paste]').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await settled(el)
    expect(backend.sent('POST', '/5/media').map((r) => (r.body as { kind: string }).kind)).toEqual(['import', 'url'])
    expect(text(videoRows(el)[2]!.querySelector('[data-media-status]'))).toBe('Ready')
  })

  it('a product from the catalogue (searched by name or sku) and a cue at the current time; the product on screen is marked', async () => {
    const el = await mountEditor()
    const search = need<HTMLInputElement>(el, '[data-field="product-search"]')
    await type(el, search, 'ctop')
    expect($$(el, '[data-catalog-id]').map((b) => b.dataset.catalogId)).toEqual(['416053'])
    await type(el, search, 'nothing like this')
    expect(text($(el, '[data-picker]'))).toContain('No products match.')
    await type(el, search, 'careless')
    expect($$(el, '[data-catalog-id]').map((b) => b.dataset.catalogId)).toEqual(['416052', '416053'])

    await click(el, labelled(el, 'Add Careless top'))
    expect($$(el, '[data-product-id]').map((p) => p.dataset.productId)).toEqual(['416052', '416053'])
    expect(text($(el, '[data-products] h3'))).toBe('Products 2/12')

    // The player is at 4.5 s.
    const video = setPlayerTime(el, 4.5)
    video.dispatchEvent(new Event('timeupdate'))
    await settled(el)
    expect(text($(el, '[data-now]'))).toBe('0:04.5')
    await click(el, button(el, 'add-cue'))
    const cue = need(el, '[data-cue]')
    expect(text(cue)).toContain('Careless tights')
    expect(text(cue.querySelector('.cue-time'))).toBe('0:04.5')
    // The last cue at or before the current time names the product on screen.
    expect(need(el, '[data-product-id="416052"]').hasAttribute('data-active')).toBe(true)
    expect(text(need(el, '[data-product-id="416052"]'))).toContain('In video now')
    expect(need(el, '[data-product-id="416053"]').hasAttribute('data-active')).toBe(false)

    // A second cue, for the other product, later.
    need<HTMLSelectElement>(el, '[data-field="cue-product"]').value = '416053'
    need(el, '[data-field="cue-product"]').dispatchEvent(new Event('change', { bubbles: true }))
    video.currentTime = 9.26
    video.dispatchEvent(new Event('timeupdate'))
    await settled(el)
    await click(el, button(el, 'add-cue'))
    // 9.26 s is kept as 9.2: down to the tenth, so the cue is never after the moment the editor stopped at.
    expect($$(el, '[data-cue]').map((c) => text(c.querySelector('.cue-time')))).toEqual(['0:04.5', '0:09.2'])
    expect(need(el, '[data-product-id="416053"]').hasAttribute('data-active')).toBe(true)

    await click(el, button(el, 'save'))
    const sent = (draftPuts()[0]!.body as any).draft.videos[0]
    expect(sent.products.map((p: any) => p.productId)).toEqual([416052, 416053])
    expect(sent.cues).toEqual([
      { productId: 416052, at: 4.5 },
      { productId: 416053, at: 9.2 },
    ])
  })

  it('a click on a cue’s time or on its mark of the timeline takes the video there; a cue’s time can be typed', async () => {
    const el = await mountEditor()
    const video = setPlayerTime(el, 4.5, 20)
    video.dispatchEvent(new Event('loadedmetadata'))
    await settled(el)
    await click(el, button(el, 'add-cue'))
    video.currentTime = 12
    video.dispatchEvent(new Event('timeupdate'))
    await settled(el)
    expect(need(el, '[data-timeline]')).toBeTruthy()
    expect($$(el, '.timeline-times span').map(text)).toEqual(['0:12', '0:20'])
    await click(el, labelled(el, 'Go to cue Careless tights at 0:04.5'))
    expect(video.currentTime).toBe(4.5)
    video.currentTime = 12
    await click(el, need(el, '[data-cue] .cue-time'))
    expect(video.currentTime).toBe(4.5)

    await type(el, labelled<HTMLInputElement>(el, 'Cue time for Careless tights'), '7.5', 'change')
    expect(text($(el, '[data-cue] .cue-time'))).toBe('0:07.5')
    await click(el, labelled(el, 'Remove cue for Careless tights at 0:07.5'))
    expect($(el, '[data-cue]')).toBeNull()
  })

  it('products are reordered and removed (with their cues), and take a replacement image with a focal point', async () => {
    const el = await mountEditor()
    await click(el, labelled(el, 'Add Careless top'))
    await click(el, button(el, 'add-cue'))
    await click(el, labelled(el, 'Move Careless top up'))
    expect($$(el, '[data-product-id]').map((p) => p.dataset.productId)).toEqual(['416053', '416052'])

    // The image of the second one (the tights).
    await click(el, $$(el, '[data-product-id="416052"] button').find((b) => text(b) === 'Edit image')!)
    const url = need<HTMLInputElement>(el, '[data-field="image-url"]')
    await type(el, url, 'http://cdn.example.com/o.jpg')
    expect(text($(el, '[data-product-edit]'))).toContain('The image must be an https URL.')
    await type(el, url, 'https://cdn.example.com/o.jpg')
    await type(el, labelled<HTMLInputElement>(el, 'Focal point x'), '0.2')
    await type(el, labelled<HTMLInputElement>(el, 'Focal point y'), '0.8')
    expect(need(el, '[data-product-id="416052"] img.thumb').getAttribute('src')).toBe('https://cdn.example.com/o.jpg')

    // Removing the tights takes their cue with them.
    expect($$(el, '[data-cue]')).toHaveLength(1)
    await click(el, button(el, 'save'))
    expect((draftPuts()[0]!.body as any).draft.videos[0]).toMatchObject({
      products: [
        { productId: 416053, imageOverrideUrl: null, focal: null },
        { productId: 416052, imageOverrideUrl: 'https://cdn.example.com/o.jpg', focal: { x: 0.2, y: 0.8 } },
      ],
      cues: [{ productId: 416052, at: 0 }],
    })
    await click(el, labelled(el, 'Remove Careless tights'))
    expect($$(el, '[data-product-id]').map((p) => p.dataset.productId)).toEqual(['416053'])
    expect($$(el, '[data-cue]')).toHaveLength(0)
  })

  it('videos are renamed and reordered; the selection follows the video', async () => {
    const el = await mountEditor()
    await click(el, labelled(el, 'Move video 1 down'))
    expect(videoRows(el).map((r) => text(r.querySelector('[data-video-id]')))).toEqual(['look-2', 'look-1'])
    expect(videoRows(el)[1]!.hasAttribute('data-selected')).toBe(true)
    expect(labelled<HTMLButtonElement>(el, 'Move video 1 up').disabled).toBe(true)
    expect(labelled<HTMLButtonElement>(el, 'Move video 2 down').disabled).toBe(true)
    await click(el, labelled(el, 'Video Look 2'))
    expect(text($(el, '[data-selected-video] h2'))).toBe('Selected video · Look 2')

    // An id edited by hand no longer follows the title.
    await click(el, labelled(el, 'Edit id of video 1'))
    await type(el, labelled<HTMLInputElement>(el, 'Id of video 1'), 'Evening')
    await type(el, labelled<HTMLInputElement>(el, 'Title of video 1'), 'Something else')
    await click(el, button(el, 'save'))
    expect((draftPuts()[0]!.body as any).draft.videos.map((v: any) => [v.id, v.title])).toEqual([
      ['evening', 'Something else'],
      ['look-1', 'Look 1'],
    ])
  })

  it('an empty video is removed without asking; one with a file asks, and its file is deleted after the save that drops it', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'add-video'))
    await click(el, labelled(el, 'Remove video Video 3'))
    expect($(el, '[data-dialog]')).toBeNull()
    expect(videoRows(el)).toHaveLength(2)

    await click(el, labelled(el, 'Remove video Look 2'))
    const dialog = need(el, '[data-dialog]')
    expect(text(dialog)).toContain('Remove this video?')
    expect(text(dialog)).toContain('Its video file is not used by any other video')
    // Keep it: nothing changes.
    await click(el, need(el, '[data-dialog] [data-cancel]'))
    expect(videoRows(el)).toHaveLength(2)

    await click(el, labelled(el, 'Remove video Look 2'))
    expect($$(el, '[data-dialog] [data-confirm]').map(text)).toEqual(['Remove and delete file', 'Remove'])
    await confirm(el, 0)
    expect(videoRows(el)).toHaveLength(1)
    // Until the save, the service's draft still uses the file.
    expect(backend.sent('DELETE', '/5/media/2')).toHaveLength(0)
    await click(el, button(el, 'save'))
    expect((draftPuts()[0]!.body as any).draft.videos.map((v: any) => v.id)).toEqual(['look-1'])
    expect(backend.sent('DELETE', '/5/media/2')).toHaveLength(1)
    expect(backend.requests.findIndex((r) => r.method === 'DELETE')).toBeGreaterThan(backend.requests.findIndex((r) => r.method === 'PUT'))
  })

  it('a file a published revision still plays is NOT deleted, even when the editor asked: readers are watching it', async () => {
    // The live revision r1 was published with both videos.
    backend.on((r) => r.path === '/5/revisions', [
      {
        number: 1,
        publishedBy: 'management',
        publishedAt: '2026-11-04T12:00:00.000Z',
        videos: 2,
        document: { videos: [{ id: 'look-1', media: { mediaId: 1 } }, { id: 'look-2', media: { mediaId: 2 } }] },
      },
    ])
    const el = await mountEditor()
    await click(el, labelled(el, 'Remove video Look 2'))
    await confirm(el, 0)
    await click(el, button(el, 'save'))
    expect((draftPuts()[0]!.body as any).draft.videos.map((v: any) => v.id)).toEqual(['look-1'])
    expect(backend.sent('GET', '/5/revisions')).toHaveLength(1)
    expect(backend.sent('DELETE', '/5/media/2')).toHaveLength(0)
    expect(text($(el, '[data-notice]'))).toBe('Draft saved')
  })

  it('what the draft check finds is said at the field and nothing is sent', async () => {
    const el = await mountEditor()
    await click(el, labelled(el, 'Edit id of video 2'))
    await type(el, labelled<HTMLInputElement>(el, 'Id of video 2'), 'look-1')
    expect(text(videoRows(el)[1]!)).toContain('Another video already uses the id "look-1".')
    await click(el, button(el, 'save'))
    expect(draftPuts()).toHaveLength(0)
    expect(text($(el, '[data-notice]'))).toBe('Fix the highlighted fields first')
    expect(eventsOf('vio-studio-saved')).toEqual([])

    // An empty title too.
    await type(el, labelled<HTMLInputElement>(el, 'Id of video 2'), 'look-2')
    await type(el, titleInput(el), '   ')
    await click(el, button(el, 'save'))
    expect(draftPuts()).toHaveLength(0)
    expect(text(need(el, '.bar-main'))).toContain('Give the experience a title.')
  })

  it('what the service refuses (details.path) is shown at the field it is about', async () => {
    const el = await mountEditor()
    backend.on(
      (r) => r.method === 'PUT',
      new StudioError(400, {
        message: 'Invalid experience document: draft.videos[1].id must be 1-64 lowercase letters, digits, - or _',
        code: 'INVALID_EXPERIENCE',
        details: { path: 'draft.videos[1].id', reason: 'must be 1-64 lowercase letters, digits, - or _' },
      }),
      { once: true },
    )
    await type(el, titleInput(el), 'Changed')
    await click(el, button(el, 'save'))
    expect(text(videoRows(el)[1]!)).toContain('must be 1-64 lowercase letters, digits, - or _')
    expect(text(videoRows(el)[0]!)).not.toContain('must be 1-64')
    // The field is open for editing, and the message is also at the top with its path.
    expect(labelled<HTMLInputElement>(el, 'Id of video 2').getAttribute('aria-invalid')).toBe('true')
    expect(text($(el, '[data-save-error]'))).toContain('(videos[1].id)')
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')
    expect(eventsOf('vio-studio-error')[0]).toMatchObject({ action: 'save', error: { status: 400, code: 'INVALID_EXPERIENCE' } })
    // The next save that works clears it.
    await click(el, button(el, 'save'))
    expect($(el, '[data-save-error]')).toBeNull()
    expect(text(videoRows(el)[1]!)).not.toContain('must be 1-64')
  })

  it('the theme: the offered tokens are edited, an emptied one is removed, the others are kept as they are', async () => {
    backend.experience.draft.theme = { '--vio-color-accent': '#f0f', '--vio-radius': '12px' }
    const el = await mountEditor()
    const accent = need<HTMLInputElement>(el, '[data-theme-token="--vio-color-accent"]')
    expect(accent.value).toBe('#f0f')
    expect($$(el, '[data-theme-token]').map((i) => i.dataset.themeToken)).toEqual([
      '--vio-color-accent',
      '--vio-radius-lg',
      '--vio-reel-height',
      '--vio-reel-card-width',
      '--vio-font-serif',
    ])
    expect(text($(el, '[data-theme-others]'))).toContain('--vio-radius: 12px')

    await type(el, need<HTMLInputElement>(el, '[data-theme-token="--vio-reel-height"]'), 'url(x)')
    expect(text($(el, '[data-theme]'))).toContain('The value cannot contain')
    await type(el, need<HTMLInputElement>(el, '[data-theme-token="--vio-reel-height"]'), '70vh')
    await type(el, accent, '')
    await click(el, button(el, 'save'))
    expect((draftPuts()[0]!.body as any).draft.theme).toEqual({ '--vio-radius': '12px', '--vio-reel-height': '70vh' })
  })
})

describe('vio-reel-editor — someone else changed it (409 EXPERIENCE_STALE)', () => {
  it('says so, offers to reload, keeps the unsaved changes and writes nothing over the other version', async () => {
    const el = await mountEditor()
    backend.editElsewhere({ title: 'Changed by someone else' })
    await type(el, titleInput(el), 'Changed here')
    await click(el, button(el, 'save'))

    const notice = need(el, '[data-stale]')
    expect(notice.getAttribute('role')).toBe('alert')
    expect(text(notice)).toContain('Someone else changed this experience.')
    expect(text(notice)).toContain('It is now at version 4.')
    expect(text(notice)).toContain('changes you have not saved will be lost')
    expect(button(el, 'reload')).toBeTruthy()
    // The editor's work is still there, unsaved; the other version is untouched.
    expect(titleInput(el).value).toBe('Changed here')
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')
    expect($(el, '[data-notice]')!.textContent).toBe('')
    expect(backend.experience.title).toBe('Changed by someone else')
    expect(draftPuts()).toHaveLength(1)
    expect(draftPuts()[0]!.ifMatch).toBe('3')
    expect(eventsOf('vio-studio-saved')).toEqual([])
    expect(eventsOf('vio-studio-error')[0]).toMatchObject({ action: 'save', error: { status: 409, code: 'EXPERIENCE_STALE', details: { version: 4 } } })

    // Saving again does not sneak the newer version in: it is refused again.
    await click(el, button(el, 'save'))
    expect(draftPuts().map((r) => r.ifMatch)).toEqual(['3', '3'])
    expect(backend.experience.title).toBe('Changed by someone else')

    // Reload: the other version, and the notice goes.
    await click(el, button(el, 'reload'))
    expect(titleInput(el).value).toBe('Changed by someone else')
    expect($(el, '[data-stale]')).toBeNull()
    expect($(el, '[data-unsaved]')).toBeNull()
    await type(el, titleInput(el), 'On top of theirs')
    await click(el, button(el, 'save'))
    expect(draftPuts()[2]!.ifMatch).toBe('4')
    expect(backend.experience.title).toBe('On top of theirs')
  })

  it('writing over the other version is only done when the editor asks for it, and confirms it', async () => {
    const el = await mountEditor()
    backend.editElsewhere({ title: 'Changed by someone else' })
    await type(el, titleInput(el), 'Mine wins')
    await click(el, button(el, 'save'))
    await click(el, button(el, 'overwrite'))
    expect(text($(el, '[data-dialog]'))).toContain('Overwrite the other version?')
    // Cancel: still nothing written.
    await click(el, need(el, '[data-dialog] [data-cancel]'))
    expect(draftPuts()).toHaveLength(1)
    expect(backend.experience.title).toBe('Changed by someone else')

    await click(el, button(el, 'overwrite'))
    await confirm(el)
    expect(draftPuts()).toHaveLength(2)
    expect(draftPuts()[1]!.ifMatch).toBe('4')
    expect(backend.experience.title).toBe('Mine wins')
    expect($(el, '[data-stale]')).toBeNull()
    expect($(el, '[data-unsaved]')).toBeNull()
    expect(eventsOf('vio-studio-saved')).toHaveLength(1)
  })

  it('a publish over a newer version is refused the same way: nothing is published, the editor reloads first', async () => {
    const el = await mountEditor()
    backend.editElsewhere({ title: 'Changed by someone else' })
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(text($(el, '[data-stale]'))).toContain('Reload to get the latest version.')
    // Nothing to lose here, so nothing to overwrite.
    expect($(el, '[data-action="overwrite"]')).toBeNull()
    expect(backend.experience.publishedRevision).toBe(1)
    expect(eventsOf('vio-studio-published')).toEqual([])
    await click(el, button(el, 'reload'))
    expect(titleInput(el).value).toBe('Changed by someone else')
  })
})

describe('vio-reel-editor — publish, restore, delete', () => {
  it('Publish asks, sends the version that was read and shows the new revision', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'publish'))
    const dialog = need(el, '[data-dialog]')
    expect(text(dialog)).toContain('Publish this experience?')
    expect(text(dialog)).toContain('becomes revision 2')
    // The safe button has the focus.
    expect(root(el).activeElement).toBe($(el, '[data-dialog] [data-cancel]'))
    await click(el, need(el, '[data-dialog] [data-cancel]'))
    expect(backend.sent('POST', '/5/publish')).toHaveLength(0)

    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(backend.sent('POST', '/5/publish')).toEqual([{ method: 'POST', path: '/5/publish', ifMatch: '3' }])
    expect($(el, '[data-dialog]')).toBeNull()
    expect(text($(el, '[data-status-badge]'))).toBe('Published · r2')
    expect(text($(el, '[data-notice]'))).toBe('Published · r2')
    expect(eventsOf('vio-studio-published')).toHaveLength(1)
    expect(eventsOf('vio-studio-published')[0]).toMatchObject({ experienceId: 5, revision: 2, restored: false, experience: { version: 4 } })
    expect($$(el, '[data-revision]').map((r) => r.dataset.revision)).toEqual(['2', '1'])
  })

  it('player: one choice of three — full screen when the page loads, when the reader reaches the reel, or none — saved with the draft, published, and the history says which revision had what (ADR-0054)', async () => {
    const el = await mountEditor()
    const choice = (mode: string) => need(el, `[data-player-mode="${mode}"]`) as HTMLInputElement
    const chosen = () => ['load', 'view', 'off'].filter((mode) => choice(mode).checked)
    const choose = async (mode: string) => {
      choice(mode).checked = true
      choice(mode).dispatchEvent(new Event('change', { bubbles: true }))
      await el.updateComplete
    }
    const saved = () => (draftPuts().at(-1)!.body as { draft: { player: unknown } }).draft.player
    expect(chosen()).toEqual(['load'])
    const settings = text(need(el, '[data-player-settings]'))
    // «Full screen», with when it opens, or «Standard» — and no A/B test in an editor the host did not allow them in.
    expect(settings).toContain('Full screen')
    expect(settings).toContain('On load')
    expect(settings).toContain('When the reader reaches it')
    expect(settings).toContain('Standard')
    expect(settings).not.toContain('A/B test')
    expect($(el, '[data-player-choice="split"]')).toBeNull()
    expect(need<HTMLInputElement>(el, '[data-player-choice="fullscreen"]').checked).toBe(true)
    // What is already published went out as the default.
    expect(text(need(el, '[data-revision="1"]'))).toContain('full screen on load')

    await choose('view')
    expect(chosen()).toEqual(['view'])
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')
    await click(el, button(el, 'save'))
    expect(saved()).toEqual({ fullscreen: true, opens: 'view' })
    expect($(el, '[data-unsaved]')).toBeNull()
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(text(need(el, '[data-revision="2"]'))).toContain('full screen when reached')

    // Off keeps which of the two it was.
    await choose('off')
    await click(el, button(el, 'save'))
    expect(saved()).toEqual({ fullscreen: false, opens: 'view' })
    expect(chosen()).toEqual(['off'])
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(text(need(el, '[data-revision="3"]'))).toContain('standard')
    expect(need<HTMLInputElement>(el, '[data-player-choice="fullscreen"]').checked).toBe(false)
    expect(text(need(el, '[data-revision="2"]'))).toContain('full screen when reached')
    expect(text(need(el, '[data-revision="1"]'))).toContain('full screen on load')
    expect(text(button(el, 'publish'))).toBe('Published')

    await choose('load')
    await click(el, button(el, 'save'))
    expect(saved()).toEqual({ fullscreen: true, opens: 'load' })
  })

  it('once published there is nothing to publish: the button is off and says so, until a change is saved', async () => {
    const el = await mountEditor()
    // The draft was edited after r1: the editor says it and Publish is on.
    expect(text($(el, '[data-unpublished]'))).toBe('Unpublished changes')
    expect(button(el, 'publish').disabled).toBe(false)
    expect(text(button(el, 'publish'))).toBe('Publish')

    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(button(el, 'publish').disabled).toBe(true)
    expect(text(button(el, 'publish'))).toBe('Published')
    expect(button(el, 'publish').title).toBe('Readers already get this draft. Change something to publish again.')
    expect($(el, '[data-unpublished]')).toBeNull()
    // A click that gets through anyway (a script, a stale tab) publishes nothing.
    button(el, 'publish').disabled = false
    await click(el, button(el, 'publish'))
    expect($(el, '[data-dialog]')).toBeNull()
    expect(backend.sent('POST', '/5/publish')).toHaveLength(1)
    // (Back as the editor left it: the test moved it behind the template's back.)
    button(el, 'publish').disabled = true

    // A change: first it has to be saved, then it can be published.
    await type(el, titleInput(el), 'Winter looks, part two')
    expect(text(button(el, 'publish'))).toBe('Publish')
    expect(button(el, 'publish').disabled).toBe(true)
    expect(button(el, 'publish').title).toBe('Save the draft first')
    expect($(el, '[data-unpublished]')).toBeNull()
    await click(el, button(el, 'save'))
    expect(button(el, 'publish').disabled).toBe(false)
    expect(text(button(el, 'publish'))).toBe('Publish')
    expect(text($(el, '[data-unpublished]'))).toBe('Unpublished changes')

    // Taken back by hand: the draft is what readers get again, whatever the version says.
    await type(el, titleInput(el), 'Winter looks')
    await click(el, button(el, 'save'))
    expect(button(el, 'publish').disabled).toBe(true)
    expect(text(button(el, 'publish'))).toBe('Published')
  })

  it('an experience whose draft is already live opens with Publish off; a never published one with it on', async () => {
    backend = new FakeBackend(rawExperience({ unpublishedChanges: false }))
    const el = await mountEditor()
    expect(button(el, 'publish').disabled).toBe(true)
    expect(text(button(el, 'publish'))).toBe('Published')
    expect($(el, '[data-unpublished]')).toBeNull()
    unmountAll()

    backend = new FakeBackend(rawExperience({ publishedRevision: null, publishedAt: null, etag: null, revisions: [] }))
    const fresh = await mountEditor()
    expect(text($(fresh, '[data-status-badge]'))).toBe('Draft')
    expect(button(fresh, 'publish').disabled).toBe(false)
    expect(text(button(fresh, 'publish'))).toBe('Publish')
    // "Draft" already says it.
    expect($(fresh, '[data-unpublished]')).toBeNull()
  })

  it('restoring an earlier revision leaves the draft unpublished: Publish is on again', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(button(el, 'publish').disabled).toBe(true)
    await click(el, labelled(el, 'Restore revision r1'))
    await confirm(el)
    expect(button(el, 'publish').disabled).toBe(false)
    expect(text(button(el, 'publish'))).toBe('Publish')
    expect(text($(el, '[data-unpublished]'))).toBe('Unpublished changes')
  })

  it('a service that does not say it yet: the editor goes by its own publish, and claims nothing it cannot know', async () => {
    backend.tellsUnpublishedChanges = false
    const el = await mountEditor()
    // Unknown: Publish stays available and nothing is claimed.
    expect(button(el, 'publish').disabled).toBe(false)
    expect($(el, '[data-unpublished]')).toBeNull()

    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(button(el, 'publish').disabled).toBe(true)
    expect(text(button(el, 'publish'))).toBe('Published')

    await type(el, titleInput(el), 'Another title')
    await click(el, button(el, 'save'))
    expect(button(el, 'publish').disabled).toBe(false)
    expect($(el, '[data-unpublished]')).toBeNull()
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(button(el, 'publish').disabled).toBe(true)

    // Readers moved to r1: what the editor published is no longer what they get.
    await click(el, labelled(el, 'Restore revision r1'))
    await confirm(el)
    expect(button(el, 'publish').disabled).toBe(false)

    // Opened again, the editor no longer knows: available.
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(button(el, 'publish').disabled).toBe(true)
    el.experienceId = 0
    await settled(el)
    el.experienceId = 5
    await settled(el)
    expect(button(el, 'publish').disabled).toBe(false)
  })

  it('a publish the service refuses says why; products outside the catalogue are marked', async () => {
    backend.on(
      (r) => r.path === '/5/publish',
      new StudioError(400, { message: "Products not in the sponsor's catalog: 416052", code: 'PRODUCT_NOT_IN_SPONSOR_CATALOG', details: { productIds: [416052] } }),
      { once: true },
    )
    const el = await mountEditor()
    await click(el, button(el, 'publish'))
    await confirm(el)
    const error = need(el, '[data-publish-error]')
    expect(text(error)).toContain("Couldn't publish: Some products are not in the sponsor's catalogue.")
    expect(text(error)).toContain('The products marked in red')
    expect(need(el, '[data-product-id="416052"]').hasAttribute('data-flagged')).toBe(true)
    expect(text($(el, '[data-status-badge]'))).toBe('Published · r1')
    expect(eventsOf('vio-studio-error')[0]).toMatchObject({ action: 'publish', error: { code: 'PRODUCT_NOT_IN_SPONSOR_CATALOG', details: { productIds: [416052] } } })

    backend.on((r) => r.path === '/5/publish', new StudioError(400, { message: 'Video look-2 has no ready media', code: 'MEDIA_NOT_READY', details: { videoId: 'look-2', mediaId: 2, status: 'pending' } }), { once: true })
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(text($(el, '[data-publish-error]'))).toContain('The video “look-2” has no ready video file yet.')
    expect(need(el, '[data-product-id="416052"]').hasAttribute('data-flagged')).toBe(false)
  })

  it('History lists the revisions; restoring one asks, sends it with If-Match and readers get it', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'publish'))
    await confirm(el)
    const rows = $$(el, '[data-revision]')
    expect(text(rows[0])).toContain('r2 · live')
    expect(text(rows[1])).toContain('1 video')
    expect(text(rows[1])).toContain('CMS')
    // The live one cannot be restored onto itself.
    expect(rows[0]!.querySelector('button')).toBeNull()

    await click(el, labelled(el, 'Restore revision r1'))
    expect(text($(el, '[data-dialog]'))).toContain('Restore revision r1?')
    await confirm(el)
    expect(backend.sent('POST', '/5/rollback')).toEqual([{ method: 'POST', path: '/5/rollback', ifMatch: '4', body: { revision: 1 } }])
    expect(text($(el, '[data-status-badge]'))).toBe('Published · r1')
    expect(text($(el, '[data-notice]'))).toBe('Readers now get r1')
    expect(eventsOf('vio-studio-published')[1]).toMatchObject({ revision: 1, restored: true })
    // Restoring moves what readers get, not the draft: nothing to save, and the next write uses the new version.
    expect($(el, '[data-unsaved]')).toBeNull()
    await type(el, titleInput(el), 'After restoring')
    await click(el, button(el, 'save'))
    expect(draftPuts()[0]!.ifMatch).toBe('5')
  })

  it('Delete asks first; then the experience is gone and the editor says so and asks to close', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'delete'))
    expect(text($(el, '[data-dialog]'))).toContain('Delete “Winter looks”?')
    await click(el, need(el, '[data-dialog] [data-cancel]'))
    expect(backend.sent('DELETE', '/5')).toHaveLength(0)

    await click(el, button(el, 'delete'))
    await confirm(el)
    expect(backend.sent('DELETE', '/5')).toHaveLength(1)
    expect(shown(el)).toBe('This experience was deleted.')
    expect(eventsOf('vio-studio-deleted')).toEqual([{ experienceId: 5 }])
    expect(eventsOf('vio-studio-close')).toEqual([{ experienceId: 5, reason: 'deleted' }])
  })

  it('Back closes at once when nothing is unsaved, and asks when something is', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'close'))
    expect(eventsOf('vio-studio-close')).toEqual([{ experienceId: 5, reason: 'back' }])

    await type(el, titleInput(el), 'Not saved')
    await click(el, button(el, 'close'))
    expect(text($(el, '[data-dialog]'))).toContain('Leave without saving?')
    expect(eventsOf('vio-studio-close')).toHaveLength(1)
    // Escape = keep editing.
    need(el, '[data-dialog]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settled(el)
    expect($(el, '[data-dialog]')).toBeNull()
    expect(eventsOf('vio-studio-close')).toHaveLength(1)
    await click(el, button(el, 'close'))
    await confirm(el)
    expect(eventsOf('vio-studio-close')).toHaveLength(2)

    const noClose = await mountEditor({ noClose: true })
    expect($(noClose, '[data-action="close"]')).toBeNull()
  })
})

describe('vio-reel-editor — placement', () => {
  it('without `slots` there is no placement at all, and a save never sends a slot', async () => {
    const el = await mountEditor()
    expect($(el, '[data-placement]')).toBeNull()
    expect(shown(el)).not.toContain('Placement')
    await type(el, titleInput(el), 'Changed')
    await click(el, button(el, 'save'))
    expect(draftPuts()[0]!.body).not.toHaveProperty('slotId')
  })

  it('with `slots` a selector sets the experience’s slot; the choice travels with the save', async () => {
    const el = await mountEditor({
      slots: [
        { id: 71, name: 'article-196-reel-1', displayName: 'Article · reel' },
        { id: 72, name: 'front-reel' },
      ],
    })
    const select = need<HTMLSelectElement>(el, '[data-placement] select')
    expect(Array.from(select.options).map((o) => [o.value, text(o)])).toEqual([
      ['', 'No placement'],
      ['71', 'Article · reel'],
      ['72', 'front-reel'],
    ])
    expect(select.value).toBe('')
    select.value = '72'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settled(el)
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')
    await click(el, button(el, 'save'))
    expect(draftPuts()[0]!.body).toMatchObject({ slotId: 72, title: 'Winter looks' })
    expect($(el, '[data-unsaved]')).toBeNull()

    // Back to none lets go of the slot.
    select.value = ''
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settled(el)
    await click(el, button(el, 'save'))
    expect(draftPuts()[1]!.body).toMatchObject({ slotId: null })
    // An edit that does not touch the placement does not send it.
    await type(el, titleInput(el), 'Only the title')
    await click(el, button(el, 'save'))
    expect(draftPuts()[2]!.body).not.toHaveProperty('slotId')
  })

  it('a slot the host’s list does not have is still shown as the current one', async () => {
    backend.experience.slotId = 90
    backend.experience.slot = { id: 90, name: 'legacy-slot', platform: 'web' }
    const el = await mountEditor({ slots: [{ id: 71, name: 'front-reel' }] })
    const select = need<HTMLSelectElement>(el, '[data-placement] select')
    expect(select.value).toBe('90')
    expect(text(select.selectedOptions[0])).toBe('legacy-slot')
  })
})

describe('vio-reel-editor — uploading a video (straight to the provider, then polling)', () => {
  class FakeXHR {
    static instances: FakeXHR[] = []
    upload: { onprogress?: (e: unknown) => void } = {}
    method = ''
    url = ''
    body: FormData | null = null
    status = 0
    responseText = ''
    onload: () => void = () => {}
    onerror: () => void = () => {}
    onabort: () => void = () => {}
    constructor() {
      FakeXHR.instances.push(this)
    }
    open(method: string, url: string): void {
      this.method = method
      this.url = url
    }
    setRequestHeader(): void {}
    send(body: FormData): void {
      this.body = body
    }
    abort(): void {
      this.onabort()
    }
  }
  const polls = () => backend.sent('GET', '/5/media/9').length

  async function chooseFile(el: HTMLElement, row: HTMLElement, file: File): Promise<void> {
    const input = row.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settled(el)
  }

  beforeEach(() => {
    FakeXHR.instances = []
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    vi.useFakeTimers()
  })

  it('creates the media, sends the file to upload.url with progress, then reads the media every 5 s until it is ready', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'add-video'))
    const row = () => videoRows(el)[2]!
    const file = new File(['mp4'], 'clip_otono-final.mp4', { type: 'video/mp4' })
    await chooseFile(el, row(), file)

    expect(backend.sent('POST', '/5/media')).toEqual([{ method: 'POST', path: '/5/media', body: { kind: 'upload', name: 'clip_otono-final.mp4' } }])
    expect(FakeXHR.instances).toHaveLength(1)
    const xhr = FakeXHR.instances[0]!
    expect([xhr.method, xhr.url]).toEqual(['POST', 'https://upload.cf/9'])
    expect(xhr.body!.get('file')).toBe(file)
    // The default title becomes the file's name, and the id follows it.
    expect(labelled<HTMLInputElement>(el, 'Title of video 3').value).toBe('clip otono final')
    expect(text(row().querySelector('[data-video-id]'))).toBe('clip-otono-final')
    expect(text(row().querySelector('[data-media-status]'))).toBe('Uploading 0%')
    expect(row().querySelector<HTMLButtonElement>('[data-action="upload"]')!.disabled).toBe(true)

    xhr.upload.onprogress!({ lengthComputable: true, loaded: 1, total: 2 })
    await settled(el)
    expect(text(row().querySelector('[data-media-status]'))).toBe('Uploading 50%')
    expect(row().querySelector('progress')!.value).toBe(0.5)
    expect(polls()).toBe(0)

    xhr.status = 200
    xhr.onload()
    await settled(el)
    // First reading at once: still pending.
    expect(polls()).toBe(1)
    expect(text(row().querySelector('[data-media-status]'))).toBe('Processing…')
    await vi.advanceTimersByTimeAsync(4999)
    expect(polls()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(polls()).toBe(2)

    // The provider finished.
    Object.assign(backend.experience.media.find((m: any) => m.id === 9), {
      status: 'ready',
      playbackUrl: 'https://cf.x/9/manifest/video.m3u8',
      posterUrl: 'https://cf.x/9/thumb.jpg',
      durationSeconds: 8,
    })
    await vi.advanceTimersByTimeAsync(5000)
    await settled(el)
    expect(polls()).toBe(3)
    expect(text(row().querySelector('[data-media-status]'))).toBe('Ready 8 s')
    expect(text($(el, '[data-notice]'))).toBe('Video ready')
    expect(row().querySelector('.pick img')!.getAttribute('src')).toBe('https://cf.x/9/thumb.jpg')
    // No more polling once it is ready.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(polls()).toBe(3)

    // The new media travels in the save.
    await click(el, button(el, 'save'))
    expect((draftPuts()[0]!.body as any).draft.videos[2]).toMatchObject({ id: 'clip-otono-final', title: 'clip otono final', mediaId: 9 })
  })

  it('a provider that refuses the file, or uploads that are not set up, are said on the video', async () => {
    const el = await mountEditor()
    await chooseFile(el, videoRows(el)[1]!, new File(['x'], 'big.mp4'))
    FakeXHR.instances[0]!.status = 413
    FakeXHR.instances[0]!.responseText = 'too large'
    FakeXHR.instances[0]!.onload()
    await settled(el)
    expect(text(videoRows(el)[1]!.querySelector('[data-media-status]'))).toContain('Error: Upload failed (413): too large')
    expect(polls()).toBe(0)
    expect(eventsOf('vio-studio-error').at(-1)).toMatchObject({ action: 'media', error: { status: 413 } })
    // It can be tried again.
    expect(videoRows(el)[1]!.querySelector<HTMLButtonElement>('[data-action="upload"]')!.disabled).toBe(false)

    backend.on((r) => r.method === 'POST' && r.path === '/5/media', new StudioError(503, { message: 'Video uploads are not configured on this environment', code: 'MEDIA_UPLOADS_NOT_CONFIGURED' }), { once: true })
    await chooseFile(el, videoRows(el)[0]!, new File(['x'], 'a.mp4'))
    expect(text(videoRows(el)[0]!.querySelector('[data-media-status]'))).toContain('Video uploads are not set up here. Paste a URL instead.')
    expect(FakeXHR.instances).toHaveLength(1)
  })

  it('a video the provider could not process says the provider’s reason', async () => {
    const el = await mountEditor()
    await chooseFile(el, videoRows(el)[1]!, new File(['x'], 'broken.mp4'))
    Object.assign(backend.experience.media.find((m: any) => m.id === 9), { status: 'error', errorText: 'ERR_INVALID_FILE' })
    FakeXHR.instances[0]!.status = 200
    FakeXHR.instances[0]!.onload()
    await settled(el)
    expect(text(videoRows(el)[1]!.querySelector('[data-media-status]'))).toBe('Error: ERR_INVALID_FILE')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(polls()).toBe(1)
  })

  it('a media still pending when the editor opens is followed until it is ready, and the polling stops with the editor', async () => {
    backend.experience.media[1] = { ...backend.experience.media[1], provider: 'cloudflare-stream', status: 'pending', playbackUrl: null, durationSeconds: null }
    const el = await mountEditor()
    const second = () => videoRows(el)[1]!
    expect(text(second().querySelector('[data-media-status]'))).toBe('Processing…')
    expect(backend.sent('GET', '/5/media/2')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(backend.sent('GET', '/5/media/2')).toHaveLength(2)

    Object.assign(backend.experience.media[1], { status: 'ready', playbackUrl: 'https://cf.x/2/manifest/video.m3u8', durationSeconds: 6 })
    await vi.advanceTimersByTimeAsync(5000)
    await settled(el)
    expect(text(second().querySelector('[data-media-status]'))).toBe('Ready 6 s')
    // Followed quietly: nobody asked for this one just now.
    expect($(el, '[data-notice]')!.textContent).toBe('')

    // Another editor, closed while its media is still processing: no timer is left behind.
    backend.experience.media[1].status = 'pending'
    const other = await mountEditor()
    const before = backend.sent('GET', '/5/media/2').length
    other.remove()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(backend.sent('GET', '/5/media/2')).toHaveLength(before)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('vio-reel-editor — the preview is the real <vio-reel>', () => {
  class FakeIntersectionObserver {
    observe(): void {}
    disconnect(): void {}
    unobserve(): void {}
  }

  it('without Vio initialised on the page it explains what is missing instead of showing a broken reel', async () => {
    const el = await mountEditor()
    await click(el, button(el, 'preview'))
    expect(text($(el, '[data-preview-nosdk]'))).toContain('Vio.init({ apiKey })')
    expect($(el, 'vio-reel')).toBeNull()
    expect(backend.requests.filter((r) => r.query?.preview)).toEqual([])
    // Close gives the focus back.
    await click(el, need(el, '[data-preview] [data-cancel]'))
    expect($(el, '[data-preview]')).toBeNull()
  })

  it('tells the host first (vio-studio-preview): one that takes it shows its own preview and the dialog stays closed', async () => {
    const el = await mountEditor()
    const asked: Array<Record<string, unknown>> = []
    const take = (e: Event) => {
      asked.push((e as CustomEvent).detail)
      e.preventDefault()
    }
    el.addEventListener('vio-studio-preview', take)
    await click(el, button(el, 'preview'))
    await settled(el)
    expect(asked).toEqual([{ experienceId: 5 }])
    expect($(el, '[data-preview]')).toBeNull()
    expect(backend.requests.filter((r) => r.query?.preview)).toEqual([])

    // A host that only listens gets the dialog as before.
    el.removeEventListener('vio-studio-preview', take)
    el.addEventListener('vio-studio-preview', (e) => asked.push((e as CustomEvent).detail))
    await click(el, button(el, 'preview'))
    await settled(el)
    expect(asked).toHaveLength(2)
    expect($(el, '[data-preview]')).not.toBeNull()
  })

  it('with Vio initialised, <vio-reel> gets the draft the service resolved as its `experience` and plays it', async () => {
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    Vio.init({ apiKey: 'surface-public-key', eventsBase: 'https://events.test' })
    const getByIds = vi.fn().mockResolvedValue([{ id: 416052, brand: 'Careless', title: 'Careless tights', price: { amount: 299, currency_code: 'NOK' }, images: [], variants: [] }])
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds } } } as any)

    const el = await mountEditor()
    await click(el, button(el, 'preview'))
    await settled(el)
    expect(backend.requests.filter((r) => r.query?.preview)).toEqual([{ method: 'GET', path: '/5', query: { preview: 'draft' } }])

    const reel = need<HTMLElement & { experience: unknown }>(el, '[data-preview] vio-reel')
    expect(customElements.get('vio-reel')).toBeDefined()
    expect(reel.experience).toEqual(backend.previewDocument())
    // A known slot name of its own — never a page's `reel-N` — and no campaign claimed for it.
    expect(reel.getAttribute('vio-slot')).toBe('vio-studio-preview')
    expect(reel.hasAttribute('vio-campaign')).toBe(false)
    // Under this dialog a product page, a cart or a checkout would not be seen: the reel opens none.
    expect(reel.hasAttribute('no-shell')).toBe(true)
    // The real element rendered the draft: the first of its two videos, with its product.
    for (let i = 0; i < 4; i++) await settled(reel)
    const view = (reel as unknown as { renderRoot: ShadowRoot }).renderRoot
    expect(view.querySelectorAll('video')).toHaveLength(1)
    expect(text(view.querySelector('.pos'))).toContain('1/2')
    expect(Vio.commerceFor).toHaveBeenCalledWith(1338, { campaignId: 77 })
    // The card says the brand once: on its own line, not again at the start of the name.
    expect(text(view.querySelector('.card .b'))).toBe('Careless')
    expect(text(view.querySelector('.card .n'))).toBe('Tights')
    // Covering the screen, the reel goes over this dialog, not under it.
    expect(reel.style.getPropertyValue('--vio-reel-z')).toContain('--vio-studio-z')

    await click(el, need(el, '[data-preview] [data-cancel]'))
    expect($(el, 'vio-reel')).toBeNull()
  })

  it('a draft that cannot be resolved yet (a video without a ready file) says so', async () => {
    Vio.init({ apiKey: 'surface-public-key', eventsBase: 'https://events.test' })
    backend.on(
      (r) => r.query?.preview === 'draft',
      new StudioError(400, { message: 'Video look-2 has no ready media', code: 'MEDIA_NOT_READY', details: { videoId: 'look-2', mediaId: 2, status: 'pending' } }),
    )
    const el = await mountEditor()
    await click(el, button(el, 'preview'))
    await settled(el)
    expect(text($(el, '[data-preview-error]'))).toContain('The video “look-2” has no ready video file yet.')
    expect($(el, 'vio-reel')).toBeNull()
    expect(eventsOf('vio-studio-error').at(-1)).toMatchObject({ action: 'preview', error: { code: 'MEDIA_NOT_READY' } })
  })

  it('on a page that declares another campaign, the preview’s reel names the experience’s own so it still shows', async () => {
    Vio.init({ apiKey: 'surface-public-key', eventsBase: 'https://events.test' })
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(Vio, 'commerceFor').mockReturnValue({ channel: { product: { getByIds: vi.fn().mockResolvedValue([]) } } } as any)
    document.body.setAttribute('data-vio-campaign', '12')
    try {
      const el = await mountEditor()
      await click(el, button(el, 'preview'))
      await settled(el)
      const reel = need(el, '[data-preview] vio-reel')
      expect(reel.getAttribute('vio-campaign')).toBe('77')
      for (let i = 0; i < 4; i++) await settled(reel)
      expect(text((reel as unknown as { renderRoot: ShadowRoot }).renderRoot.querySelector('.pos'))).toContain('1/2')
    } finally {
      document.body.removeAttribute('data-vio-campaign')
    }
  })
})

describe('vio-reel-editor — language and host changes', () => {
  it('lang="nb": the UI is in Norwegian', async () => {
    const el = await mountEditor({ lang: 'nb', slots: [] })
    expect(text(button(el, 'save'))).toBe('Lagre utkast')
    expect(text(button(el, 'publish'))).toBe('Publiser')
    expect(text(button(el, 'preview'))).toBe('Forhåndsvis')
    expect(text($(el, '[data-status-badge]'))).toBe('Publisert · r1')
    expect(text($(el, '[data-unpublished]'))).toBe('Upubliserte endringer')
    expect(text($(el, '[data-videos] h2'))).toBe('Videoer')
    expect(text($(el, '[data-selected-video] h2'))).toBe('Valgt video · Look 1')
    expect(text($(el, '[data-placement]'))).toContain('Plassering')
    expect(text($(el, '[data-cues] h3'))).toContain('Tidsmerker')
    expect(labelled<HTMLInputElement>(el, 'Tittel på video 1').value).toBe('Look 1')
    await type(el, titleInput(el), '')
    expect(text($(el, '[data-unsaved]'))).toBe('Ikke lagret')
    await click(el, button(el, 'save'))
    expect(text(need(el, '.bar-main'))).toContain('Gi reelen en tittel.')
    // The language can change while it is open.
    el.lang = 'en'
    await settled(el)
    expect(text(button(el, 'save'))).toBe('Save draft')
  })

  it('a host that hands a new transport object does not make the editor reload or lose its changes', async () => {
    const el = await mountEditor()
    await type(el, titleInput(el), 'Work in progress')
    const second = new FakeBackend(backend.experience)
    el.transport = second.transport
    await settled(el)
    expect(titleInput(el).value).toBe('Work in progress')
    expect(second.requests).toEqual([])
    // What comes next goes through the new one.
    await click(el, button(el, 'save'))
    expect(second.sent('PUT', '/5/draft')).toHaveLength(1)
    expect(draftPuts()).toHaveLength(0)
  })

  it('another experience id loads that experience', async () => {
    const el = await mountEditor()
    const other = rawExperience({ id: 8, title: 'Summer looks', version: 1 })
    backend.on((r) => r.path === '/8', other)
    backend.on((r) => r.path === '/8/catalog', [])
    el.experienceId = 8
    await settled(el)
    expect(titleInput(el).value).toBe('Summer looks')
    expect(backend.sent('GET', '/8')).toHaveLength(1)
  })
})

describe('vio-reel-editor — whose reel it is and what its texts say (Angelo, 2026-12-10)', () => {
  const saved = () => (draftPuts().at(-1)!.body as { draft: { brand: unknown; labels: unknown; videos: Array<{ id: string; brand: unknown }> } }).draft
  const field = (el: HTMLElement, selector: string) => need<HTMLInputElement>(el, selector)
  const check = async (el: VioReelEditor, input: HTMLInputElement, on: boolean) => {
    input.checked = on
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await el.updateComplete
  }

  it('brand: empty is the brand’s own from its Vio profile; a name and an avatar are saved with the draft and published with it', async () => {
    const el = await mountEditor()
    const name = () => field(el, '[data-brand] [data-brand-name]')
    const avatar = () => field(el, '[data-brand] [data-brand-avatar]')
    expect(text(need(el, '[data-brand]'))).toContain('Leave them empty to use the brand’s own name and logo from its Vio profile')
    expect(name().value).toBe('')
    expect(name().placeholder).toBe('From the brand’s Vio profile')
    expect(avatar().value).toBe('')
    expect($(el, '[data-brand] [data-avatar-preview]')).toBeNull()

    await type(el, name(), ' Vendela Kirsebom ')
    await type(el, avatar(), 'https://cdn.x/vk.png')
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')
    // The image is shown as readers will see it, round.
    expect(need(el, '[data-brand] [data-avatar-preview] img').getAttribute('src')).toBe('https://cdn.x/vk.png')
    await click(el, button(el, 'save'))
    expect(saved().brand).toEqual({ name: 'Vendela Kirsebom', logoUrl: 'https://cdn.x/vk.png' })
    expect($(el, '[data-unsaved]')).toBeNull()
    expect(name().value).toBe('Vendela Kirsebom')

    // Emptied again: nothing is said, the brand's own comes back.
    await type(el, name(), '')
    await type(el, avatar(), '')
    await click(el, button(el, 'save'))
    expect(saved().brand).toEqual({ name: null, logoUrl: null })
  })

  it('brand: an avatar that is not https is said next to its field and nothing is sent', async () => {
    const el = await mountEditor()
    await type(el, field(el, '[data-brand] [data-brand-avatar]'), 'http://cdn.x/vk.png')
    expect(text(need(el, '[data-brand] .field-error'))).toBe('The image must be an https URL.')
    expect($(el, '[data-brand] [data-avatar-preview]')).toBeNull()
    await click(el, button(el, 'save'))
    expect(draftPuts()).toHaveLength(0)
  })

  it('a video of another brand says its own; emptied, it is the reel’s again', async () => {
    const el = await mountEditor()
    const fold = () => need<HTMLDetailsElement>(el, '[data-video-brand]')
    expect(fold().open).toBe(false)
    expect(text(fold())).toContain('This video is of another brand')
    await type(el, labelled<HTMLInputElement>(el, 'Brand name of Look 1'), 'NUDE Beauty')
    await click(el, button(el, 'save'))
    expect(saved().videos.map((v) => [v.id, v.brand])).toEqual([
      ['look-1', { name: 'NUDE Beauty', logoUrl: null }],
      ['look-2', null],
    ])
    // Said: the fold stays open on it.
    expect(fold().open).toBe(true)
    expect(labelled<HTMLInputElement>(el, 'Brand name of Look 1').value).toBe('NUDE Beauty')

    await type(el, labelled<HTMLInputElement>(el, 'Brand name of Look 1'), '')
    await click(el, button(el, 'save'))
    expect(saved().videos.map((v) => v.brand)).toEqual([null, null])
  })

  it('texts: an empty field is the player’s own text, shown as what it would say; a text is saved as written', async () => {
    const el = await mountEditor()
    const input = (key: string) => field(el, `[data-texts] [data-text="${key}"]`)
    expect(['products', 'cue', 'sale', 'freeShipping'].map((key) => input(key).placeholder)).toEqual(['Direkte kjøp', 'I videoen nå', 'Salg', 'Gratis frakt'])
    expect(['products', 'cue', 'sale', 'freeShipping'].map((key) => input(key).value)).toEqual(['', '', '', ''])
    expect(text(need(el, '[data-texts]'))).toContain('Write {percent} where the discount goes')

    await type(el, input('sale'), ' −{percent} % ')
    await type(el, input('products'), 'Shop the look')
    await click(el, button(el, 'save'))
    expect(saved().labels).toEqual({ products: 'Shop the look', cue: null, sale: '−{percent} %', freeShipping: null })

    await type(el, input('products'), '')
    await click(el, button(el, 'save'))
    expect(saved().labels).toEqual({ products: null, cue: null, sale: '−{percent} %', freeShipping: null })
  })

  it('texts: «Hide» is a text that is not shown — saved as empty, its field off; unticked, the player’s own again', async () => {
    const el = await mountEditor()
    const input = () => field(el, '[data-texts] [data-text="freeShipping"]')
    const hide = () => field(el, '[data-texts] [data-text-hide="freeShipping"]')
    expect(hide().checked).toBe(false)
    expect(hide().getAttribute('aria-label')).toBe('Hide: Free shipping tag')
    await check(el, hide(), true)
    expect(input().disabled).toBe(true)
    expect(input().placeholder).toBe('')
    await click(el, button(el, 'save'))
    expect(saved().labels).toEqual({ products: null, cue: null, sale: null, freeShipping: '' })
    expect(hide().checked).toBe(true)

    await check(el, hide(), false)
    expect(input().disabled).toBe(false)
    expect(input().placeholder).toBe('Gratis frakt')
    await click(el, button(el, 'save'))
    expect(saved().labels).toEqual({ products: null, cue: null, sale: null, freeShipping: null })
  })

  it('opens with what the draft already says', async () => {
    const raw = rawExperience()
    raw.draft.brand = { name: 'Vendela Kirsebom', logoUrl: 'https://cdn.x/vk.png' }
    raw.draft.labels = { products: null, cue: 'Vises nå', sale: '', freeShipping: null }
    raw.draft.videos[0].brand = { name: 'NUDE Beauty', logoUrl: null }
    backend = new FakeBackend(raw)
    const el = await mountEditor()
    expect(field(el, '[data-brand] [data-brand-name]').value).toBe('Vendela Kirsebom')
    expect(field(el, '[data-brand] [data-brand-avatar]').value).toBe('https://cdn.x/vk.png')
    expect(field(el, '[data-texts] [data-text="cue"]').value).toBe('Vises nå')
    expect(field(el, '[data-texts] [data-text-hide="sale"]').checked).toBe(true)
    expect(need<HTMLDetailsElement>(el, '[data-video-brand]').open).toBe(true)
    expect(labelled<HTMLInputElement>(el, 'Brand name of Look 1').value).toBe('NUDE Beauty')
    // Nothing was touched: nothing to save.
    expect($(el, '[data-unsaved]')).toBeNull()
  })

  it('the texts the editor shows for an empty field are the ones the reel says by itself', async () => {
    const { PLAYER_TEXTS } = await import('../draft.js')
    await import('../../ui/components/vio-reel.js')
    const reel = document.createElement('vio-reel') as HTMLElement & Record<string, string>
    expect(PLAYER_TEXTS).toEqual({ products: reel.productsLabel, cue: reel.cueLabel, sale: reel.saleLabel, freeShipping: reel.freeShippingLabel })
  })

  it('in Norwegian', async () => {
    const el = await mountEditor({ lang: 'nb' })
    expect(text(need(el, '[data-brand] summary'))).toBe('Merke')
    expect(text(need(el, '[data-texts] summary'))).toBe('Tekster')
    expect(need(el, '[data-texts] [data-text-hide="sale"]').getAttribute('aria-label')).toBe('Skjul: Salgsmerke')
  })
})
