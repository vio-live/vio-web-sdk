import { describe, expect, it } from 'vitest'
import { REEL_COMMIT_RATIO, REEL_FLICK_MIN_PX, REEL_FLICK_VELOCITY, reelDragOffset, reelSettle } from './reel-swipe.js'

const H = 800

describe('reel swipe — where the video is drawn while the finger moves', () => {
  it('follows the finger between two videos, never further than one screen', () => {
    expect(reelDragOffset(-120, H, true, true)).toBe(-120)
    expect(reelDragOffset(90, H, true, true)).toBe(90)
    expect(reelDragOffset(-2000, H, true, true)).toBe(-H)
    expect(reelDragOffset(2000, H, true, true)).toBe(H)
  })

  it('resists and stops past the first and the last video', () => {
    // Down on the first video: a third of the way, at most 12 % of the screen.
    expect(reelDragOffset(100, H, false, true)).toBe(30)
    expect(reelDragOffset(1000, H, false, true)).toBe(H * 0.12)
    expect(reelDragOffset(-100, H, true, false)).toBe(-30)
    expect(reelDragOffset(-1000, H, true, false)).toBe(-H * 0.12)
    // The free direction is not held back.
    expect(reelDragOffset(-100, H, false, true)).toBe(-100)
  })

  it('draws nothing without a height or a number', () => {
    expect(reelDragOffset(50, 0, true, true)).toBe(0)
    expect(reelDragOffset(Number.NaN, H, true, true)).toBe(0)
  })
})

describe('reel swipe — what the release does', () => {
  const far = H * REEL_COMMIT_RATIO

  it('past a fifth of the screen the video changes, in the direction of the finger', () => {
    expect(reelSettle(-far, 0, H, true, true)).toBe('next')
    expect(reelSettle(far, 0, H, true, true)).toBe('prev')
    expect(reelSettle(-(far - 1), 0, H, true, true)).toBe('cancel')
  })

  it('a quick flick is enough, once it has moved a little', () => {
    expect(reelSettle(-REEL_FLICK_MIN_PX, -REEL_FLICK_VELOCITY, H, true, true)).toBe('next')
    expect(reelSettle(REEL_FLICK_MIN_PX, REEL_FLICK_VELOCITY, H, true, true)).toBe('prev')
    expect(reelSettle(-(REEL_FLICK_MIN_PX - 1), -2, H, true, true)).toBe('cancel')
  })

  it('a finger that turned back takes the gesture back', () => {
    expect(reelSettle(-far * 2, REEL_FLICK_VELOCITY, H, true, true)).toBe('cancel')
    // Slowly back is still a release where it is.
    expect(reelSettle(-far * 2, 0.1, H, true, true)).toBe('next')
  })

  it('there is nothing before the first video nor after the last', () => {
    expect(reelSettle(far, 0, H, false, true)).toBe('cancel')
    expect(reelSettle(-far, 0, H, true, false)).toBe('cancel')
    expect(reelSettle(-far, 0, 0, true, true)).toBe('cancel')
  })
})
