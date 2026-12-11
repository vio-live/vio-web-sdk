// @vitest-environment jsdom
import { LitElement, html } from 'lit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OfferClock, hasOfferBadges, offerBadgeStyles, renderCountdown, renderOfferBadges } from './offer-badges.js'

class OfferProbe extends LitElement {
  static override styles = [offerBadgeStyles]
  badges: Parameters<typeof renderOfferBadges>[0] = null
  endsAt: string | null = null
  draws = 0
  readonly clock = new OfferClock(this)
  override render() {
    this.draws += 1
    this.clock.end = this.endsAt
    return html`${renderOfferBadges(this.badges)}${renderCountdown(this.clock.left, 'light')}`
  }
}
if (!customElements.get('offer-probe')) customElements.define('offer-probe', OfferProbe)

const mount = async (set: (el: OfferProbe) => void): Promise<OfferProbe> => {
  const el = document.createElement('offer-probe') as OfferProbe
  set(el)
  document.body.appendChild(el)
  await el.updateComplete
  return el
}
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const figures = (el: OfferProbe) => Array.from(el.renderRoot.querySelectorAll('.oc-n')).map((n) => n.textContent)

describe('renderOfferBadges', () => {
  afterEach(() => document.body.replaceChildren())

  it('says each label only when it is true, in the order of the design', async () => {
    const el = await mount((e) => (e.badges = { percent: 25, freeShipping: true, gift: true }))
    const labels = Array.from(el.renderRoot.querySelectorAll('.offer-badge'))
    expect(labels.map((l) => l.getAttribute('data-offer'))).toEqual(['percent', 'free-shipping', 'gift'])
    expect(text(labels[0])).toBe('Rabatt −25%')
    expect(text(labels[1])).toBe('Gratis frakt')
    expect(text(labels[2])).toBe('Kjøp nå og få en gave')
  })

  it('draws nothing when nothing is true', async () => {
    expect(hasOfferBadges(null)).toBe(false)
    expect(hasOfferBadges({ percent: 0, freeShipping: false, gift: false })).toBe(false)
    const el = await mount((e) => (e.badges = { percent: null }))
    expect(el.renderRoot.querySelector('.offer-badges')).toBeNull()
    const only = await mount((e) => (e.badges = { gift: true }))
    expect(Array.from(only.renderRoot.querySelectorAll('.offer-badge')).map((l) => l.getAttribute('data-offer'))).toEqual(['gift'])
  })
})

describe('the countdown and its clock', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T21:22:55.000Z'))
  })
  afterEach(() => {
    document.body.replaceChildren()
    vi.useRealTimers()
  })

  it('shows what is left and counts down each second without drawing the host again', async () => {
    const el = await mount((e) => (e.endsAt = '2026-12-14T12:00:00.000Z'))
    expect(figures(el)).toEqual(['02', '14', '37', '05'])
    const face = el.renderRoot.querySelector('.offer-countdown')!
    expect(face.getAttribute('role')).toBe('timer')
    expect(face.getAttribute('aria-label')).toBe('Kampanjen slutter om 2 dager, 14 timer og 37 minutter')
    const draws = el.draws
    vi.advanceTimersByTime(6000)
    expect(figures(el)).toEqual(['02', '14', '36', '59'])
    expect(face.getAttribute('aria-label')).toBe('Kampanjen slutter om 2 dager, 14 timer og 36 minutter')
    expect(el.draws).toBe(draws)
  })

  it('goes when the time is up', async () => {
    const el = await mount((e) => (e.endsAt = '2026-12-11T21:22:58.000Z'))
    expect(figures(el)).toEqual(['00', '00', '00', '03'])
    vi.advanceTimersByTime(3000)
    await el.updateComplete
    expect(el.renderRoot.querySelector('.offer-countdown')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('has none without an end, with an end that has passed, or one a hundred days away', async () => {
    for (const endsAt of [null, '2026-12-11T21:00:00.000Z', '2027-06-01T00:00:00.000Z', 'soon']) {
      const el = await mount((e) => (e.endsAt = endsAt))
      expect(el.renderRoot.querySelector('.offer-countdown')).toBeNull()
    }
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops with its host, and starts again when the host is back', async () => {
    const el = await mount((e) => (e.endsAt = '2026-12-14T12:00:00.000Z'))
    expect(vi.getTimerCount()).toBe(1)
    el.remove()
    expect(vi.getTimerCount()).toBe(0)
    document.body.appendChild(el)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(1000)
    expect(figures(el)).toEqual(['02', '14', '37', '04'])
  })

  it('follows a new end', async () => {
    const el = await mount((e) => (e.endsAt = '2026-12-14T12:00:00.000Z'))
    el.endsAt = '2026-12-12T21:22:55.000Z'
    el.requestUpdate()
    await el.updateComplete
    expect(figures(el)).toEqual(['01', '00', '00', '00'])
    el.endsAt = null
    el.requestUpdate()
    await el.updateComplete
    expect(el.renderRoot.querySelector('.offer-countdown')).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })
})
