/**
 * The contract with the commerce gateway (`vio-live/graphql#30`,
 * `src/Infra/GraphQL/schema.gql`): every input type the SDK declares as a
 * variable, every argument it passes and every field it sends for the
 * order's attribution (ADR-0035 phase B) exists in the gateway's schema under
 * that exact name. Read from the real file when `VIO_GATEWAY_SCHEMA` points
 * at a checkout of the gateway, else from the copy in `__fixtures__` (taken
 * from #30 at `133bd2a`, plus the discount-by-campaign contract: `campaign_id`
 * on ApplyDiscount, `code` optional on both discount mutations, and
 * `discount_source` on the carts and checkouts; and `Image.sizes` with its
 * `ImageSizes` type, vio-live/graphql#49; and the brand's promotions of
 * ADR-0044 — `promotions` / `promotion_hints` on the carts and checkouts,
 * `AppliedPromotionDTO`, `PromotionHintDTO`, `PriceDataDTO.promotion_id`,
 * `TotalsDTO.promotion_discounts` — copied from the gateway's
 * `feature/promociones-marca` at `45c71dc`; plus `GetCheckoutDTO.duplicate_of`,
 * a field of the gateway's code its committed `schema.gql` does not list yet;
 * and ADR-0045's free shipping — `shipping_discounts` / `ShippingDiscountDTO`,
 * `TotalsDTO.shipping_discount`, `PromotionHintDTO.kind` — and ADR-0046's
 * `Product.lowest_price`: written from the ADRs, and checked against the
 * gateway's `feature/promociones-marca` at `47a029e` (the same names);
 * and the product's reviews and specs — `Product.review_rating`,
 * `review_count`, `specs` / `ProductSpecs { fit material size_insight }` —
 * with the names the gateway gave them (2026-12-10; core/product-facts.ts is
 * the one place that changes with them); and the codes on a cart one by one —
 * `applied_codes` / `AppliedCodeDTO` and `ref` on DeleteAppliedDiscount —
 * as the gateway's branch that adds them has them (2026-12-11), before it is
 * deployed; refresh it when the gateway changes). A name that
 * drifts here would make the SDK fall back to the legacy shape — silently
 * but for a console line — so this test is what keeps the two in step.
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildSchema, getOperationAST, getVariableValues, parse, validate } from 'graphql'
import { describe, expect, it } from 'vitest'
import { lineOriginWire } from '../cart/origin-wire.js'
import { checkoutAttributionOf } from '../checkout/attribution.js'
import {
  ADD_ITEM_MUTATION,
  APPLY_CAMPAIGN_DISCOUNT_MUTATION,
  APPLY_DISCOUNT_MUTATION,
  APPLY_DISCOUNT_MUTATION_LEGACY,
  CREATE_CHECKOUT_MUTATION,
  CREATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION,
  DELETE_APPLIED_CODE_MUTATION,
  DELETE_APPLIED_DISCOUNT_MUTATION,
  DELETE_CART_DISCOUNT_MUTATION,
  GET_CART_QUERY,
  GET_CART_WITH_DISCOUNT_CODE_QUERY,
  GET_CART_WITH_DISCOUNT_SOURCE_QUERY,
  GET_CHECKOUT_QUERY,
  GET_CHECKOUT_WITH_PROMOTIONS_QUERY,
  GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY,
  GET_CART_WITH_PROMOTIONS_QUERY,
  cartQueryWith,
  UPDATE_CHECKOUT_MUTATION,
  UPDATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION,
  UPDATE_ITEM_MUTATION,
  UPDATE_ITEM_WITH_ORIGIN_MUTATION,
} from './cart-queries.js'
import { featureTokens } from './gateway-features.js'
import { GET_PRODUCTS_BY_IDS, GET_PRODUCTS_BY_IDS_LEGACY, GET_PRODUCTS_BY_IDS_WITH_LOWEST_PRICE, productsQueryWith } from './commerce.js'

const schemaPath = process.env.VIO_GATEWAY_SCHEMA ?? fileURLToPath(new URL('./__fixtures__/gateway-schema.gql', import.meta.url))
const schema = readFileSync(schemaPath, 'utf8')

/** `name: Type` pairs of a block, its `"""` descriptions stripped. */
function declarations(block: string): Record<string, string> {
  const out: Record<string, string> = {}
  const bare = block.replace(/"""[\s\S]*?"""/g, '')
  for (const m of bare.matchAll(/^\s*(\w+)\s*:\s*([\w[\]!]+)/gm)) out[m[1]!] = m[2]!
  return out
}

