// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vio } from '../../core/client.js'
import { Configuration } from '../../core/configuration.js'
import { registerVioStudio } from '../elements.js'
import { FakeBackend, rawExperience } from '../test-backend.js'
import type { StudioRequest } from '../client.js'
import type { VioReelEditor } from './vio-reel-editor.js'

/**
 * `<vio-reel-editor>` and the A/B test of the player (Angelo, 2026-12-10):
 * «Player» is one choice — «Full screen», «Standard» or, where the host
 * allows tests (`allow-experiments`: the Vio team's dashboard), «A/B test»:
 * readers split 50/50 in two halves, each with one of those players.
 *
 * Its own file: the reel of its preview is a stand-in that keeps what it is given.
 */

class StandInReel extends HTMLElement {
  experience: unknown = null
}
if (!customElements.get('vio-reel')) customElements.define('vio-reel', StandInReel)

registerVioStudio()

let backend: FakeBackend

async function settled(el: HTMLElement): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await new Promise<void>((r) => setTimeout(r, 0))
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete
  }
}
async function mountEditor(props: Record<string, unknown> = {}): Promise<VioReelEditor> {
  const el = document.createElement('vio-reel-editor') as VioReelEditor
  Object.assign(el, { transport: backend.transport, experienceId: 5, ...props })
  document.body.appendChild(el)
  await settled(el)
  return el
}

const $ = <T extends HTMLElement = HTMLElement>(el: HTMLElement, selector: string): T | null => el.shadowRoot!.querySelector<T>(selector)
const need = <T extends HTMLElement = HTMLElement>(el: HTMLElement, selector: string): T => {
  const found = $<T>(el, selector)
  if (!found) throw new Error(`not found: ${selector}`)
  return found
}
const text = (node: Element | null | undefined): string => (node?.textContent ?? '').replace(/\s+/g, ' ').trim()
const button = (el: HTMLElement, action: string) => need<HTMLButtonElement>(el, `[data-action="${action}"]`)
async function click(el: HTMLElement, target: HTMLElement): Promise<void> {
  target.click()
  await settled(el)
}
const confirm = (el: HTMLElement) => click(el, need(el, '[data-dialog] [data-confirm]'))
/** The radio of a choice: `fullscreen`, `standard`, `split` — and of when full screen opens: `load`, `view`. */
const choice = (el: HTMLElement, name: string) => need<HTMLInputElement>(el, `[data-player-choice="${name}"]`)
const opening = (el: HTMLElement, mode: string) => need<HTMLInputElement>(el, `[data-player-mode="${mode}"]`)
async function choose(el: HTMLElement, radio: HTMLInputElement): Promise<void> {
  radio.checked = true
  radio.dispatchEvent(new Event('change', { bubbles: true }))
  await settled(el)
}
const half = (el: HTMLElement, letter: 'a' | 'b') => need<HTMLSelectElement>(el, `[data-split-half="${letter}"]`)
async function give(el: HTMLElement, letter: 'a' | 'b', mode: 'load' | 'view' | 'off'): Promise<void> {
  const select = half(el, letter)
  select.value = mode
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await settled(el)
}
const halves = (el: HTMLElement) => [half(el, 'a').value, half(el, 'b').value]
const chosen = (el: HTMLElement) => ['fullscreen', 'standard', 'split'].filter((name) => $<HTMLInputElement>(el, `[data-player-choice="${name}"]`)?.checked)
const draftPuts = (): StudioRequest[] => backend.sent('PUT', '/5/draft')
const savedDraft = () => (draftPuts().at(-1)!.body as { draft: { player: unknown; experiment?: { id: string; variants: unknown[] } } }).draft
const ON_LOAD = { fullscreen: true, opens: 'load' }
const WHEN_REACHED = { fullscreen: true, opens: 'view' }
const STANDARD = { fullscreen: false, opens: 'load' }
const NEW_ID = /^ab-\d{8}-[a-z0-9]{6}$/

/** An experience whose saved draft already runs a test. */
const running = (experiment: unknown = { id: 'ab-20261201-saved1', variants: [{ id: 'a', weight: 50, player: ON_LOAD }, { id: 'b', weight: 50, player: STANDARD }] }) => {
  const exp = rawExperience()
  return rawExperience({ draft: { ...exp.draft, experiment } })
}

beforeEach(() => {
  backend = new FakeBackend()
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: vi.fn().mockResolvedValue(undefined) })
  Object.defineProperty(HTMLMediaElement.prototype, 'pause', { configurable: true, value: vi.fn() })
  Object.defineProperty(HTMLMediaElement.prototype, 'load', { configurable: true, value: vi.fn() })
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  document.body.innerHTML = ''
  Configuration.reset()
  vi.restoreAllMocks()
})

