// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StudioError } from '../errors.js'
import { registerVioStudio } from '../elements.js'
import { FakeBackend, rawExperience } from '../test-backend.js'
import type { VioReelEditor } from './vio-reel-editor.js'
import type { VioReelStudio } from './vio-reel-studio.js'

/**
 * `<vio-reel-studio>`: the experiences of a campaign, a new one, and the
 * editor of the one that is open, in place.
 */

registerVioStudio()

let backend: FakeBackend
const events: Array<{ type: string; detail: any }> = []
const EVENT_NAMES = ['vio-studio-saved', 'vio-studio-deleted', 'vio-studio-error', 'vio-studio-close']
const onEvent = (e: Event) => events.push({ type: e.type, detail: (e as CustomEvent).detail })

async function settled(el: HTMLElement): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await new Promise<void>((r) => setTimeout(r, 0))
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete
  }
}

async function mountStudio(props: Record<string, unknown> = {}): Promise<VioReelStudio> {
  const el = document.createElement('vio-reel-studio') as VioReelStudio
  Object.assign(el, { transport: backend.transport, campaignId: 77, ...props })
  document.body.appendChild(el)
  await settled(el)
  return el
}

const $ = <T extends HTMLElement = HTMLElement>(el: HTMLElement, selector: string): T | null => el.shadowRoot!.querySelector<T>(selector)
const $$ = <T extends HTMLElement = HTMLElement>(el: HTMLElement, selector: string): T[] => Array.from(el.shadowRoot!.querySelectorAll<T>(selector))
const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim()
const editorOf = (el: HTMLElement) => $<VioReelEditor>(el, 'vio-reel-editor')

async function create(el: HTMLElement, title: string): Promise<void> {
  const input = $<HTMLInputElement>(el, '[data-field="new-title"]')!
  input.value = title
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settled(el)
  $<HTMLFormElement>(el, '[data-create]')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
  await settled(el)
}

beforeEach(() => {
  backend = new FakeBackend()
  backend.list = [
    rawExperience(),
    rawExperience({ id: 6, title: 'Spring looks', publishedRevision: null, createdAt: '2026-11-06T11:00:00.000Z', draft: { schemaVersion: 1, theme: {}, videos: [] } }),
  ]
  events.length = 0
  for (const name of EVENT_NAMES) document.addEventListener(name, onEvent)
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
})

