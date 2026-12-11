/**
 * What comes into a cart or a checkout after it is on screen comes in softly
 * (Angelo, 2026-12-11: «que la carga de los cupones o el producto gratis que
 * se agrega al carrito o cualquier cosa que entre en el checkout entre con un
 * fade in, porque ahora como que salta»): the pills of the codes, the gift a
 * code gives, a discount or a shipping row, a notice.
 *
 *   - A **row** — a block of its own in the column — opens to its height
 *     while it fades in, so what is under it glides down instead of jumping.
 *   - A **mark** — a pill beside others, inside a row that is already there —
 *     only fades in.
 *
 * Nothing in the templates changes: the component names the selectors, and
 * this watches its render root for the elements Lit adds. Only what is ADDED
 * to a screen that is already there: not the sheet's first paint (it has its
 * own way in), not a whole new screen (a step of the checkout: many rows at
 * once — they fade in together), not an element Lit swapped for another of
 * the same kind, and nothing inside what the component names in `skip` (a
 * payment provider's own frame). A row that takes the place of something of
 * another kind has its room already: it fades in. What leaves, leaves as
 * before.
 *
 * The animation is the browser's own (`Element.animate`): it leaves no style
 * behind, and where there is none — or the reader asked for less motion —
 * the element simply appears, as it always did.
 *
 * One instance per component, driven from its `updated()` like `BottomSheet`.
 */

/** A row's way in, and a mark's. */
export const ENTRANCE_ROW_MS = 280
export const ENTRANCE_MARK_MS = 220
/** The sheet's own way in: what is added while it runs is part of the first paint. */
export const ENTRANCE_SETTLE_MS = 350
/** More rows than this in one go is a new screen, not something coming into this one. */
export const ENTRANCE_MOST_ROWS = 6
/** Slow off the mark, so what is under the row starts to move gently, and soft into place. */
const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)'

export interface SoftEntranceOptions {
  /** Where the component renders (looked up when it opens — a shadow root, or the element itself). */
  root: () => Node | null
  /** The blocks that open to their height: a CSS selector list. */
  rows: string
  /** The small things inside a row that only fade in. */
  marks?: string
  /** Nothing here, nor inside it, is touched. */
  skip?: string
}

export class SoftEntrance {
  private observer: MutationObserver | null = null
  private settled = false
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly opts: SoftEntranceOptions) {}

  /** From the component's `updated()`: `on` while it is open. */
  update(on: boolean): void {
    if (!on) return this.disconnect()
    if (this.observer || typeof MutationObserver === 'undefined') return
    const root = this.opts.root()
    if (!root) return
    this.settled = false
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.settled = true
    }, ENTRANCE_SETTLE_MS)
    this.observer = new MutationObserver((records) => this.entered(records))
    this.observer.observe(root, { childList: true, subtree: true })
  }

  disconnect(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    this.settled = false
    this.observer?.disconnect()
    this.observer = null
  }

  private entered(records: MutationRecord[]): void {
    if (!this.settled || lessMotion()) return
    const { rows, marks, skip } = this.opts
    // What Lit took away in the same go, by where it was.
    const gone = new Map<Node, string[]>()
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (!(node instanceof HTMLElement)) continue
        const kinds = gone.get(record.target) ?? []
        kinds.push(node.className)
        gone.set(record.target, kinds)
      }
    }
    const added: Array<{ el: HTMLElement; at: Node; row: boolean }> = []
    const seen = new Set<Node>()
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || seen.has(node) || !node.isConnected) continue
        seen.add(node)
        // Put where one of its kind was: that one redrawn, not a new one.
        const kinds = gone.get(record.target)
        const same = kinds ? kinds.indexOf(node.className) : -1
        if (kinds && same >= 0) {
          kinds.splice(same, 1)
          continue
        }
        if (skip && node.closest(skip)) continue
        if (matches(node, rows)) added.push({ el: node, at: record.target, row: true })
        else if (marks && matches(node, marks)) added.push({ el: node, at: record.target, row: false })
      }
    }
    const opening: HTMLElement[] = []
    const fading: HTMLElement[] = []
    for (const one of added) {
      // In the place of something of another kind: the room was there, so it has nothing to open — it fades in.
      const kinds = gone.get(one.at)
      const replaces = !!kinds && kinds.length > 0
      if (replaces) kinds!.pop()
      if (one.row && !replaces) opening.push(one.el)
      else fading.push(one.el)
    }
    // One inside another that is coming in too: the outer one brings it.
    const outer = opening.filter((el) => !opening.some((other) => other !== el && other.contains(el)))
    const whole = outer.length > ENTRANCE_MOST_ROWS
    for (const el of outer) {
      if (whole) fadeIn(el)
      else openRow(el)
    }
    for (const el of fading) if (!outer.some((row) => row.contains(el))) fadeIn(el)
  }
}

function matches(el: Element, selector: string): boolean {
  try {
    return el.matches(selector)
  } catch {
    return false
  }
}

function lessMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

const px = (value: string): number => parseFloat(value) || 0

/** The row from nothing to its own height, fading in: what is under it moves with it. */
function openRow(el: HTMLElement): void {
  if (typeof el.animate !== 'function') return
  try {
    const style = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    // Not a block of the column (a thing in a line, out of the flow, not drawn): there is no height to open.
    if (!(box.height > 0) || style.display.startsWith('inline') || style.display === 'contents' || style.position === 'absolute' || style.position === 'fixed') {
      return fadeIn(el)
    }
    // Beside others (a line of things, a cell of a grid): its height is the line's, not its own to open.
    const parent = el.parentElement ? getComputedStyle(el.parentElement) : null
    const inFlex = !!parent && parent.display.includes('flex')
    if (parent && ((inFlex && !parent.flexDirection.startsWith('column')) || parent.display.includes('grid'))) return fadeIn(el)
    // A column that spaces its rows with a gap gives the new one its gap at once: it opens with the row.
    const gap = inFlex && parent ? px(parent.rowGap) : 0
    const edges = px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth)
    const height = style.boxSizing === 'border-box' ? box.height : Math.max(0, box.height - edges)
    el.animate(
      [
        {
          height: '0px',
          minHeight: '0px',
          paddingTop: '0px',
          paddingBottom: '0px',
          marginTop: '0px',
          marginBottom: `${-gap}px`,
          borderTopWidth: '0px',
          borderBottomWidth: '0px',
          opacity: 0,
          overflow: 'hidden',
        },
        {
          height: `${height}px`,
          minHeight: '0px',
          paddingTop: style.paddingTop,
          paddingBottom: style.paddingBottom,
          marginTop: style.marginTop,
          marginBottom: style.marginBottom,
          borderTopWidth: style.borderTopWidth,
          borderBottomWidth: style.borderBottomWidth,
          opacity: 1,
          overflow: 'hidden',
        },
      ],
      { duration: ENTRANCE_ROW_MS, easing: EASE },
    )
  } catch {
    /* it appears as it always did */
  }
}

function fadeIn(el: HTMLElement): void {
  if (typeof el.animate !== 'function') return
  try {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ENTRANCE_MARK_MS, easing: 'ease-out' })
  } catch {
    /* it appears as it always did */
  }
}
