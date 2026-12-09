import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildSchema, parse, validate } from 'graphql'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CommerceClient,
  GET_PRODUCT_SHIPPING,
  GET_PRODUCT_SHIPPING_WITH_LOGO,
  resetShippingLogoSupport,
  shippingRatesFor,
} from './commerce.js'

/** The product's shipping rates, for «Frakt fra» in the detail (2026-10-28). */
describe('the rates query', () => {
  it('is valid against the gateway schema', () => {
    const schema = buildSchema(
      readFileSync(fileURLToPath(new URL('./__fixtures__/gateway-schema.gql', import.meta.url)), 'utf8'),
    )
    expect(validate(schema, parse(GET_PRODUCT_SHIPPING))).toEqual([])
  })

  it('reads the page country’s price, tax included, cheapest first', () => {
    const raw = [
      { id: 'x', name: 'Express', default: false, shipping_country: [{ country: 'NO', price: { amount: 80, amount_incl_taxes: 100, currency_code: 'NOK' } }] },
      { id: 'd', name: 'Default', default: true, shipping_country: [
        { country: 'SE', price: { amount: 1, currency_code: 'SEK' } },
        { country: 'NO', price: { amount: 8, amount_incl_taxes: 10, currency_code: 'NOK' } },
      ] },
      { id: 'z', name: 'Sweden only', default: false, shipping_country: [{ country: 'SE', price: { amount: 1, currency_code: 'SEK' } }] },
    ]
    expect(shippingRatesFor(raw, 'NO')).toEqual([
      { id: 'd', name: 'Default', price: 10, currency: 'NOK', default: true, description: '', logoUrl: '' },
      { id: 'x', name: 'Express', price: 100, currency: 'NOK', default: false, description: '', logoUrl: '' },
    ])
    expect(shippingRatesFor(null, 'NO')).toEqual([])
  })
})