describe('vio-reel-editor — «A/B test» is the host’s to offer (`allow-experiments`)', () => {
  it('without it: «Full screen» and «Standard» only', async () => {
    const el = await mountEditor()
    expect(el.allowExperiments).toBe(false)
    expect($(el, '[data-player-choice="split"]')).toBeNull()
    expect($(el, '[data-split]')).toBeNull()
    expect(text(need(el, '[data-player-settings]'))).not.toContain('A/B test')
    expect(chosen(el)).toEqual(['fullscreen'])
  })

  it('the attribute turns it on: a third choice, next to the two', async () => {
    const el = document.createElement('vio-reel-editor') as VioReelEditor
    el.setAttribute('allow-experiments', '')
    Object.assign(el, { transport: backend.transport, experienceId: 5 })
    document.body.appendChild(el)
    await settled(el)
    expect(el.allowExperiments).toBe(true)
    const settings = text(need(el, '[data-player-settings]'))
    for (const label of ['Full screen', 'On load', 'When the reader reaches it', 'Standard', 'A/B test']) expect(settings).toContain(label)
    expect(chosen(el)).toEqual(['fullscreen'])
    expect(opening(el, 'load').checked).toBe(true)
    // Not chosen: no halves to set yet.
    expect($(el, '[data-split]')).toBeNull()
  })

  it('`<vio-reel-studio allow-experiments>` hands it to its editor', async () => {
    const studio = document.createElement('vio-reel-studio') as HTMLElement & { updateComplete: Promise<unknown> }
    studio.setAttribute('allow-experiments', '')
    Object.assign(studio, { transport: backend.transport, campaignId: 12, experienceId: 5 })
    document.body.appendChild(studio)
    await settled(studio)
    const editor = studio.shadowRoot!.querySelector('vio-reel-editor') as VioReelEditor
    expect(editor.allowExperiments).toBe(true)
    studio.removeAttribute('allow-experiments')
    await settled(studio)
    expect(editor.allowExperiments).toBe(false)
  })

  it('an editor that does not set tests leaves a running one alone: it says so, and saving a change keeps the test', async () => {
    backend = new FakeBackend(running())
    const el = await mountEditor()
    expect($(el, '[data-player-choice="split"]')).toBeNull()
    expect(text(need(el, '[data-split-running]'))).toContain('An A/B test is running on this reel')
    // The draft's own player can still be set: it is what readers get when the test ends.
    await choose(el, choice(el, 'standard'))
    await click(el, button(el, 'save'))
    expect(savedDraft().player).toEqual({ fullscreen: false, opens: 'load' })
    expect(savedDraft().experiment).toMatchObject({ id: 'ab-20261201-saved1', variants: [{ id: 'a' }, { id: 'b' }] })
  })
})