/** The fields of `input <name> { … }`. */
function inputFields(name: string): Record<string, string> {
  const m = schema.match(new RegExp(`\\ninput ${name} \\{([\\s\\S]*?)\\n\\}`))
  if (!m) throw new Error(`input ${name} is not in ${schemaPath}`)
  return declarations(m[1]!)
}

/** The arguments of a mutation field `Name(…): Type`. */
function argsOf(field: string): Record<string, string> {
  const m = schema.match(new RegExp(`\\n  ${field}\\(([\\s\\S]*?)\\n  \\): `))
  if (!m) throw new Error(`${field}( is not in ${schemaPath}`)
  return declarations(m[1]!)
}

/** The fields of `type <name> { … }`. */
function typeFields(name: string): Record<string, string> {
  const m = schema.match(new RegExp(`\\ntype ${name} \\{([\\s\\S]*?)\\n\\}`))
  if (!m) throw new Error(`type ${name} is not in ${schemaPath}`)
  return declarations(m[1]!)
}

/** `$name: Type` of a document's variables. */
function variablesOf(document: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of document.matchAll(/\$(\w+):\s*([\w[\]!]+)/g)) out[m[1]!] = m[2]!
  return out
}

/** The argument names a document passes to `Field(`. */
function passedArgs(document: string, field: string): string[] {
  const m = document.match(new RegExp(`${field}\\(([^)]*)\\)`))
  if (!m) throw new Error(`${field}( is not in the document`)
  return [...m[1]!.matchAll(/(\w+)\s*:\s*\$/g)].map((x) => x[1]!)
}

const bareType = (type: string) => type.replace(/[[\]!]/g, '')

/** A fully filled origin / attribution: every field the SDK can ever send. */
const ORIGIN = lineOriginWire(
  { campaignId: 1, slot: 'hero', componentKind: 'card', contentUrl: 'https://h.example/a', contentTitle: 'T' },
  { privacyMode: 'standard' },
)!
const ATTRIBUTION = checkoutAttributionOf({
  surfaceKey: 'k',
  pageCampaignId: 1,
  content: { url: 'https://h.example/a', title: 'T' },
  landing: { referrer: 'https://r.example/', utm: { utm_source: 's', utm_medium: 'm', utm_campaign: 'c' }, url: 'https://h.example/l' },
  privacyMode: 'standard',
})!

