import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * `Image.sizes` is in the gateway since 2026-11-30. A gateway without it
 * refuses the WHOLE product query at validation: the cards would have no
 * products. So it is a gateway feature (`image_sizes`): asked with it, and
 * once more without it when the gateway says it does not know `sizes`.
 */
const state = vi.hoisted(() => ({
  queries: [] as string[],
  answer: (_query: string): unknown => ({ Channel: { GetProductsByIds: [{ id: 1, title: 'p1' }] } }),
}))

vi.mock('graphql-request', () => ({
  GraphQLClient: class {
    async request(query: string) {
      state.queries.push(query)
      const result = state.answer(query)
      if (result instanceof Error) throw result
      return result
    }
  },
}))

import { createCommerceClient, GET_PRODUCTS_BY_IDS, GET_PRODUCTS_BY_IDS_LEGACY, productsQueryWith } from './commerce.js'
import { gatewayHas, resetGatewayFeatures } from './gateway-features.js'

const products = () => createCommerceClient({ endpoint: 'https://graph-ql.example', apiKey: 'channel-key' }).channel.product
const ok = { Channel: { GetProductsByIds: [{ id: 1, title: 'p1' }] } }
/** Without the sizes — still with the reviews and specs, which a gateway that knows them answers. */
const WITHOUT_SIZES = productsQueryWith({ imageSizes: false })
/** What graphql-request throws for a validation error: nothing ran, no data, no path. */
const unknownSizes = () =>
  Object.assign(new Error('Cannot query field "sizes" on type "Image".: {"response":{"errors":[{"message":"Cannot query field \\"sizes\\" on type \\"Image\\"."}],"status":400}}'), {
    response: { errors: [{ message: 'Cannot query field "sizes" on type "Image".' }], status: 400 },
  })

beforeEach(() => {
  state.queries.length = 0
  state.answer = () => ok
  resetGatewayFeatures()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('the product query and Image.sizes', () => {
  it('asks the WebP size variants of every image, the product’s and each variant’s', () => {
    expect(GET_PRODUCTS_BY_IDS.match(/sizes \{\s+thumbnail_webp\s+medium_webp\s+large_webp\s+\}/g)).toHaveLength(2)
    expect(GET_PRODUCTS_BY_IDS_LEGACY).not.toContain('sizes')
    expect(WITHOUT_SIZES).not.toContain('sizes')
    // Nothing else differs between the two.
    expect(GET_PRODUCTS_BY_IDS.replace(/\s*sizes \{[^}]+\}/g, '').replace(/\s+/g, ' ')).toBe(
      WITHOUT_SIZES.replace(/\s+/g, ' '),
    )
  })

  it('a gateway that knows the field: one request, with sizes', async () => {
    await expect(products().getByIds({ product_ids: [1], currency: 'NOK' })).resolves.toHaveLength(1)
    expect(state.queries).toEqual([GET_PRODUCTS_BY_IDS])
  })

  it('a gateway that does not: the same question once more without sizes, and the products come', async () => {
    state.answer = (query) => (query.includes('sizes') ? unknownSizes() : ok)

    await expect(products().getByIds({ product_ids: [1], currency: 'NOK' })).resolves.toEqual(ok.Channel.GetProductsByIds)
    expect(state.queries).toEqual([GET_PRODUCTS_BY_IDS, WITHOUT_SIZES])
    expect(gatewayHas('image_sizes')).toBe(false)
  })

  it('…and for the rest of the page load it is asked without them straight away', async () => {
    state.answer = (query) => (query.includes('sizes') ? unknownSizes() : ok)
    await products().getByIds({ product_ids: [1], currency: 'NOK' })
    state.queries.length = 0

    await products().getByIds({ product_ids: [2], currency: 'NOK' })
    expect(state.queries).toEqual([WITHOUT_SIZES])
  })

  it('any other failure is not repeated and reaches the caller', async () => {
    state.answer = () => new Error('Network request failed')

    await expect(products().getByIds({ product_ids: [1], currency: 'NOK' })).rejects.toThrow('Network request failed')
    expect(state.queries).toEqual([GET_PRODUCTS_BY_IDS])
    expect(gatewayHas('image_sizes')).toBe(true)
  })
})