afterEach(() => {
  for (const name of EVENT_NAMES) document.removeEventListener(name, onEvent)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('vio-reel-studio', () => {
  it('lists the experiences of the campaign, newest first: title, draft or published, how many videos', async () => {
    const el = await mountStudio()
    expect(backend.requests).toEqual([{ method: 'GET', path: '', query: { campaignId: 77 } }])
    const rows = $$(el, '[data-experience]')
    expect(rows.map((r) => r.dataset.experience)).toEqual(['6', '5'])
    expect(text(rows[0])).toContain('Spring looks')
    expect(text(rows[0]!.querySelector('.badge'))).toBe('Draft')
    expect(text(rows[0])).toContain('0 videos')
    expect(text(rows[1])).toContain('Winter looks')
    expect(text(rows[1]!.querySelector('.badge'))).toBe('Published · r1')
    expect(text(rows[1])).toContain('2 videos')
    expect(editorOf(el)).toBeNull()
  })

  it('without a transport it says how to connect it; an empty campaign invites to create the first', async () => {
    const bare = await mountStudio({ transport: null })
    expect(text(bare.shadowRoot!.querySelector('p'))).toContain('set its `transport` property')
    backend.list = []
    const empty = await mountStudio()
    expect(text($(empty, '[data-list-empty]'))).toBe('No experiences yet. Create the first one.')
  })

  it('a new experience asks for a title, is created in the campaign and opens in the editor', async () => {
    const el = await mountStudio({ slots: [{ id: 71, name: 'front-reel' }], lang: 'en' })
    // No title: said, nothing sent.
    await create(el, '   ')
    expect(text($(el, '[data-create-error]'))).toBe('Give the experience a title.')
    expect(backend.sent('POST', '')).toHaveLength(0)

    backend.on((r) => r.path === '/6' && r.method === 'GET', rawExperience({ id: 6, title: 'Autumn looks', version: 1, publishedRevision: null, revisions: [], media: [], draft: { schemaVersion: 1, theme: {}, videos: [] } }))
    backend.on((r) => r.path === '/6/catalog', [])
    await create(el, '  Autumn looks ')
    expect(backend.sent('POST', '')).toEqual([{ method: 'POST', path: '', body: { campaignId: 77, title: 'Autumn looks' } }])

    // The editor, in place, on the new experience, with what the studio was given.
    const editor = editorOf(el)!
    expect(editor).toBeTruthy()
    expect(editor.experienceId).toBe(6)
    expect(editor.transport).toBe(backend.transport)
    expect(editor.slots).toEqual([{ id: 71, name: 'front-reel' }])
    expect($$(el, '[data-experience]')).toHaveLength(0)
    await settled(editor)
    expect(editor.shadowRoot!.querySelector<HTMLInputElement>('[data-field="title"]')!.value).toBe('Autumn looks')
    expect(editor.shadowRoot!.querySelector('[data-placement]')).toBeTruthy()
    expect(el.experienceId).toBe(6)
  })

  it('opening one shows its editor in place; Back returns to the list, read again', async () => {
    const el = await mountStudio()
    $$(el, '[data-experience="5"] button')[0]!.click()
    await settled(el)
    const editor = editorOf(el)!
    await settled(editor)
    expect(editor.shadowRoot!.querySelector<HTMLInputElement>('[data-field="title"]')!.value).toBe('Winter looks')

    // Someone renames it meanwhile: the list shows it once we are back.
    backend.list![0]!.title = 'Winter looks (renamed)'
    editor.shadowRoot!.querySelector<HTMLElement>('[data-action="close"]')!.click()
    await settled(el)
    expect(editorOf(el)).toBeNull()
    expect(el.experienceId).toBe(0)
    expect(backend.sent('GET', '')).toHaveLength(2)
    expect(text($(el, '[data-experience="5"]'))).toContain('Winter looks (renamed)')
    // The way back is also told to the host.
    expect(events.filter((e) => e.type === 'vio-studio-close').map((e) => e.detail)).toEqual([{ experienceId: 5, reason: 'back' }])
  })

  it('the editor’s events reach the host through the studio, and a deleted experience leaves the list', async () => {
    const el = await mountStudio()
    $$(el, '[data-experience="5"] button')[0]!.click()
    await settled(el)
    const editor = editorOf(el)!
    await settled(editor)
    const root = editor.shadowRoot!
    const title = root.querySelector<HTMLInputElement>('[data-field="title"]')!
    title.value = 'Saved from the studio'
    title.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    await settled(editor)
    root.querySelector<HTMLElement>('[data-action="save"]')!.click()
    await settled(editor)
    expect(events.filter((e) => e.type === 'vio-studio-saved')).toHaveLength(1)

    backend.list = [backend.list![1]!]
    root.querySelector<HTMLElement>('[data-action="delete"]')!.click()
    await settled(editor)
    root.querySelector<HTMLElement>('[data-dialog] [data-confirm]')!.click()
    await settled(el)
    expect(events.filter((e) => e.type === 'vio-studio-deleted').map((e) => e.detail)).toEqual([{ experienceId: 5 }])
    expect(editorOf(el)).toBeNull()
    expect($$(el, '[data-experience]').map((r) => r.dataset.experience)).toEqual(['6'])
  })

  it('lang reaches the editor, and the list speaks it too', async () => {
    const el = await mountStudio({ lang: 'nb' })
    expect(text($(el, 'h2'))).toBe('Reels')
    expect(text($(el, '[data-action="create"]'))).toBe('Opprett reel')
    expect(text($(el, '[data-experience="6"] .badge'))).toBe('Utkast')
    expect(text($(el, '[data-experience="5"]'))).toContain('2 videoer')
    $$(el, '[data-experience="5"] button')[0]!.click()
    await settled(el)
    const editor = editorOf(el)!
    await settled(editor)
    expect(editor.lang).toBe('nb')
    expect(text(editor.shadowRoot!.querySelector('[data-action="save"]'))).toBe('Lagre utkast')
  })

  it('a list that cannot be read says so, reports it and can be tried again; a create the service refuses is said at the form', async () => {
    backend.on((r) => r.path === '' && r.method === 'GET', new StudioError(401, { message: 'Invalid editor session', code: 'EDITOR_SESSION_INVALID' }), { once: true })
    const el = await mountStudio()
    expect(text($(el, '[data-list-error]'))).toContain('Your editing session is not valid')
    expect(events.find((e) => e.type === 'vio-studio-error')!.detail).toMatchObject({ action: 'list', experienceId: null, error: { status: 401, code: 'EDITOR_SESSION_INVALID' } })
    $<HTMLElement>(el, '[data-list-error] + p button')!.click()
    await settled(el)
    expect($$(el, '[data-experience]')).toHaveLength(2)

    backend.on((r) => r.path === '' && r.method === 'POST', new StudioError(404, { message: 'Campaign not found' }), { once: true })
    await create(el, 'Somewhere else')
    expect(text($(el, '[data-create-error]'))).toBe('Campaign not found')
    expect(editorOf(el)).toBeNull()
  })

  it('without a campaign it lists what the session can see, and says a campaign is needed to create', async () => {
    const el = await mountStudio({ campaignId: 0 })
    expect(backend.requests[0]).toEqual({ method: 'GET', path: '', query: {} })
    await create(el, 'No campaign')
    expect(text($(el, '[data-create-error]'))).toContain('campaign-id')
    expect(backend.sent('POST', '')).toHaveLength(0)
  })
})