describe(`the gateway schema (${process.env.VIO_GATEWAY_SCHEMA ? 'VIO_GATEWAY_SCHEMA' : 'fixture'})`, () => {
  it('has every input type the SDK declares as a variable, under that name', () => {
    for (const document of [UPDATE_ITEM_WITH_ORIGIN_MUTATION, CREATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION, UPDATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION, ADD_ITEM_MUTATION]) {
      for (const type of Object.values(variablesOf(document)).map(bareType)) {
        if (['String', 'Int', 'Boolean', 'Float', 'ID'].includes(type)) continue
        expect(schema, `input ${type} declared by the SDK`).toMatch(new RegExp(`\\ninput ${type} \\{`))
      }
    }
  })

  it('names the features by the gateway\'s own names (what a refusal would quote)', () => {
    for (const feature of ['line_origin', 'checkout_attribution'] as const) {
      const [argument, ...types] = featureTokens(feature)
      expect(types.length).toBeGreaterThan(0)
      for (const type of types) expect(schema, `input ${type} of ${feature}`).toMatch(new RegExp(`\\ninput ${type} \\{`))
      expect(argument).toMatch(/^[a-z_]+$/)
    }
    expect(featureTokens('line_origin')[0]).toBe('origin')
    expect(featureTokens('checkout_attribution')[0]).toBe('attribution')
  })

  it('AddItem: LineItemInput.origin is the line origin, with every field the SDK sends', () => {
    const lineItem = inputFields('LineItemInput')
    expect(lineItem.origin).toBeDefined()
    expect(featureTokens('line_origin')).toContain(bareType(lineItem.origin!))
    const origin = inputFields(bareType(lineItem.origin!))
    for (const field of Object.keys(ORIGIN)) expect(origin, `origin.${field}`).toHaveProperty(field)
    expect(origin.campaign_id).toBe('Int')
  })

  it('UpdateItem: takes origin of the SDK\'s variable type, and every argument the SDK passes', () => {
    const args = argsOf('UpdateItem')
    const vars = variablesOf(UPDATE_ITEM_WITH_ORIGIN_MUTATION)
    expect(args.origin).toBe(vars.origin)
    expect(featureTokens('line_origin')).toContain(bareType(args.origin!))
    for (const name of passedArgs(UPDATE_ITEM_WITH_ORIGIN_MUTATION, 'UpdateItem')) expect(args, `UpdateItem(${name})`).toHaveProperty(name)
  })

  it('CreateCheckout / UpdateCheckout: take attribution of the SDK\'s variable type, with every field and every argument the SDK sends', () => {
    for (const [field, document] of [
      ['CreateCheckout', CREATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION],
      ['UpdateCheckout', UPDATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION],
    ] as const) {
      const args = argsOf(field)
      expect(args.attribution).toBe(variablesOf(document).attribution)
      expect(featureTokens('checkout_attribution')).toContain(bareType(args.attribution!))
      for (const name of passedArgs(document, field)) expect(args, `${field}(${name})`).toHaveProperty(name)
    }
    const attribution = inputFields(bareType(argsOf('CreateCheckout').attribution!))
    for (const field of Object.keys(ATTRIBUTION)) expect(attribution, `attribution.${field}`).toHaveProperty(field)
    expect(attribution.campaign_id).toBe('Int')
    const entryType = bareType(attribution.entry!)
    expect(featureTokens('checkout_attribution')).toContain(entryType)
    const entry = inputFields(entryType)
    for (const field of Object.keys(ATTRIBUTION.entry!)) expect(entry, `entry.${field}`).toHaveProperty(field)
  })

  it('ApplyDiscount / DeleteAppliedDiscount: take the cart and the code — or the campaign, or the cart alone — under the names the SDK passes', () => {
    expect(Object.keys(argsOf('ApplyDiscount')).sort()).toEqual(['campaign_id', 'cart_id', 'code'])
    expect(Object.keys(argsOf('DeleteAppliedDiscount')).sort()).toEqual(['cart_id', 'code', 'ref'])
    expect(argsOf('ApplyDiscount').campaign_id).toBe('Int')
    for (const [field, document, passed] of [
      ['ApplyDiscount', APPLY_DISCOUNT_MUTATION, ['cart_id', 'code']],
      ['ApplyDiscount', APPLY_CAMPAIGN_DISCOUNT_MUTATION, ['campaign_id', 'cart_id']],
      ['DeleteAppliedDiscount', DELETE_APPLIED_DISCOUNT_MUTATION, ['cart_id', 'code']],
      ['DeleteAppliedDiscount', DELETE_CART_DISCOUNT_MUTATION, ['cart_id']],
      ['DeleteAppliedDiscount', DELETE_APPLIED_CODE_MUTATION, ['cart_id', 'ref']],
    ] as const) {
      const args = argsOf(field)
      // The call inside the selection (the operation is named like the field, or after it: not that one).
      const call = [...document.matchAll(new RegExp(`${field}\\(([^)]*)\\)`, 'g'))].map((m) => m[1]!).find((a) => /:\s*\$/.test(a))
      expect([...(call ?? '').matchAll(/(\w+)\s*:\s*\$/g)].map((m) => m[1]).sort()).toEqual([...passed])
      expect(args.cart_id).toBe(variablesOf(document).cartId)
    }
    // What a gateway without the campaign would quote when it refuses the argument.
    expect(featureTokens('discount_campaign')).toEqual(['campaign_id'])
  })

  it('the discount on the wire: what a line is taken off (price.discount), the code of the cart and the checkout\'s totals', () => {
    expect(typeFields('PriceDataDTO').discount).toBe('Float')
    // The code of the cart is on every answer that is a cart; the SDK reads it from GetCart.
    for (const cart of [
      'CartDTO',
      'GetCartDTO',
      'CreateCartDTO',
      'CreateItemToCartDTO',
      'UpdateItemToCartDTO',
      'RemoveItemToCartDTO',
      'UpdateCartDTO',
      'UpdateShippingsBySupplierDTO',
    ]) {
      expect(typeFields(cart).discount_code, cart).toBe('String')
      expect(typeFields(cart).discount_source, cart).toBe('String')
    }
    expect(typeFields('GetCheckoutDTO').discount_source).toBe('String')
    expect(featureTokens('cart_discount_source')).toEqual(['discount_source'])
    expect(typeFields('TotalsDTO')).toMatchObject({ discounts: 'Float', total: 'Float', taxes: 'Float' })
    expect(typeFields('GetCheckoutDTO').discount_code).toBe('String')
    // …and the checkout the receipt is read from asks for them.
    for (const field of ['discount_code', 'discounts', 'discount']) expect(GET_CHECKOUT_QUERY).toMatch(new RegExp(`\\n\\s+${field}\\n`))
    // What a gateway without the cart's code would quote when it refuses the selection.
    expect(featureTokens('cart_discount_code')).toEqual(['discount_code'])
  })

  it('ApplyDiscount answers with the gifts of the code: product, variant and quantity', () => {
    const answer = typeFields('ApplyDiscountDTO')
    expect(answer).toMatchObject({ executed: 'Boolean!', message: 'String!' })
    expect(answer.gifts).toBeDefined()
    expect(answer.gifts).toBe('[ApplyDiscountGiftDTO!]')
    const gift = typeFields(bareType(answer.gifts!))
    expect(gift).toEqual({ product_id: 'Int!', quantity: 'Int!', variant_id: 'Int' })
    for (const field of ['product_id', 'variant_id', 'quantity']) expect(APPLY_DISCOUNT_MUTATION).toMatch(new RegExp(`\\n\\s+${field}\\n`))
    expect(featureTokens('discount_gifts')).toEqual(['gifts'])
  })
})