describe('vio-reel-editor — the split: two halves, 50/50, each with its player', () => {
  it('«A/B test»: half A full screen on load, half B standard — saved with the draft, published, and the history says what each half got', async () => {
    const el = await mountEditor({ allowExperiments: true })
    await choose(el, choice(el, 'split'))
    expect(chosen(el)).toEqual(['split'])
    // No single player is the one chosen any more.
    expect(opening(el, 'load').checked).toBe(false)
    expect(halves(el)).toEqual(['load', 'off'])
    expect(Array.from(half(el, 'a').options).map((o) => o.textContent?.trim())).toEqual(['Full screen (on load)', 'Full screen (when reached)', 'Standard'])
    expect(text(need(el, '[data-split-share]'))).toContain('50/50')
    // The split has no control: it is always half and half.
    expect($(el, '[data-split] input')).toBeNull()
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')

    await click(el, button(el, 'save'))
    const sent = savedDraft()
    expect(sent.experiment).toEqual({
      id: expect.stringMatching(NEW_ID),
      variants: [
        { id: 'a', weight: 50, player: ON_LOAD },
        { id: 'b', weight: 50, player: STANDARD },
      ],
    })
    // The draft's own player stays what it was.
    expect(sent.player).toEqual(ON_LOAD)
    expect($(el, '[data-unsaved]')).toBeNull()
    expect(chosen(el)).toEqual(['split'])

    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(text(need(el, '[data-revision="2"]'))).toContain('A/B test: Full screen (on load) / Standard')
    expect(text(need(el, '[data-revision="1"]'))).toContain('full screen on load')
    expect(text(need(el, '[data-revision="1"]'))).not.toContain('A/B test')
  })

  it('a half that gets something else makes it another test — a new id; back to the saved halves, it is the saved test again and nothing is unsaved', async () => {
    backend = new FakeBackend(running())
    const el = await mountEditor({ allowExperiments: true })
    expect(chosen(el)).toEqual(['split'])
    expect(halves(el)).toEqual(['load', 'off'])
    expect($(el, '[data-unsaved]')).toBeNull()

    await give(el, 'b', 'view')
    expect(halves(el)).toEqual(['load', 'view'])
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')
    await give(el, 'b', 'off')
    expect($(el, '[data-unsaved]')).toBeNull()

    await give(el, 'a', 'view')
    await click(el, button(el, 'save'))
    const sent = savedDraft().experiment!
    expect(sent.id).toMatch(NEW_ID)
    expect(sent.id).not.toBe('ab-20261201-saved1')
    expect(sent.variants).toEqual([
      { id: 'a', weight: 50, player: WHEN_REACHED },
      { id: 'b', weight: 50, player: STANDARD },
    ])
    // What was just saved is the saved test now: changed and taken back, it keeps that id.
    await give(el, 'b', 'load')
    await give(el, 'b', 'off')
    expect($(el, '[data-unsaved]')).toBeNull()
    await give(el, 'b', 'load')
    await click(el, button(el, 'save'))
    expect(savedDraft().experiment!.id).not.toBe(sent.id)
  })

  it('both halves the same: said, not refused', async () => {
    const el = await mountEditor({ allowExperiments: true })
    await choose(el, choice(el, 'split'))
    expect($(el, '[data-split-same]')).toBeNull()
    await give(el, 'b', 'load')
    expect(text(need(el, '[data-split-same]'))).toContain('nothing to compare')
    await give(el, 'b', 'view')
    expect($(el, '[data-split-same]')).toBeNull()
  })

  it('choosing one player again ends the test: the draft says none, and turning the split on again starts from the saved one', async () => {
    backend = new FakeBackend(running({ id: 'ab-20261201-saved1', variants: [{ id: 'a', weight: 50, player: WHEN_REACHED }, { id: 'b', weight: 50, player: STANDARD }] }))
    const el = await mountEditor({ allowExperiments: true })
    expect(halves(el)).toEqual(['view', 'off'])

    // Changed mind before saving: the saved test, as it was.
    await choose(el, choice(el, 'standard'))
    expect(chosen(el)).toEqual(['standard'])
    expect($(el, '[data-split]')).toBeNull()
    await choose(el, choice(el, 'split'))
    expect(halves(el)).toEqual(['view', 'off'])
    expect($(el, '[data-unsaved]')).toBeNull()

    // When full screen opens is a choice of one player too.
    await choose(el, opening(el, 'view'))
    expect(chosen(el)).toEqual(['fullscreen'])
    expect(opening(el, 'view').checked).toBe(true)
    await click(el, button(el, 'save'))
    expect('experiment' in savedDraft()).toBe(false)
    expect(savedDraft().player).toEqual(WHEN_REACHED)

    // No saved test any more: a split now is a new one, with the halves a new test starts with.
    await choose(el, choice(el, 'split'))
    expect(halves(el)).toEqual(['load', 'off'])
    await click(el, button(el, 'save'))
    expect(savedDraft().experiment!.id).toMatch(NEW_ID)
    expect(savedDraft().experiment!.id).not.toBe('ab-20261201-saved1')
  })

  it('in Norwegian', async () => {
    const el = await mountEditor({ allowExperiments: true, lang: 'nb' })
    await choose(el, choice(el, 'split'))
    const settings = text(need(el, '[data-player-settings]'))
    for (const label of ['Fullskjerm', 'Standard', 'A/B-test', 'Halvdel A', 'Halvdel B', '50/50']) expect(settings).toContain(label)
  })
})

