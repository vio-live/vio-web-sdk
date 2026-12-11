// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { ENTRANCE_MARK_MS, ENTRANCE_MOST_ROWS, ENTRANCE_ROW_MS, ENTRANCE_SETTLE_MS, SoftEntrance } from './soft-entrance.js'

/**
 * What comes into a cart or a checkout that is already on screen comes in
 * softly (Angelo, 2026-12-11): a row opens to its height and fades in, a
 * mark fades in. jsdom draws nothing and has no `Element.animate`: the tests
 * give an element a height and record what it was asked to animate.
 */

type Asked = { el: Element; frames: Keyframe[]; options: KeyframeAnimationOptions }
let asked: Asked[] = []
let root: HTMLElement
let entrance: SoftEntrance

function lessMotion(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: matches && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
}

/** An element of the page: 40 px high, 12 px of padding over and under, a hairline under it. */
function el(className: string, tag = 'div'): HTMLElement {
  const node = document.createElement(tag)
  node.className = className
  node.style.cssText = 'padding: 12px 0; margin: 0 0 16px; border-bottom: 1px solid #000; box-sizing: border-box;'
  node.getBoundingClientRect = () => ({ height: 40, width: 300, top: 0, left: 0, right: 300, bottom: 40, x: 0, y: 0, toJSON() {} }) as DOMRect
  return node
}

/** The observer answers in a microtask. */
const drawn = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

/** Open, and past the sheet's own way in. */
async function open() {
  entrance.update(true)
  vi.advanceTimersByTime(ENTRANCE_SETTLE_MS + 1)
  await drawn()
}

beforeEach(() => {
  vi.useFakeTimers()
  asked = []
  lessMotion(false)
  ;(Element.prototype as unknown as { animate: unknown }).animate = function (this: Element, frames: Keyframe[], options: KeyframeAnimationOptions) {
    asked.push({ el: this, frames, options })
    return {} as Animation
  }
  root = document.createElement('div')
  root.innerHTML = '<div class="summary"><div class="pills"></div></div><div class="provider"></div>'
  document.body.appendChild(root)
  entrance = new SoftEntrance({ root: () => root, rows: '.row, .gift', marks: '.pill', skip: '.provider' })
})

afterEach(() => {
  entrance.disconnect()
  root.remove()
  delete (Element.prototype as unknown as { animate?: unknown }).animate
  vi.useRealTimers()
})

describe('a row that comes in opens to its height and fades in', () => {
  it('from nothing — no height, no padding, no margin, no border, not seen — to its own', async () => {
    await open()
    const row = el('row')
    root.querySelector('.summary')!.appendChild(row)
    await drawn()
    expect(asked).toHaveLength(1)
    const [from, to] = asked[0]!.frames
    expect(asked[0]!.el).toBe(row)
    expect(from).toMatchObject({ height: '0px', paddingTop: '0px', paddingBottom: '0px', marginBottom: '0px', borderBottomWidth: '0px', opacity: 0, overflow: 'hidden' })
    expect(to).toMatchObject({ height: '40px', paddingTop: '12px', paddingBottom: '12px', marginBottom: '16px', borderBottomWidth: '1px', opacity: 1, overflow: 'hidden' })
    expect(asked[0]!.options.duration).toBe(ENTRANCE_ROW_MS)
  })

  it('a box measured without its padding opens to what is inside it', async () => {
    await open()
    const row = el('row')
    row.style.boxSizing = 'content-box'
    root.querySelector('.summary')!.appendChild(row)
    await drawn()
    // 40 px on screen − 24 of padding − 1 of border.
    expect(asked[0]!.frames[1]).toMatchObject({ height: '15px' })
  })

  it('one that is not a block of the column (in a line, out of the flow, not drawn) only fades in', async () => {
    await open()
    const inline = el('row', 'span')
    inline.style.display = 'inline-flex'
    const hidden = el('row')
    hidden.getBoundingClientRect = () => ({ height: 0 }) as DOMRect
    root.querySelector('.summary')!.append(inline, hidden)
    await drawn()
    expect(asked).toHaveLength(2)
    for (const one of asked) expect(one.frames).toEqual([{ opacity: 0 }, { opacity: 1 }])
  })

  it('with what it brings inside: the outer one only', async () => {
    await open()
    const gift = el('gift')
    const inner = el('row')
    const pill = el('pill', 'span')
    gift.append(inner, pill)
    root.querySelector('.summary')!.appendChild(gift)
    await drawn()
    expect(asked.map((one) => one.el)).toEqual([gift])
  })
})