describe('the gateway schema, validated for real (graphql)', () => {
  const built = buildSchema(schema)

  /** The operation validated against the schema and its variables coerced — what the gateway does before running anything. */
  function accepts(document: string, variables: Record<string, unknown>) {
    const doc = parse(document)
    const errors = validate(built, doc)
    expect(errors.map((e) => e.message)).toEqual([])
    const operation = getOperationAST(doc)!
    const coerced = getVariableValues(built, operation.variableDefinitions ?? [], variables)
    expect((coerced.errors ?? []).map((e) => e.message)).toEqual([])
    return coerced.coerced!
  }

  it('AddItem with origin on the line', () => {
    const coerced = accepts(ADD_ITEM_MUTATION, {
      cartId: 'c',
      lineItems: [{ product_id: 9, quantity: 1, variant_id: null, origin: ORIGIN }],
    })
    expect((coerced.lineItems as Array<{ origin: unknown }>)[0]!.origin).toEqual(ORIGIN)
  })

  it('UpdateItem with $origin', () => {
    const coerced = accepts(UPDATE_ITEM_WITH_ORIGIN_MUTATION, { cartId: 'c', cartItemId: 'i', shippingId: null, qty: 2, origin: ORIGIN })
    expect(coerced.origin).toEqual(ORIGIN)
  })

  it('CreateCheckout and UpdateCheckout with $attribution', () => {
    expect(accepts(CREATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION, { cartId: 'c', attribution: ATTRIBUTION }).attribution).toEqual(ATTRIBUTION)
    const vars = {
      checkoutId: 'CHK',
      email: 'kari@example.no',
      buyerAcceptsPurchaseConditions: true,
      buyerAcceptsTermsConditions: true,
      attribution: ATTRIBUTION,
    }
    expect(accepts(UPDATE_CHECKOUT_WITH_ATTRIBUTION_MUTATION, vars).attribution).toEqual(ATTRIBUTION)
  })

  it('a campaign_id over Int would be refused at coercion — which is why the SDK never sends one', () => {
    const doc = parse(UPDATE_ITEM_WITH_ORIGIN_MUTATION)
    const operation = getOperationAST(doc)!
    const coerced = getVariableValues(built, operation.variableDefinitions ?? [], {
      cartId: 'c',
      cartItemId: 'i',
      qty: 2,
      origin: { campaign_id: 2_147_483_648 },
    })
    expect(coerced.errors?.length ?? 0).toBeGreaterThan(0)
    expect(lineOriginWire({ campaignId: 2_147_483_648, slot: 'hero' }, { privacyMode: 'standard' })).not.toHaveProperty('campaign_id')
  })

  it('ApplyDiscount and DeleteAppliedDiscount', () => {
    expect(accepts(APPLY_DISCOUNT_MUTATION, { cartId: 'c', code: 'GAVE' })).toEqual({ cartId: 'c', code: 'GAVE' })
    expect(accepts(APPLY_DISCOUNT_MUTATION_LEGACY, { cartId: 'c', code: 'GAVE' })).toEqual({ cartId: 'c', code: 'GAVE' })
    expect(APPLY_DISCOUNT_MUTATION_LEGACY).not.toContain('gifts')
    expect(accepts(DELETE_APPLIED_DISCOUNT_MUTATION, { cartId: 'c', code: 'GAVE' })).toEqual({ cartId: 'c', code: 'GAVE' })
    expect(accepts(APPLY_CAMPAIGN_DISCOUNT_MUTATION, { cartId: 'c', campaignId: 5 })).toEqual({ cartId: 'c', campaignId: 5 })
    expect(accepts(DELETE_CART_DISCOUNT_MUTATION, { cartId: 'c' })).toEqual({ cartId: 'c' })
    expect(accepts(DELETE_APPLIED_CODE_MUTATION, { cartId: 'c', ref: '12' })).toEqual({ cartId: 'c', ref: '12' })
  })

  it('the codes on a cart one by one: GetCart with applied_codes — and without, for a gateway that predates them', () => {
    const withCodes = cartQueryWith({ discountCode: true, discountSource: true, promotions: true, shippingDiscounts: true })
    accepts(withCodes, { cartId: 'c' })
    accepts(cartQueryWith({ shippingDiscounts: true }), { cartId: 'c' })
    accepts(cartQueryWith({ discountCode: true, discountSource: true, shippingDiscounts: true, appliedCodes: false }), { cartId: 'c' })
    expect(cartQueryWith({ discountCode: true, discountSource: true, shippingDiscounts: true, appliedCodes: false })).not.toMatch(/applied_codes/)
    expect(GET_CART_WITH_DISCOUNT_SOURCE_QUERY).not.toMatch(/applied_codes/)
    const code = typeFields('AppliedCodeDTO')
    expect(code).toMatchObject({ ref: 'String!', source: 'String!', code: 'String', campaign_id: 'Int', amount: 'Float!', free_shipping: 'Boolean!' })
    expect(code.gift_product_ids).toBe('[Int!]!')
    for (const field of Object.keys(code)) expect(withCodes).toMatch(new RegExp(`\\n\\s+${field}\\n`))
    for (const dto of ['GetCartDTO', 'CartDTO']) expect(typeFields(dto).applied_codes, dto).toBe('[AppliedCodeDTO!]')
    // What a refusal would quote: the field, and the fields of its own no other field of GetCart has.
    expect(featureTokens('cart_applied_codes')).toEqual(['applied_codes', 'ref', 'campaign_id', 'gift_product_ids', 'free_shipping'])
    expect(argsOf('DeleteAppliedDiscount').ref).toBe('String')
  })

  it('GetCart with the cart\'s discount_code and discount_source — and the query a page without discounts sends', () => {
    accepts(GET_CART_WITH_DISCOUNT_SOURCE_QUERY, { cartId: 'c' })
    accepts(GET_CART_WITH_DISCOUNT_CODE_QUERY, { cartId: 'c' })
    accepts(GET_CART_QUERY, { cartId: 'c' })
  })

  it('GetCart with the brand\'s promotions (applied, close, per line), alone and with the discount fields', () => {
    accepts(GET_CART_WITH_PROMOTIONS_QUERY, { cartId: 'c' })
    accepts(cartQueryWith({ discountCode: true, discountSource: true, promotions: true }), { cartId: 'c' })
    accepts(cartQueryWith({ discountCode: true, promotions: true }), { cartId: 'c' })
    for (const field of ['promotions', 'promotion_hints', 'promotion_id', 'items_missing', 'amount_missing', 'potential_saving', 'saving']) {
      expect(GET_CART_WITH_PROMOTIONS_QUERY).toMatch(new RegExp(`\\n\\s+${field}(\\n| \\{)`))
    }
  })

  it('GetCheckout with the promotions it was paid with — and the query a gateway without them gets', () => {
    accepts(GET_CHECKOUT_WITH_PROMOTIONS_QUERY, { checkoutId: 'CHK' })
    accepts(GET_CHECKOUT_QUERY, { checkoutId: 'CHK' })
    expect(GET_CHECKOUT_QUERY).not.toMatch(/promotion/)
    for (const field of ['promotions', 'promotion_discounts', 'promotion_id']) {
      expect(GET_CHECKOUT_WITH_PROMOTIONS_QUERY).toMatch(new RegExp(`\\n\\s+${field}(\\n| \\{)`))
    }
  })

  it('free shipping (ADR-0045): GetCart and GetCheckout with what takes the shipping off', () => {
    accepts(cartQueryWith({ promotions: true, shippingDiscounts: true }), { cartId: 'c' })
    accepts(cartQueryWith({ discountCode: true, discountSource: true, promotions: true, shippingDiscounts: true }), { cartId: 'c' })
    accepts(GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY, { checkoutId: 'CHK' })
    const cart = cartQueryWith({ promotions: true, shippingDiscounts: true })
    for (const field of ['shipping_discounts', 'kind', 'source', 'promotion_id']) expect(cart).toMatch(new RegExp(`\\n\\s+${field}(\\n| \\{)`))
    expect(GET_CHECKOUT_WITH_SHIPPING_DISCOUNTS_QUERY).toMatch(/\n\s+shipping_discount\n/)
  })

  it('names the promotion features by the gateway\'s own field names (what a refusal would quote)', () => {
    // Fields only: a type would also be named by another feature's refusal («… on type "PromotionHintDTO"»).
    for (const feature of ['cart_promotions', 'checkout_promotions', 'cart_shipping_discounts', 'checkout_shipping_discounts'] as const) {
      for (const token of featureTokens(feature)) expect(token, feature).toMatch(/^[a-z_]+$/)
    }
    expect(typeFields('PriceDataDTO').promotion_id).toBe('String')
    expect(typeFields('TotalsDTO').promotion_discounts).toBe('Float')
    for (const dto of ['GetCartDTO', 'CartDTO', 'GetCheckoutDTO']) {
      expect(typeFields(dto).promotions, dto).toBe('[AppliedPromotionDTO!]')
      expect(typeFields(dto).promotion_hints, dto).toBe('[PromotionHintDTO!]')
    }
  })

  it('GetProductsByIds with the lowest price of the last 30 days (ADR-0046), with and without the image sizes', () => {
    const variables = { currency: 'NOK', imageSize: 'large', productIds: [1], useCache: true, shippingCountryCode: 'NO' }
    accepts(GET_PRODUCTS_BY_IDS_WITH_LOWEST_PRICE, variables)
    accepts(productsQueryWith({ lowestPrice: true }), variables)
    expect(GET_PRODUCTS_BY_IDS_WITH_LOWEST_PRICE).toMatch(/\n\s+lowest_price\n/)
    expect(GET_PRODUCTS_BY_IDS).not.toMatch(/lowest_price/)
    expect(featureTokens('product_lowest_price')).toEqual(['lowest_price'])
  })

  it('GetProductsByIds with the product\'s reviews and specs — and without them, for a gateway that predates them', () => {
    const variables = { currency: 'NOK', imageSize: 'large', productIds: [1], useCache: true, shippingCountryCode: 'NO' }
    for (const imageSizes of [true, false]) {
      for (const lowestPrice of [true, false]) {
        accepts(productsQueryWith({ imageSizes, lowestPrice }), variables)
        const without = productsQueryWith({ imageSizes, lowestPrice, facts: false })
        accepts(without, variables)
        expect(without).not.toMatch(/review_|specs/)
      }
    }
    for (const field of ['review_rating', 'review_count']) expect(GET_PRODUCTS_BY_IDS).toMatch(new RegExp(`\\n\\s+${field}\\n`))
    expect(GET_PRODUCTS_BY_IDS).toMatch(/\n\s+specs \{\s+fit\s+material\s+size_insight\s+\}/)
    // What a refusal quotes: a field the gateway lacks, on Product or on its specs.
    for (const token of ['review_rating', 'review_count', 'specs', 'fit', 'material', 'size_insight']) {
      expect(featureTokens('product_reviews_specs')).toContain(token)
    }
  })

  it('GetProductsByIds with the size variants of every image (Image.sizes) — and the query a gateway without them gets', () => {
    const variables = { currency: 'NOK', imageSize: 'large', productIds: [1], useCache: true, shippingCountryCode: 'NO' }
    accepts(GET_PRODUCTS_BY_IDS, variables)
    accepts(GET_PRODUCTS_BY_IDS_LEGACY, variables)
    // What a gateway that predates the field would quote when it refuses the query.
    expect(featureTokens('image_sizes')).toEqual(['sizes'])
    expect(schema).toMatch(/\ntype Image \{[^}]*\n {2}sizes: ImageSizes\n/)
    for (const field of ['thumbnail_webp', 'medium_webp', 'large_webp']) {
      expect(schema, `ImageSizes.${field}`).toMatch(new RegExp(`\\ntype ImageSizes \\{[^}]*\\n {2}${field}: String!`))
    }
  })

  it('the legacy documents validate too (what a gateway that predates the arguments gets)', () => {
    for (const [document, variables] of [
      [UPDATE_ITEM_MUTATION, { cartId: 'c', cartItemId: 'i', shippingId: null, qty: 1 }],
      [CREATE_CHECKOUT_MUTATION, { cartId: 'c' }],
      [UPDATE_CHECKOUT_MUTATION, { checkoutId: 'CHK' }],
    ] as const) {
      accepts(document, variables as Record<string, unknown>)
    }
  })
})