/** What the brand wrote on each rate and the carrier's logo, for «Frakt & retur» (2026-10-28). */
describe('the delivery time and the carrier logo of a rate', () => {
  const NO = (amount: number) => [{ country: 'NO', price: { amount, currency_code: 'NOK' } }]

  it('carries the rate’s description (Careless in prod: «Leveringstid 1-5 dager») and an https logo only', () => {
    const raw = [
      { id: 'h', name: 'Helthjem - til postkasse/dørmatte', description: ' Leveringstid 1-5 dager ', logo_url: 'https://cdn.vio.live/helthjem.svg', default: true, shipping_country: NO(59) },
      { id: 'b', name: 'Bring - Pakke i postkasse', description: null, logo_url: 'http://insecure/bring.png', default: false, shipping_country: NO(79) },
      { id: 'j', name: 'Hent selv', logo_url: 'javascript:alert(1)', default: false, shipping_country: NO(0) },
    ]
    const rates = shippingRatesFor(raw, 'NO')
    expect(rates.map((r) => [r.id, r.description, r.logoUrl])).toEqual([
      ['j', '', ''],
      ['h', 'Leveringstid 1-5 dager', 'https://cdn.vio.live/helthjem.svg'],
      ['b', '', ''],
    ])
  })

  it('a description that only repeats the rate’s name (dashboard-created rates) is no description', () => {
    const raw = [
      { id: 'd', name: 'Helthjem - Hjemlevering', description: ' helthjem - hjemlevering ', default: true, shipping_country: NO(99) },
      { id: 'e', name: 'Bring', description: 'Bring - 2-4 dager', default: false, shipping_country: NO(129) },
    ]
    expect(shippingRatesFor(raw, 'NO').map((r) => [r.id, r.description])).toEqual([
      ['d', ''],
      ['e', 'Bring - 2-4 dager'],
    ])
  })

  it('the descriptions products writes by itself (By Outshifter, Default Shipping Method) are no description', () => {
    const raw = [
      { id: 'o', name: 'Helthjem', description: ' by outshifter ', default: true, shipping_country: NO(49) },
      { id: 'q', name: 'Bring', description: 'Default Shipping Method', default: false, shipping_country: NO(59) },
      { id: 'k', name: 'Posten', description: 'By Outshifter express', default: false, shipping_country: NO(69) },
    ]
    expect(shippingRatesFor(raw, 'NO').map((r) => [r.id, r.description])).toEqual([
      ['o', ''],
      ['q', ''],
      ['k', 'By Outshifter express'],
    ])
  })

  it('the query with logo_url is the plain one plus that field (refused by a gateway without it, as today’s)', () => {
    const schema = buildSchema(
      readFileSync(fileURLToPath(new URL('./__fixtures__/gateway-schema.gql', import.meta.url)), 'utf8'),
    )
    expect(GET_PRODUCT_SHIPPING).toContain('description')
    expect(GET_PRODUCT_SHIPPING_WITH_LOGO.replace(/\s*logo_url/, '').replace('WithLogo', '')).toBe(GET_PRODUCT_SHIPPING)
    const errors = validate(schema, parse(GET_PRODUCT_SHIPPING_WITH_LOGO))
    if (errors.length) expect(errors.map((e) => e.message).join(' ')).toContain('logo_url')
  })

  describe('against the gateway', () => {
    const answer = { Channel: { GetProductsByIds: [{ id: 1, product_shipping: [{ id: 'h', name: 'Helthjem - x', description: 'Leveringstid 1-5 dager', default: true, shipping_country: NO(59) }] }] } }
    beforeEach(() => resetShippingLogoSupport())

    it('a gateway without logo_url: asked again without it, the rates arrive, and the page stops asking for it', async () => {
      const client = new CommerceClient({ endpoint: 'https://graph.example', apiKey: 'k' })
      const request = vi.spyOn(client.raw, 'request').mockImplementation((async (query: string) => {
        if (String(query).includes('logo_url')) throw new Error('Cannot query field "logo_url" on type "ProductShipping".')
        return answer
      }) as any)
      const first = await client.channel.product.getShippingRates(1, { country: 'NO', currency: 'NOK' })
      expect(first?.map((r) => r.description)).toEqual(['Leveringstid 1-5 dager'])
      expect(request).toHaveBeenCalledTimes(2)
      await client.channel.product.getShippingRates(1, { country: 'NO', currency: 'NOK' })
      expect(request).toHaveBeenCalledTimes(3) // straight to the plain query
      expect(String(request.mock.calls[2]?.[0])).not.toContain('logo_url')
    })

    it('several products are asked for in ONE request, each with its own rates', async () => {
      const client = new CommerceClient({ endpoint: 'https://graph.example', apiKey: 'k' })
      const request = vi.spyOn(client.raw, 'request').mockResolvedValue({
        Channel: { GetProductsByIds: [
          { id: 2, product_shipping: [{ id: 'f', name: 'Bring', default: true, shipping_country: NO(0) }] },
          { id: 1, product_shipping: [{ id: 'h', name: 'Helthjem', default: true, shipping_country: NO(59) }] },
          { id: 3, product_shipping: [] },
        ] },
      } as any)
      const rates = await client.channel.product.getShippingRatesByIds([1, 2, 2, 3, 4, 0, Number.NaN], { country: 'NO', currency: 'NOK' })
      expect(request).toHaveBeenCalledTimes(1)
      expect((request.mock.calls[0] as unknown[])[1]).toEqual({ productIds: [1, 2, 3, 4], useCache: false, currency: 'NOK', shippingCountryCode: 'NO' })
      expect(String(request.mock.calls[0]?.[0])).not.toContain('logo_url')
      expect(rates.get(1)?.map((r) => r.price)).toEqual([59])
      expect(rates.get(2)?.map((r) => r.price)).toEqual([0])
      expect(rates.get(3)).toEqual([]) // none for this country
      expect(rates.get(4)).toBeNull() // the gateway did not answer for it: unknown
      expect([...rates.keys()]).toEqual([1, 2, 3, 4])
    })

    it('several products: a failure leaves every one unknown, and nothing is asked for no products', async () => {
      const client = new CommerceClient({ endpoint: 'https://graph.example', apiKey: 'k' })
      const request = vi.spyOn(client.raw, 'request').mockRejectedValue(new Error('socket hang up'))
      const rates = await client.channel.product.getShippingRatesByIds([1, 2], { country: 'NO' })
      expect([...rates.entries()]).toEqual([[1, null], [2, null]])
      expect(request).toHaveBeenCalledTimes(1)
      expect((await client.channel.product.getShippingRatesByIds([])).size).toBe(0)
      expect(request).toHaveBeenCalledTimes(1)
    })

    it('any other failure is still «could not be read» (null), not a second try', async () => {
      const client = new CommerceClient({ endpoint: 'https://graph.example', apiKey: 'k' })
      const request = vi.spyOn(client.raw, 'request').mockRejectedValue(new Error('socket hang up'))
      expect(await client.channel.product.getShippingRates(1, { country: 'NO' })).toBeNull()
      expect(request).toHaveBeenCalledTimes(1)
    })
  })
})
