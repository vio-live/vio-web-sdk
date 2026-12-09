import { describe, it, expect } from 'vitest'
import { isPickUpRate, productShipsFree } from './ships-free'

const rate = (price: number, over: Record<string, unknown> = {}) => ({ id: `r${price}`, name: 'Posten', price, currency: 'NOK', ...over })

describe('productShipsFree', () => {
  it('a delivery at 0 is free; one that costs is not', () => {
    expect(productShipsFree([rate(0), rate(79)], { currency: 'NOK' })).toBe(true)
    expect(productShipsFree([rate(49), rate(79)], { currency: 'NOK' })).toBe(false)
  })

  it('unknown is never free: no rates, unreadable rates, another currency', () => {
    expect(productShipsFree(null)).toBe(false)
    expect(productShipsFree(undefined)).toBe(false)
    expect(productShipsFree([])).toBe(false)
    expect(productShipsFree([rate(0, { currency: 'SEK' })], { currency: 'NOK' })).toBe(false)
    expect(productShipsFree([rate(Number.NaN)], { currency: 'NOK' })).toBe(false)
  })

  it('collecting the order in a shop is not a free delivery', () => {
    for (const name of ['Hent selv', 'Hent i butikk', 'Henting i butikk', 'Hentes på lager', 'Store pickup', 'Pick up in store', 'Local pickup', 'Pickup', 'Click & Collect', 'Klikk og hent', 'Avhenting']) {
      expect(isPickUpRate(name)).toBe(true)
      expect(productShipsFree([rate(0, { name }), rate(79)], { currency: 'NOK' })).toBe(false)
    }
    // A pick-up point is a delivery.
    for (const name of ['Posten pakke til hentested', 'Pick-up point', 'Helthjem - til postkasse/dørmatte', 'Bring - Pakke i postkasse']) {
      expect(isPickUpRate(name)).toBe(false)
      expect(productShipsFree([rate(0, { name })], { currency: 'NOK' })).toBe(true)
    }
  })

  it("the campaign's free shipping: its method and any that costs no more are free", () => {
    const campaign = { shippingId: 'home', name: 'Hjem', countries: ['NO'] }
    // The method is among the rates: it becomes free.
    expect(productShipsFree([rate(49, { id: 'box' }), rate(99, { id: 'home' })], { currency: 'NOK', campaign })).toBe(true)
    // Found by its name when the ids differ.
    expect(productShipsFree([rate(99, { id: 'x', name: ' hjem ' })], { currency: 'NOK', campaign })).toBe(true)
    // Not one of this product's rates: nothing is taken off.
    expect(productShipsFree([rate(49, { id: 'box' })], { currency: 'NOK', campaign })).toBe(false)
    // The method is a pick-up: the deliveries that cost no more are free, the dearer ones are not.
    const pickUp = { shippingId: 'shop', name: 'Hent i butikk', countries: ['NO'] }
    expect(productShipsFree([rate(29, { id: 'shop', name: 'Hent i butikk' }), rate(99, { id: 'home' })], { currency: 'NOK', campaign: pickUp })).toBe(false)
    expect(productShipsFree([rate(29, { id: 'shop', name: 'Hent i butikk' }), rate(19, { id: 'box' })], { currency: 'NOK', campaign: pickUp })).toBe(true)
  })
})