describe('vio-reel-editor — «First-time hints»: a switch of the player, for everyone who edits', () => {
  const hints = (el: HTMLElement) => need<HTMLInputElement>(el, '[data-player-hints]')
  async function set(el: HTMLElement, on: boolean): Promise<void> {
    hints(el).checked = on
    hints(el).dispatchEvent(new Event('change', { bubbles: true }))
    await settled(el)
  }

  it('on by default, in an editor without A/B tests too; off is saved with the player, published, and said of its revision', async () => {
    const el = await mountEditor()
    expect(el.allowExperiments).toBe(false)
    expect(hints(el).checked).toBe(true)
    const settings = text(need(el, '[data-player-settings]'))
    expect(settings).toContain('First-time hints')
    expect(settings).toContain('Shows the reader, once, how to swipe to the next video, move through the products and open one.')

    await set(el, false)
    expect(text($(el, '[data-unsaved]'))).toBe('Unsaved')
    // How the reel uses the screen is another setting: it stays.
    expect(chosen(el)).toEqual(['fullscreen'])
    await click(el, button(el, 'save'))
    expect(savedDraft().player).toEqual({ ...ON_LOAD, hints: false })
    expect(hints(el).checked).toBe(false)
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(text(need(el, '[data-revision="2"]'))).toContain('full screen on load, hints off')
    expect(text(need(el, '[data-revision="1"]'))).not.toContain('hints off')

    // On again is the default: the draft says nothing of them — and a change of player keeps the switch as it is.
    await set(el, true)
    await choose(el, choice(el, 'standard'))
    expect(hints(el).checked).toBe(true)
    await click(el, button(el, 'save'))
    expect(savedDraft().player).toEqual(STANDARD)
    await set(el, false)
    await choose(el, opening(el, 'view'))
    await click(el, button(el, 'save'))
    expect(savedDraft().player).toEqual({ ...WHEN_REACHED, hints: false })
  })

  it('it does not end an A/B test, nor make it another one: the halves and the id stay, and the test is still the saved one after a look at «Standard»', async () => {
    backend = new FakeBackend(running())
    const el = await mountEditor({ allowExperiments: true })
    await set(el, false)
    expect(chosen(el)).toEqual(['split'])
    expect(halves(el)).toEqual(['load', 'off'])
    // A look at «Standard» and back: the saved test, the saved player — and the switch as it was just set.
    await choose(el, choice(el, 'standard'))
    await choose(el, choice(el, 'split'))
    expect(hints(el).checked).toBe(false)
    await click(el, button(el, 'save'))
    const sent = savedDraft()
    expect(sent.player).toEqual({ ...ON_LOAD, hints: false })
    expect(sent.experiment).toEqual({
      id: 'ab-20261201-saved1',
      variants: [
        { id: 'a', weight: 50, player: ON_LOAD },
        { id: 'b', weight: 50, player: STANDARD },
      ],
    })
    await click(el, button(el, 'publish'))
    await confirm(el)
    expect(text(need(el, '[data-revision="2"]'))).toContain('A/B test: Full screen (on load) / Standard, hints off')
  })

  it('in Norwegian', async () => {
    const el = await mountEditor({ lang: 'nb' })
    expect(text(need(el, '[data-player-settings]'))).toContain('Tips første gang')
  })
})

describe('vio-reel-editor — the preview of a draft that runs a test shows one half at a time', () => {
  beforeEach(() => Vio.init({ apiKey: 'surface-public-key', eventsBase: 'https://events.test' }))

  it('half A first, half B on its button — each the saved draft with that half’s player; a draft without a test has no such buttons', async () => {
    backend = new FakeBackend(running({ id: 'ab-20261201-saved1', variants: [{ id: 'a', weight: 50, player: WHEN_REACHED }, { id: 'b', weight: 50, player: STANDARD }] }))
    const el = await mountEditor({ allowExperiments: true })
    await click(el, button(el, 'preview'))
    const reel = () => need<HTMLElement & { experience: { player: unknown; experiment: unknown; preview: boolean } }>(el, '[data-preview] vio-reel')
    const pressed = () => Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('[data-preview-half]')).map((b) => [b.dataset.previewHalf, b.getAttribute('aria-pressed')])
    expect(pressed()).toEqual([
      ['a', 'true'],
      ['b', 'false'],
    ])
    // The reel of a preview splits nobody: it shows the player of the document it is given.
    expect(reel().hasAttribute('preview')).toBe(true)
    expect(reel().experience).toMatchObject({ preview: true, player: WHEN_REACHED })
    const first = reel().experience
    // Drawn again, it is given the same object: the reel does not load twice.
    el.requestUpdate()
    await settled(el)
    expect(reel().experience).toBe(first)

    await click(el, need(el, '[data-preview-half="b"]'))
    expect(pressed()).toEqual([
      ['a', 'false'],
      ['b', 'true'],
    ])
    expect(reel().experience).toMatchObject({ preview: true, player: STANDARD })
    await click(el, need(el, '[data-preview] [data-cancel]'))

    // The first-time hints turned off for the reel are off in the half shown, as for its readers.
    backend = new FakeBackend(running())
    const quiet = await mountEditor({ allowExperiments: true })
    const hints = need<HTMLInputElement>(quiet, '[data-player-hints]')
    hints.checked = false
    hints.dispatchEvent(new Event('change', { bubbles: true }))
    await settled(quiet)
    await click(quiet, button(quiet, 'save'))
    await click(quiet, button(quiet, 'preview'))
    expect((quiet.shadowRoot!.querySelector('[data-preview] vio-reel') as unknown as { experience: { player: unknown } }).experience.player).toEqual({ ...ON_LOAD, hints: false })
    await click(quiet, need(quiet, '[data-preview] [data-cancel]'))

    backend = new FakeBackend()
    const plain = await mountEditor({ allowExperiments: true })
    await click(plain, button(plain, 'preview'))
    expect(plain.shadowRoot!.querySelector('[data-preview] vio-reel')).not.toBeNull()
    expect(plain.shadowRoot!.querySelector('[data-preview-halves]')).toBeNull()
  })
})
