import { describe, expect, it } from 'vitest'
import { campaignOfferFor, percentOff, timeLeftUntil, COUNTDOWN_MAX_MS } from './campaign-offer.js'

const commerce = { apiKey: 'k', channelId: '9', paymentMethods: ['vipps'], discountMethods: ['vipps'] }
const brand = (extra: Record<string, unknown> = {}) => ({ id: 1347, name: 'Faves', commerce, ...extra })
const boot = (entry: Record<string, unknown>) =>
  ({ campaign: null, campaigns: [{ id: 38, name: 'Faves Reels', isActive: true, status: 'active', ...entry }] }) as never

describe('campaignOfferFor — what the page\'s campaign offers before a cart exists', () => {
  it('reads what the codes give and when the campaign ends', () => {
    const offer = campaignOfferFor(
      boot({ endDate: '2026-12-31T22:59:00.000Z', primarySponsor: brand({ discount: { ref: 'abc', gift: true, freeShipping: true } }) }),
      1347,
      [38],
    )
    expect(offer).toEqual({ campaignId: 38, gift: true, freeShipping: true, endsAt: '2026-12-31T22:59:00.000Z' })
  })

  it('names the product the gift is when Commerce says it — a product id, with a gift', () => {
    const of = (discount: Record<string, unknown>) => campaignOfferFor(boot({ primarySponsor: brand({ discount: { ref: 'abc', ...discount } }) }), 1347, [38])
    expect(of({ gift: true, giftProductId: 422772 })).toMatchObject({ gift: true, giftProductId: 422772 })
    // Not said, or not a product id: the gift without its product.
    expect(of({ gift: true })).not.toHaveProperty('giftProductId')
    for (const id of ['422772', 0, -4, 12.5, null, { id: 422772 }]) expect(of({ gift: true, giftProductId: id })).not.toHaveProperty('giftProductId')
    // A product without a gift is nothing to show.
    expect(of({ giftProductId: 422772 })).not.toHaveProperty('giftProductId')
    expect(of({ gift: 'true', giftProductId: 422772 })).not.toHaveProperty('giftProductId')
  })

  it('a Commerce that sends only the reference promises nothing, and keeps the end', () => {
    const offer = campaignOfferFor(boot({ endDate: '2026-12-31T22:59:00.000Z', primarySponsor: brand({ discount: { ref: 'abc' } }) }), 1347, [38])
    expect(offer).toEqual({ campaignId: 38, gift: false, freeShipping: false, endsAt: '2026-12-31T22:59:00.000Z' })
  })

  it('only `true` counts: a string, 1 or an object is not a promise', () => {
    const offer = campaignOfferFor(boot({ primarySponsor: brand({ discount: { ref: 'abc', gift: 'true', freeShipping: 1 } }) }), 1347, [38])
    expect(offer).toMatchObject({ gift: false, freeShipping: false })
  })

  it('no reference, no promise — whatever else the block says', () => {
    expect(campaignOfferFor(boot({ primarySponsor: brand({ discount: { gift: true, freeShipping: true } }) }), 1347, [38])).toMatchObject({
      gift: false,
      freeShipping: false,
    })
    expect(campaignOfferFor(boot({ primarySponsor: brand({ discount: null }) }), 1347, [38])).toMatchObject({ gift: false, freeShipping: false })
  })

  it('a brand none of whose ways to pay takes discounts is promised nothing', () => {
    const noDiscounts = { ...commerce, discountMethods: [] }
    const offer = campaignOfferFor(
      boot({ primarySponsor: { id: 1347, name: 'Faves', commerce: noDiscounts, discount: { ref: 'abc', gift: true, freeShipping: true } } }),
      1347,
      [38],
    )
    expect(offer).toMatchObject({ gift: false, freeShipping: false })
  })

  it('reads a secondary sponsor\'s own block, never another brand\'s', () => {
    const entry = boot({
      primarySponsor: { id: 1, name: 'Other', commerce, discount: { ref: 'x', gift: true } },
      secondarySponsors: [brand({ discount: { ref: 'abc', freeShipping: true } })],
    })
    expect(campaignOfferFor(entry, 1347, [38])).toMatchObject({ gift: false, freeShipping: true })
    expect(campaignOfferFor(entry, 1, [38])).toMatchObject({ gift: true, freeShipping: false })
  })

  it('an end that is not an instant is no end', () => {
    for (const endDate of [null, undefined, '', 'soon', 12, {}]) {
      expect(campaignOfferFor(boot({ endDate, primarySponsor: brand() }), 1347, [38])?.endsAt).toBeNull()
    }
  })

  it('no campaign of the page with the sponsor: nothing', () => {
    expect(campaignOfferFor(boot({ primarySponsor: brand() }), 999, [38])).toBeNull()
    expect(campaignOfferFor(null, 1347, [38])).toBeNull()
    expect(campaignOfferFor({ campaigns: 'x' } as never, 1347, [38])).toBeNull()
  })
})

describe('timeLeftUntil — the countdown', () => {
  const end = '2026-12-14T12:00:00.000Z'
  const at = (iso: string) => Date.parse(iso)

  it('splits what is left into days, hours, minutes and seconds', () => {
    expect(timeLeftUntil(end, at('2026-12-11T21:22:55.000Z'))).toEqual({ days: 2, hours: 14, minutes: 37, seconds: 5 })
    expect(timeLeftUntil(end, at('2026-12-14T11:59:59.400Z'))).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 })
  })

  it('nothing once it has passed, without an end, or with something that is not an instant', () => {
    expect(timeLeftUntil(end, at(end))).toBeNull()
    expect(timeLeftUntil(end, at(end) + 1)).toBeNull()
    expect(timeLeftUntil(null)).toBeNull()
    expect(timeLeftUntil('later')).toBeNull()
  })

  it('nothing while the end is a hundred days or more away', () => {
    expect(timeLeftUntil(end, at(end) - COUNTDOWN_MAX_MS)).toBeNull()
    expect(timeLeftUntil(end, at(end) - COUNTDOWN_MAX_MS + 1000)).toMatchObject({ days: 99 })
  })
})

describe('percentOff', () => {
  it('rounds to a whole percentage', () => {
    expect(percentOff(224, 299)).toBe(25)
    expect(percentOff(172, 229)).toBe(25)
    expect(percentOff(209, 279)).toBe(25)
  })

  it('nothing without a lower price', () => {
    expect(percentOff(299, 299)).toBeNull()
    expect(percentOff(300, 299)).toBeNull()
    expect(percentOff(299, null)).toBeNull()
    expect(percentOff(NaN, 299)).toBeNull()
    expect(percentOff(298.9, 299)).toBeNull()
    expect(percentOff(0, 299)).toBeNull()
  })
})