describe('a mark that comes in fades in', () => {
  it('a pill beside the others: seen little by little, nothing opens', async () => {
    await open()
    const pill = el('pill', 'span')
    root.querySelector('.pills')!.appendChild(pill)
    await drawn()
    expect(asked).toHaveLength(1)
    expect(asked[0]!.frames).toEqual([{ opacity: 0 }, { opacity: 1 }])
    expect(asked[0]!.options.duration).toBe(ENTRANCE_MARK_MS)
  })
})

describe('only what is added to a screen that is already there', () => {
  it('not the first paint: what is added while the sheet comes in appears with it', async () => {
    entrance.update(true)
    root.querySelector('.summary')!.appendChild(el('row'))
    await drawn()
    vi.advanceTimersByTime(ENTRANCE_SETTLE_MS - 10)
    root.querySelector('.summary')!.appendChild(el('row'))
    await drawn()
    expect(asked).toHaveLength(0)
    vi.advanceTimersByTime(20)
    root.querySelector('.summary')!.appendChild(el('row'))
    await drawn()
    expect(asked).toHaveLength(1)
  })

  it('not a whole new screen: more rows at once than a screen takes in fade in together, none opens', async () => {
    await open()
    const many = Array.from({ length: ENTRANCE_MOST_ROWS + 1 }, () => el('row'))
    root.querySelector('.summary')!.append(...many)
    await drawn()
    expect(asked).toHaveLength(ENTRANCE_MOST_ROWS + 1)
    for (const one of asked) expect(one.frames).toEqual([{ opacity: 0 }, { opacity: 1 }])
  })

  it('not an element put where one of its kind was: that one was redrawn', async () => {
    await open()
    const summary = root.querySelector('.summary')!
    const old = el('row')
    summary.appendChild(old)
    await drawn()
    asked = []
    old.remove()
    summary.appendChild(el('row'))
    await drawn()
    expect(asked).toHaveLength(0)
  })

  it('a row in the place of something of another kind has its room already: it fades in, nothing opens', async () => {
    await open()
    const summary = root.querySelector('.summary')!
    const hint = el('hint')
    summary.appendChild(hint)
    await drawn()
    asked = []
    hint.remove()
    summary.appendChild(el('row'))
    await drawn()
    expect(asked).toHaveLength(1)
    expect(asked[0]!.frames).toEqual([{ opacity: 0 }, { opacity: 1 }])
  })

  it('a new row among rows Lit redrew around it (a line put in the middle of the list) still opens', async () => {
    await open()
    const summary = root.querySelector('.summary')!
    const last = el('row')
    summary.appendChild(last)
    await drawn()
    asked = []
    // As Lit does it: the node of the old last line goes, the new line and the last line come.
    last.remove()
    const gift = el('gift')
    summary.append(gift, el('row'))
    await drawn()
    expect(asked.map((one) => one.el)).toEqual([gift])
    expect(asked[0]!.frames[0]).toMatchObject({ height: '0px' })
  })

  it('nothing of a payment provider: not its frame, not what is inside it', async () => {
    await open()
    root.querySelector('.provider')!.appendChild(el('row'))
    await drawn()
    expect(asked).toHaveLength(0)
  })

  it('nothing the component did not name', async () => {
    await open()
    root.querySelector('.summary')!.appendChild(el('total'))
    await drawn()
    expect(asked).toHaveLength(0)
  })

  it('nothing while it is closed, and the first paint counts again when it opens again', async () => {
    await open()
    entrance.update(false)
    root.querySelector('.summary')!.appendChild(el('row'))
    await drawn()
    expect(asked).toHaveLength(0)
    entrance.update(true)
    root.querySelector('.summary')!.appendChild(el('row'))
    await drawn()
    expect(asked).toHaveLength(0)
    vi.advanceTimersByTime(ENTRANCE_SETTLE_MS + 1)
    root.querySelector('.summary')!.appendChild(el('row'))
    await drawn()
    expect(asked).toHaveLength(1)
  })
})

describe('where it cannot, the element appears as it always did', () => {
  it('a reader who asked for less motion', async () => {
    lessMotion(true)
    await open()
    root.querySelector('.summary')!.appendChild(el('row'))
    root.querySelector('.pills')!.appendChild(el('pill', 'span'))
    await drawn()
    expect(asked).toHaveLength(0)
  })

  it('a browser without Element.animate', async () => {
    delete (Element.prototype as unknown as { animate?: unknown }).animate
    await open()
    root.querySelector('.summary')!.appendChild(el('row'))
    root.querySelector('.pills')!.appendChild(el('pill', 'span'))
    await expect(drawn()).resolves.toBeUndefined()
  })

  it('an animation the browser refuses', async () => {
    ;(Element.prototype as unknown as { animate: unknown }).animate = () => {
      throw new Error('no')
    }
    await open()
    root.querySelector('.summary')!.appendChild(el('row'))
    await expect(drawn()).resolves.toBeUndefined()
  })
})
