/**
 * ADR-0051 in the core: the campaign's free shipping as the bootstrap gives
 * it (`commerce.freeShipping`, per campaign and sponsor), as the cart answers
 * it (`shipping_discounts[]` with `source: "CAMPAIGN"`), and whether a
 * checkout read asks for it.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { Vio } from './client.js'
import { campaignFreeShippingAppliesIn, campaignFreeShippingOf } from './campaign-free-shipping.js'
import { shippingDiscountLabel, shippingDiscountsOf } from './promotions.js'
import { CheckoutManager } from './checkout/checkout-manager.js'
import type { BootstrapResponse } from './types.js'

const POSTEN = { shippingId: '7b9a6c1e-0d2f-4a51-9e3b-2c8d4f6a1b00', name: 'Posten', countries: ['NO'] }

describe('campaignFreeShippingOf — commerce.freeShipping, checked', () => {
  it('the method, its name and its countries (upper case, once each)', () => {
    expect(campaignFreeShippingOf({ shippingId: ` ${POSTEN.shippingId} `, name: ' Posten ', countries: ['no', 'NO', 'se'] })).toEqual({
      shippingId: POSTEN.shippingId,
      name: 'Posten',
      countries: ['NO', 'SE'],
    })
  })

  it('without a name: kept, the name empty; countries that are not two letters are dropped', () => {
    expect(campaignFreeShippingOf({ shippingId: 'abc', countries: ['NO', 'NOR', '', 7, null] })).toEqual({ shippingId: 'abc', name: '', countries: ['NO'] })
  })

  it('[] is kept: for no country', () => {
    expect(campaignFreeShippingOf({ shippingId: 'abc', name: 'Posten', countries: [] })).toEqual({ shippingId: 'abc', name: 'Posten', countries: [] })
  })

  it('anything malformed is off', () => {
    for (const raw of [
      null,
      undefined,
      'abc',
      [POSTEN],
      {},
      { ...POSTEN, shippingId: '' },
      { ...POSTEN, shippingId: 42 },
      { ...POSTEN, shippingId: 'x'.repeat(65) },
      { ...POSTEN, countries: undefined },
      { ...POSTEN, countries: 'NO' },
    ]) {
      expect(campaignFreeShippingOf(raw)).toBeNull()
    }
  })
})

describe('campaignFreeShippingAppliesIn — for the page\'s country', () => {
  it('one of its countries, whatever the case; never for another, none, or no free shipping', () => {
    expect(campaignFreeShippingAppliesIn(POSTEN, 'NO')).toBe(true)
    expect(campaignFreeShippingAppliesIn(POSTEN, 'no')).toBe(true)
    expect(campaignFreeShippingAppliesIn(POSTEN, 'SE')).toBe(false)
    expect(campaignFreeShippingAppliesIn(POSTEN, '')).toBe(false)
    expect(campaignFreeShippingAppliesIn({ ...POSTEN, countries: [] }, 'NO')).toBe(false)
    expect(campaignFreeShippingAppliesIn(null, 'NO')).toBe(false)
  })
})

describe('the cart\'s answer: source CAMPAIGN', () => {
  it('kept as CAMPAIGN, with no code even if one is sent; CODE and PROMOTION as before; anything else is CODE', () => {
    expect(
      shippingDiscountsOf([
        { source: 'CAMPAIGN', code: null, promotion_id: null, title: 'Gratis frakt', amount: 39, currency_code: 'nok' },
        { source: 'campaign', code: 'SHOULD-NOT-SHOW', title: 'Gratis frakt', amount: 39 },
        { source: 'CODE', code: 'FRIFRAKT', title: 'FRIFRAKT', amount: 39, currency_code: 'NOK' },
        { source: 'PROMOTION', promotion_id: 99, title: 'FRIFRAKT', amount: 49 },
        { source: 'SOMETHING', code: 'X', amount: 10 },
        { source: 'CAMPAIGN', title: 'Gratis frakt', amount: 0 },
      ]),
    ).toEqual([
      { source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39, currency: 'NOK' },
      { source: 'CAMPAIGN', title: 'Gratis frakt', amount: 39 },
      { source: 'CODE', code: 'FRIFRAKT', title: 'FRIFRAKT', amount: 39, currency: 'NOK' },
      { source: 'PROMOTION', promotionId: '99', title: 'FRIFRAKT', amount: 49 },
      { source: 'CODE', code: 'X', amount: 10 },
    ])
  })

  it('no name on the shipping row: just «Gratis»', () => {
    expect(shippingDiscountLabel({ source: 'CAMPAIGN', title: 'Gratis frakt' })).toBe('')
    expect(shippingDiscountLabel({ source: 'CAMPAIGN', code: 'X', title: 'Gratis frakt' })).toBe('')
  })
})

describe('Vio.campaignFreeShipping — the sponsor\'s block of the page\'s campaign', () => {
  const facade = () => Vio as unknown as { cachedBootstrap: BootstrapResponse | null }
  const brand = (channelId: string, freeShipping?: unknown) => ({
    id: 4,
    name: 'Brand',
    commerce: { apiKey: `key-${channelId}`, channelId, ...(freeShipping !== undefined ? { freeShipping } : {}) },
  })
  const BOOT = {
    campaign: { id: 1, name: 'Default' },
    primarySponsor: brand('480'),
    campaigns: [
      { id: 1, name: 'Default', status: 'active', isDefault: true, primarySponsor: brand('480'), slots: [] },
      { id: 5, name: 'Article', status: 'active', primarySponsor: brand('482', POSTEN), slots: [] },
      { id: 6, name: 'Broken', status: 'active', primarySponsor: brand('483', { shippingId: '' }), slots: [] },
    ],
  } as unknown as BootstrapResponse

  afterEach(() => {
    facade().cachedBootstrap = null
  })

  it('the campaign that gives it: its method; another campaign of the brand, a malformed one, or no bootstrap: null', () => {
    expect(Vio.campaignFreeShipping(4, { campaignId: 5 })).toBeNull()
    facade().cachedBootstrap = BOOT
    expect(Vio.campaignFreeShipping(4, { campaignId: 5 })).toEqual(POSTEN)
    expect(Vio.campaignFreeShipping('4', { campaignId: [5] })).toEqual(POSTEN)
    expect(Vio.campaignFreeShipping(4, { campaignId: 1 })).toBeNull()
    expect(Vio.campaignFreeShipping(4, { campaignId: 6 })).toBeNull()
    expect(Vio.campaignFreeShipping(4, { channelId: '482' })).toEqual(POSTEN)
    expect(Vio.campaignFreeShipping(99, { campaignId: 5 })).toBeNull()
  })

  it('the brand\'s cart asks Commerce for it when any campaign of the bootstrap gives the brand one (a line from it gets it)', () => {
    const v = Vio as unknown as { currentCartManager: () => unknown; freeShippingOf: (m: unknown, id: number) => boolean | undefined }
    const manager = v.currentCartManager()
    expect(v.freeShippingOf(manager, 4)).toBeUndefined()
    facade().cachedBootstrap = BOOT
    expect(v.freeShippingOf(manager, 4)).toBe(true)
    expect(v.freeShippingOf(manager, 99)).toBe(false)
    expect(v.freeShippingOf({}, 4)).toBeUndefined()
    const campaigns = (BOOT.campaigns ?? []).filter((c) => c.id !== 5)
    facade().cachedBootstrap = { ...BOOT, campaigns } as BootstrapResponse
    expect(v.freeShippingOf(manager, 4)).toBe(false)
    facade().cachedBootstrap = {
      ...BOOT,
      campaigns: [...campaigns, { id: 7, name: 'Nowhere', status: 'active', primarySponsor: brand('484', { ...POSTEN, countries: [] }), slots: [] }],
    } as unknown as BootstrapResponse
    expect(v.freeShippingOf(manager, 4)).toBe(false)
  })
})

describe('GetCheckout asks what takes the shipping off when the campaign gives free shipping', () => {
  const g = globalThis as { __VIO_FACADE__?: unknown }
  let saved: unknown
  const mayBeOn = (block: unknown) => {
    saved = g.__VIO_FACADE__
    g.__VIO_FACADE__ = { sponsorCommerce: () => block }
    const m = new CheckoutManager({ getCart: () => undefined } as never)
    return (m as unknown as { discountsMayBeOn: (id: number) => boolean }).discountsMayBeOn(4)
  }
  afterEach(() => {
    g.__VIO_FACADE__ = saved
  })

  it('a brand whose ways to pay take no discounts and without promotions: asked only with the campaign\'s free shipping', () => {
    expect(mayBeOn({ commerce: { apiKey: 'k', discountMethods: [], promotions: [] } })).toBe(false)
    expect(mayBeOn({ commerce: { apiKey: 'k', discountMethods: [], promotions: [], freeShipping: POSTEN } })).toBe(true)
    expect(mayBeOn({ commerce: { apiKey: 'k', discountMethods: [], promotions: [], freeShipping: { shippingId: '' } } })).toBe(false)
  })
})
