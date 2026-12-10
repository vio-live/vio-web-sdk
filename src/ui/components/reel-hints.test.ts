import { describe, expect, it } from 'vitest'
import { reelHintKey, reelHintsOn } from './reel-hints.js'

describe("reel hints — Vio's switch, and the names a browser remembers them by", () => {
  it('only a document whose player says `hints: false` turns them off', () => {
    expect(reelHintsOn({ player: { hints: false } })).toBe(false)
    expect(reelHintsOn({ player: { fullscreen: true, opens: 'load', hints: false } })).toBe(false)
  })

  it('a document that does not say, says `true`, or says anything else shows them — and so does no document at all', () => {
    const shown: unknown[] = [
      undefined,
      null,
      7,
      'reel',
      {},
      { player: undefined },
      { player: null },
      { player: 'load' },
      { player: {} },
      { player: { fullscreen: true, opens: 'view' } },
      { player: { hints: true } },
      { player: { hints: undefined } },
      { player: { hints: null } },
      { player: { hints: 0 } },
      { player: { hints: 'false' } },
      // Said elsewhere than in the player: not the switch.
      { hints: false, player: {} },
    ]
    for (const doc of shown) expect(reelHintsOn(doc), JSON.stringify(doc)).toBe(true)
  })

  it('each hint is remembered under its own name, apart from the experiences the reel keeps under `vio.reel.`', () => {
    expect((['swipe', 'row', 'product'] as const).map(reelHintKey)).toEqual(['vio.reel-hint.swipe', 'vio.reel-hint.row', 'vio.reel-hint.product'])
  })
})
