import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The product's reviews and specs travel in the products query
 * (`product_reviews_specs`). A gateway that does not know them — or has `specs` in
 * another shape — refuses the WHOLE query at validation: the cards would
 * have no products. So it is asked once more without them, and for the
 * rest of the page load straight without them.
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

const products = (wantLowestPrice = false) =>
  createCommerceClient({ endpoint: 'https://graph-ql.example', apiKey: 'channel-key', wantLowestPrice: () => wantLowestPrice }).channel
    .product
const ok = { Channel: { GetProductsByIds: [{ id: 1, title: 'p1', review_rating: 4.4, review_count: 133 }] } }
/** What graphql-request throws for a validation error: nothing ran, no data, no path. */
const refusal = (...messages: string[]) => {
  const errors = messages.map((message) => ({ message }))
  return Object.assign(new Error(`${messages[0]}: ${JSON.stringify({ response: { errors, status: 400 } })}`), {
    response: { errors, status: 400 },
  })
}
const WITHOUT_FACTS = productsQueryWith({ imageSizes: true, facts: false })

beforeEach(() => {
  state.queries.length = 0
  state.answer = () => ok
  resetGatewayFeatures()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('the product query with the reviews and specs', () => {
  it('a gateway that knows them: one request, with them, and they reach the caller', async () => {
    await expect(products().getByIds({ product_ids: [1], currency: 'NOK' })).resolves.toEqual(ok.Channel.GetProductsByIds)
    expect(state.queries).toEqual([GET_PRODUCTS_BY_IDS])
    expect(GET_PRODUCTS_BY_IDS).toContain('review_rating')
  })

  it('a gateway that does not: the same question once more without them, and the products come', async () => {
    state.answer = (query) => (query.includes('review_rating') ? refusal('Cannot query field "review_rating" on type "Product".') : ok)

    await expect(products().getByIds({ product_ids: [1], currency: 'NOK' })).resolves.toHaveLength(1)
    expect(state.queries).toEqual([GET_PRODUCTS_BY_IDS, WITHOUT_FACTS])
    expect(gatewayHas('product_reviews_specs')).toBe(false)
  })

  it('…and for the rest of the page load it is asked without them straight away', async () => {
    state.answer = (query) => (query.includes('review_rating') ? refusal('Cannot query field "review_rating" on type "Product".') : ok)
    await products().getByIds({ product_ids: [1], currency: 'NOK' })
    state.queries.length = 0

    await products().getByIds({ product_ids: [2], currency: 'NOK' })
    expect(state.queries).toEqual([WITHOUT_FACTS])
  })

  it('a gateway whose specs have other fields, or are a scalar: also asked again without them', async () => {
    for (const message of [
      'Cannot query field "size_insight" on type "ProductSpecs".',
      'Field "specs" must not have a selection since type "JSON" has no subfields.',
    ]) {
      resetGatewayFeatures()
      state.queries.length = 0
      state.answer = (query) => (query.includes('specs') ? refusal(message) : ok)
      await expect(products().getByIds({ product_ids: [1], currency: 'NOK' })).resolves.toHaveLength(1)
      expect(state.queries, message).toEqual([GET_PRODUCTS_BY_IDS, WITHOUT_FACTS])
    }
  })

  it('a brand that shows its lowest price, on a gateway with neither: the products come without both', async () => {
    state.answer = (query) => {
      const errors = [
        ...(query.includes('lowest_price') ? ['Cannot query field "lowest_price" on type "Product".'] : []),
        ...(query.includes('review_rating') ? ['Cannot query field "review_rating" on type "Product".'] : []),
      ]
      return errors.length === 0 ? ok : refusal(...errors)
    }
    await expect(products(true).getByIds({ product_ids: [1], currency: 'NOK' })).resolves.toHaveLength(1)
    expect(state.queries.at(-1)).toBe(productsQueryWith({ imageSizes: true, lowestPrice: false, facts: false }))
    expect(gatewayHas('product_reviews_specs')).toBe(false)
    expect(gatewayHas('product_lowest_price')).toBe(false)
  })

  it('a gateway with neither the image sizes nor them: in the end the query as it was before both', async () => {
    state.answer = (query) =>
      query.includes('review_rating')
        ? refusal('Cannot query field "review_rating" on type "Product".')
        : query.includes('sizes')
          ? refusal('Cannot query field "sizes" on type "Image".')
          : ok
    await expect(products().getByIds({ product_ids: [1], currency: 'NOK' })).resolves.toHaveLength(1)
    expect(state.queries.at(-1)).toBe(GET_PRODUCTS_BY_IDS_LEGACY)
    expect(GET_PRODUCTS_BY_IDS_LEGACY).not.toMatch(/sizes|review_|specs/)
  })

  it('any other failure is not repeated and reaches the caller', async () => {
    state.answer = () => new Error('Network request failed')

    await expect(products().getByIds({ product_ids: [1], currency: 'NOK' })).rejects.toThrow('Network request failed')
    expect(state.queries).toEqual([GET_PRODUCTS_BY_IDS])
    expect(gatewayHas('product_reviews_specs')).toBe(true)
  })
})
