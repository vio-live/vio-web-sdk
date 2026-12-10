/**
 * Commerce GraphQL client — talks to Vio Commerce.
 *
 * Mirrors the iOS SDK's `SdkClient.channel.product` surface, but uses
 * `graphql-request` (lightweight) instead of Apollo. Auth header: `Authorization: <apiKey>`
 * (per-sponsor commerce apiKey, NOT the top-level Vio apiKey).
 *
 * Usage:
 *   const commerce = createCommerceClient({
 *     endpoint: 'https://graph-ql-dev.vio.live',
 *     apiKey: '<sponsor-commerce-apiKey>',  // sponsor's commerce apiKey
 *   })
 *   const products = await commerce.channel.product.getByIds({
 *     product_ids: [408895, 408896],
 *     currency: 'NOK',
 *     image_size: 'large',
 *   })
 */

import { withGatewayFeature } from './gateway-features.js'
import { PRODUCT_FACTS_SELECTION } from '../product-facts.js'
import { rememberChannelProducts } from '../channel-products.js'
import { GraphQLClient } from 'graphql-request'
import { getGlobalCountryCode, getGlobalCurrency, type ImageSize, type Product } from '../types.js'

export interface CommerceClientOptions {
  /** Vio Commerce GraphQL endpoint, e.g. `https://graph-ql-dev.vio.live`. */
  endpoint: string
  /** Per-sponsor commerce apiKey (from bootstrap.primarySponsor.commerce.apiKey). */
  apiKey: string
  /**
   * Whether the products are asked with their lowest price of the last 30
   * days (`lowest_price`, ADR-0046): only for a brand whose price display
   * shows it. Asked at each request; absent = never.
   */
  wantLowestPrice?: () => boolean
  /**
   * Where `getByIds` may answer from before asking the API (the surface's CDN
   * snapshot, see `Vio.commerceFor`): the products, `null` when it cannot
   * answer for all of them, or a promise of either while it is still loading.
   */
  productSource?: ProductSource
}

/** What `getByIds` asked, resolved (the page's currency and country filled in). */
export interface ProductSourceQuery {
  productIds: number[]
  currency: string
  shippingCountryCode: string
  imageSize: string
  useCache: boolean
}

export type ProductSource = (query: ProductSourceQuery) => Product[] | null | Promise<Product[] | null>

/** `sizes { … }` of an image, at `indent` — or nothing, for a gateway that does not know it. */
const imageSizesSelection = (indent: string): string =>
  `${indent}sizes {\n${indent}  thumbnail_webp\n${indent}  medium_webp\n${indent}  large_webp\n${indent}}\n`

/**
 * The products of a channel by id. `withImageSizes`: also the WebP size
 * variants of every image (`Image.sizes`, `imageSources`). A gateway without
 * the field refuses the whole query, so it is the `image_sizes` gateway
 * feature: asked with it, and once more without it if the gateway says it
 * does not know `sizes` (`withGatewayFeature`). `withFacts` (by default):
 * the product's reviews and specs from its shop, the same way
 * (`product_reviews_specs`, core/product-facts.ts).
 */
const productsByIdsQuery = (withImageSizes: boolean, withLowestPrice = false, withFacts = true): string => {
  const sizes = (indent: string) => (withImageSizes ? imageSizesSelection(indent) : '')
  return /* GraphQL */ `
  query GetProductsByIds(
    $currency: String
    $imageSize: ImageSize
    $productIds: [Int!]
    $useCache: Boolean!
    $shippingCountryCode: String
  ) {
    Channel {
      GetProductsByIds(
        currency: $currency
        image_size: $imageSize
        product_ids: $productIds
        useCache: $useCache
        shipping_country_code: $shippingCountryCode
      ) {
        id
        brand
        title
        description
        tags
        sku
        quantity${withLowestPrice ? '\n        lowest_price' : ''}${withFacts ? `\n${PRODUCT_FACTS_SELECTION('        ')}` : ''}
        price {
          amount
          currency_code
          compare_at
          amount_incl_taxes
          compare_at_incl_taxes
          tax_amount
          tax_rate
        }
        variants {
          id
          barcode
          quantity
          sku
          title
          price {
            amount
            currency_code
            compare_at
            amount_incl_taxes
            compare_at_incl_taxes
            tax_amount
            tax_rate
          }
          images {
            id
            url
            width
            height
            order
${sizes('            ')}          }
        }
        barcode
        options {
          id
          name
          order
          values
        }
        categories {
          id
          name
        }
        images {
          id
          url
          width
          height
          order
${sizes('          ')}        }
      }
    }
  }
`
}

/** What the SDK asks first: the image sizes, and the reviews and specs. */
export const GET_PRODUCTS_BY_IDS = productsByIdsQuery(true)
/** What a gateway that predates `Image.sizes` gets in the end (it predates the reviews and specs too): as before them. */
export const GET_PRODUCTS_BY_IDS_LEGACY = productsByIdsQuery(false, false, false)
/** With the lowest price of the last 30 days (ADR-0046) — for a brand whose price display shows it. */
export const GET_PRODUCTS_BY_IDS_WITH_LOWEST_PRICE = productsByIdsQuery(true, true)

/** The products query for what is asked of it. `facts` (reviews and specs) unless it says `false`. */
export function productsQueryWith(fields: { imageSizes?: boolean; lowestPrice?: boolean; facts?: boolean }): string {
  return productsByIdsQuery(!!fields.imageSizes, !!fields.lowestPrice, fields.facts !== false)
}

/**
 * Only the seller's Company name of a product (Settings → Company), for the
 * header of the product detail. Apart from GET_PRODUCTS_BY_IDS on purpose:
 * `supplier_company` is new (2026-10-08), and an API without it fails the
 * whole query — here that costs the header its name, there it would cost
 * the product.
 */
const GET_PRODUCT_SELLER = /* GraphQL */ `
  query GetProductSeller($productIds: [Int!], $useCache: Boolean!) {
    Channel {
      GetProductsByIds(product_ids: $productIds, useCache: $useCache) {
        id
        supplier_company
      }
    }
  }
`

/**
 * A product's shipping rates (`product_shipping`) for the page's market — the
 * same rates the backend cart offers for its line. Apart from
 * GET_PRODUCTS_BY_IDS like the seller: a failure here costs the detail its
 * «Frakt fra» line, never the product.
 */
export const GET_PRODUCT_SHIPPING = /* GraphQL */ `
  query GetProductShipping(
    $productIds: [Int!]
    $useCache: Boolean!
    $currency: String
    $shippingCountryCode: String
  ) {
    Channel {
      GetProductsByIds(
        product_ids: $productIds
        useCache: $useCache
        currency: $currency
        shipping_country_code: $shippingCountryCode
      ) {
        id
        product_shipping {
          id
          name
          description
          default
          shipping_country {
            country
            price {
              amount
              amount_incl_taxes
              currency_code
            }
          }
        }
      }
    }
  }
`

/** The same, with the carrier logo of each rate (a gateway without `logo_url` refuses it: see getShippingRates). */
export const GET_PRODUCT_SHIPPING_WITH_LOGO = /* GraphQL */ `
  query GetProductShippingWithLogo(
    $productIds: [Int!]
    $useCache: Boolean!
    $currency: String
    $shippingCountryCode: String
  ) {
    Channel {
      GetProductsByIds(
        product_ids: $productIds
        useCache: $useCache
        currency: $currency
        shipping_country_code: $shippingCountryCode
      ) {
        id
        product_shipping {
          id
          name
          description
          logo_url
          default
          shipping_country {
            country
            price {
              amount
              amount_incl_taxes
              currency_code
            }
          }
        }
      }
    }
  }
`

/** One shipping rate of a product for a country, tax included. */
export interface ProductShippingRate {
  id: string
  name: string
  /** Major units, tax included when the backend says it. */
  price: number
  currency: string
  default: boolean
  /** What the brand wrote for the rate — in practice its delivery time («Leveringstid 1-5 dager»); '' when none. */
  description: string
  /** The carrier's logo for the rate (https), '' when none. */
  logoUrl: string
}

/**
 * Whether the gateway knows `ProductShipping.logo_url` (2026-10-28): unknown
 * until the first answer, `false` after a gateway refused the field — then
 * the rates are asked without it for the rest of the page, so an SDK newer
 * than its gateway never loses the rates over a logo.
 */
let gatewayHasShippingLogo: boolean | undefined
/** Tests only. */
export function resetShippingLogoSupport(): void {
  gatewayHasShippingLogo = undefined
}

export interface GetProductsByIdsOptions {
  product_ids: number[]
  currency?: string | null
  image_size?: ImageSize | null
  useCache?: boolean
  shipping_country_code?: string | null
}

/**
 * How long `getByIds` waits for a source that is still loading (the CDN
 * snapshot) before it also asks the API. The snapshot usually lands within a
 * few hundred ms of the SDK starting; asking the API at once meant one wasted
 * GraphQL request per block of an article (Boots, 2026-11-27: 18 of them, all
 * answered by the snapshot first). After the wait both run, as before.
 */
export const SOURCE_GRACE_MS = 350
/** The most ids one joined request asks for; more are split. */
export const JOINED_REQUEST_MAX_IDS = 50

type ProductVariables = {
  productIds: number[]
  currency: string
  imageSize: string
  useCache: boolean
  shippingCountryCode: string
}

interface JoinedCall {
  ids: number[]
  resolve: (products: Product[]) => void
  reject: (error: unknown) => void
}

class ChannelProduct {
  /** `getByIds` calls of the same turn waiting to go out as one request, by what they ask besides the ids. */
  private readonly joining = new Map<string, { variables: ProductVariables; calls: JoinedCall[] }>()

  constructor(
    private readonly client: GraphQLClient,
    private readonly source?: ProductSource,
    /** The channel's commerce key: what it loads is remembered under it (channel-products.ts). */
    private readonly commerceKey?: string,
    /** Whether to ask `lowest_price` (ADR-0046). */
    private readonly wantLowestPrice?: () => boolean,
  ) {}

  /**
   * Fetch a batch of products by their numeric ids.
   * Returns an empty array if no ids are provided.
   */
  async getByIds(options: GetProductsByIdsOptions): Promise<Product[]> {
    const products = await this.getByIdsNow(options)
    if (this.commerceKey) rememberChannelProducts(this.commerceKey, products)
    return products
  }

  private async getByIdsNow(options: GetProductsByIdsOptions): Promise<Product[]> {
    if (!options.product_ids || options.product_ids.length === 0) return []

    const variables = {
      productIds: options.product_ids,
      // Page-level currency/country defaults (multi-market support).
      currency: options.currency ?? getGlobalCurrency(),
      imageSize: options.image_size ?? 'large',
      useCache: options.useCache ?? true,
      shippingCountryCode: options.shipping_country_code ?? getGlobalCountryCode(),
    }

    const ask = () => this.askApi(variables)

    let fromSource: Product[] | null | Promise<Product[] | null> = null
    try {
      fromSource =
        this.source?.({
          productIds: options.product_ids,
          currency: variables.currency,
          shippingCountryCode: variables.shippingCountryCode,
          imageSize: variables.imageSize,
          useCache: variables.useCache,
        }) ?? null
    } catch {
      fromSource = null
    }
    if (Array.isArray(fromSource)) return fromSource
    if (fromSource && typeof (fromSource as Promise<unknown>).then === 'function') {
      return afterGrace(fromSource as Promise<Product[] | null>, ask)
    }
    return ask()
  }

  /**
   * Ask the API for the products — joined with the other `getByIds` of the
   * same turn that ask the same thing for other ids (an article asks once per
   * block): one request for all of them, and each caller gets its own
   * products, in the order it asked. A call on its own goes out exactly as
   * before and gets the API's answer untouched.
   */
  private askApi(variables: ProductVariables): Promise<Product[]> {
    const key = JSON.stringify([variables.currency, variables.imageSize, variables.useCache, variables.shippingCountryCode])
    return new Promise<Product[]>((resolve, reject) => {
      let group = this.joining.get(key)
      if (!group) {
        group = { variables, calls: [] }
        this.joining.set(key, group)
        setTimeout(() => this.sendJoined(key), 0)
      }
      group.calls.push({ ids: variables.productIds, resolve, reject })
    })
  }

  private request(variables: ProductVariables): Promise<Product[]> {
    let lowest = false
    try {
      lowest = this.wantLowestPrice?.() === true
    } catch {
      lowest = false
    }
    const ask = (facts: boolean, lowestPrice: boolean) =>
      withGatewayFeature('image_sizes', (imageSizes) =>
        this.client.request<{ Channel: { GetProductsByIds: Product[] } }>(productsQueryWith({ imageSizes, lowestPrice, facts }), variables),
      )
    // Reviews and specs (product_reviews_specs) for every product; the lowest price only for a brand that shows it.
    return withGatewayFeature('product_reviews_specs', (facts) =>
      lowest ? withGatewayFeature('product_lowest_price', (lowestPrice) => ask(facts, lowestPrice)) : ask(facts, false),
    ).then((data) => data.Channel?.GetProductsByIds ?? [])
  }

  private sendJoined(key: string): void {
    const group = this.joining.get(key)
    this.joining.delete(key)
    if (!group || group.calls.length === 0) return
    if (group.calls.length === 1) {
      const only = group.calls[0]!
      this.request(group.variables).then(only.resolve, only.reject)
      return
    }
    const ids = Array.from(new Set(group.calls.flatMap((c) => c.ids)))
    const chunks: number[][] = []
    for (let i = 0; i < ids.length; i += JOINED_REQUEST_MAX_IDS) chunks.push(ids.slice(i, i + JOINED_REQUEST_MAX_IDS))
    const found = new Map<number, Product>()
    const failed = new Map<number, unknown>()
    void Promise.all(
      chunks.map((chunk) =>
        this.request({ ...group.variables, productIds: chunk }).then(
          (products) => {
            for (const p of products) if (p && !found.has(Number(p.id))) found.set(Number(p.id), p)
          },
          (error) => {
            for (const id of chunk) failed.set(id, error)
          },
        ),
      ),
    ).then(() => {
      for (const call of group.calls) {
        const broken = call.ids.find((id) => failed.has(id))
        if (broken !== undefined) call.reject(failed.get(broken))
        else call.resolve(call.ids.map((id) => found.get(id)).filter((p): p is Product => !!p))
      }
    })
  }

  /**
   * The seller's Company name for one product, or null (none set, or an API
   * that does not have the field yet). Never throws.
   *
   * Never from the cache, on purpose: graphql caches product answers by
   * path whatever fields the query asked, so this narrow query, written to
   * the cache, would hand the next full product query a product with no
   * price and no images. `useCache: false` neither reads nor writes it.
   */
  async getSellerCompany(productId: number): Promise<string | null> {
    try {
      const data = await this.client.request<{
        Channel: { GetProductsByIds: Array<{ id: number; supplier_company?: string | null }> }
      }>(GET_PRODUCT_SELLER, { productIds: [productId], useCache: false })
      const name = String(data.Channel?.GetProductsByIds?.[0]?.supplier_company ?? '').trim()
      return name || null
    } catch {
      return null
    }
  }

  /**
   * The product's shipping rates for the page's market (or `country`),
   * cheapest first; `[]` when it has none there, `null` when they could not
   * be read. Never throws. Never from the gateway's cache, for the reason
   * given at getSellerCompany — but from the surface's CDN snapshot when it
   * has the product for this market (`shippingFromSource`): one query per
   * card was the heaviest thing left on an article's load (Boots, 2026-11-25).
   */
  async getShippingRates(
    productId: number,
    options: { currency?: string | null; country?: string | null } = {},
  ): Promise<ProductShippingRate[] | null> {
    const country = options.country || getGlobalCountryCode()
    const variables = {
      productIds: [productId],
      useCache: false,
      currency: options.currency ?? getGlobalCurrency(),
      shippingCountryCode: country,
    }
    const fromSource = this.shippingFromSource(productId, variables.currency, country)
    if (fromSource) return fromSource
    type Answer = { Channel: { GetProductsByIds: Array<{ id: number; product_shipping?: unknown }> } }
    try {
      let data: Answer
      if (gatewayHasShippingLogo === false) {
        data = await this.client.request<Answer>(GET_PRODUCT_SHIPPING, variables)
      } else {
        try {
          data = await this.client.request<Answer>(GET_PRODUCT_SHIPPING_WITH_LOGO, variables)
          gatewayHasShippingLogo = true
        } catch (err) {
          if (!/logo_url/.test(String((err as Error)?.message ?? ''))) throw err
          gatewayHasShippingLogo = false
          data = await this.client.request<Answer>(GET_PRODUCT_SHIPPING, variables)
        }
      }
      const product = data.Channel?.GetProductsByIds?.[0]
      if (!product) return null
      return shippingRatesFor(product.product_shipping, country)
    } catch {
      return null
    }
  }

  /**
   * The rates of several products at once — a reel's cards. What the
   * surface's CDN snapshot has is read from it; the rest is asked in ONE
   * request, never one per product. Each product: its rates for the page's
   * market (or `country`), cheapest first; `[]` when it has none there;
   * `null` when they could not be read. Never throws.
   */
  async getShippingRatesByIds(
    productIds: number[],
    options: { currency?: string | null; country?: string | null } = {},
  ): Promise<Map<number, ProductShippingRate[] | null>> {
    const country = options.country || getGlobalCountryCode()
    const currency = options.currency ?? getGlobalCurrency()
    const out = new Map<number, ProductShippingRate[] | null>()
    const ask: number[] = []
    for (const id of new Set(productIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))) {
      const fromSource = this.shippingFromSource(id, currency, country)
      out.set(id, fromSource)
      if (!fromSource) ask.push(id)
    }
    if (!ask.length) return out
    type Answer = { Channel: { GetProductsByIds: Array<{ id: number; product_shipping?: unknown }> } }
    try {
      // Without the carriers' logos: nothing here shows them.
      const data = await this.client.request<Answer>(GET_PRODUCT_SHIPPING, {
        productIds: ask,
        useCache: false,
        currency,
        shippingCountryCode: country,
      })
      for (const product of data.Channel?.GetProductsByIds ?? []) {
        const id = Number(product?.id)
        if (ask.includes(id)) out.set(id, shippingRatesFor(product.product_shipping, country))
      }
    } catch {
      /* the ones asked for stay unknown */
    }
    return out
  }

  /**
   * A product's rates from the source `getByIds` reads first (the CDN
   * snapshot), when it answers at once for this market and its copy of the
   * product carries `product_shipping` (campaigns writes it since
   * 2026-11-25). Anything else — still loading, another market, an older
   * snapshot without the rates — is `null`: the API answers, as before.
   */
  private shippingFromSource(productId: number, currency: string, country: string): ProductShippingRate[] | null {
    try {
      const answer = this.source?.({
        productIds: [productId],
        currency,
        shippingCountryCode: country,
        imageSize: 'large',
        useCache: true,
      })
      if (!Array.isArray(answer)) return null
      const product = answer[0] as { product_shipping?: unknown } | undefined
      if (!product || !Array.isArray(product.product_shipping)) return null
      return shippingRatesFor(product.product_shipping, country)
    } catch {
      return null
    }
  }
}

/**
 * Descriptions Commerce writes on a rate by itself, which say nothing about
 * delivery: products' `shipping.service.ts` defaults ('By Outshifter', QA's
 * 'Default Shipping Method'). Compared trimmed, case-insensitively.
 */
export const FILLER_SHIPPING_DESCRIPTIONS: readonly string[] = Object.freeze(['by outshifter', 'default shipping method'])

/**
 * A rate's description as a shopper should read it — in practice its
 * delivery time — trimmed; '' when there is none or it is filler: one of
 * `FILLER_SHIPPING_DESCRIPTIONS`, or a repeat of any of `repeats` (the rate's
 * own name — dashboard-created rates copied it —, the product's title or the
 * seller's name — products writes those on imports). Case-insensitive.
 */
export function shippingDescriptionOf(value: unknown, repeats: ReadonlyArray<unknown> = []): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return ''
  const key = text.toLowerCase()
  if (FILLER_SHIPPING_DESCRIPTIONS.includes(key)) return ''
  for (const r of repeats) {
    if (typeof r === 'string' && r.trim() && r.trim().toLowerCase() === key) return ''
  }
  return text
}

/**
 * The rates of a product for one country, cheapest first: `null` when they
 * could not be read (unknown), `[]` when the product has none there.
 */
export function shippingRatesFor(
  productShipping: unknown,
  country: string,
): ProductShippingRate[] {
  if (!Array.isArray(productShipping)) return []
  const want = String(country || '').trim().toUpperCase()
  const out: ProductShippingRate[] = []
  for (const s of productShipping as Array<Record<string, any>>) {
    const countries = Array.isArray(s?.shipping_country) ? s.shipping_country : []
    const row = countries.find((c: { country?: string }) => String(c?.country ?? '').trim().toUpperCase() === want)
    const price = row?.price
    const amount = typeof price?.amount_incl_taxes === 'number' ? price.amount_incl_taxes : price?.amount
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) continue
    const name = String(s.name ?? '')
    const description = shippingDescriptionOf(s.description, [name])
    out.push({
      id: String(s.id ?? ''),
      name,
      price: amount,
      currency: String(price?.currency_code ?? ''),
      default: s.default === true,
      description,
      logoUrl: httpsUrlOrEmpty(s.logo_url ?? s.logoUrl),
    })
  }
  return out.sort((a, b) => a.price - b.price)
}

/**
 * A source still loading gets `graceMs` to answer on its own: its products
 * are returned without asking the API; if it says it cannot answer, the API
 * is asked at once. After the wait the API is asked too and the first of the
 * two answers (`firstOf`).
 */
function afterGrace(
  source: Promise<Product[] | null>,
  ask: () => Promise<Product[]>,
  graceMs = SOURCE_GRACE_MS,
): Promise<Product[]> {
  return new Promise((resolve, reject) => {
    let decided = false
    const timer = setTimeout(() => {
      if (decided) return
      decided = true
      firstOf(source, ask()).then(resolve, reject)
    }, graceMs)
    const fromApi = () => {
      if (decided) return
      decided = true
      clearTimeout(timer)
      ask().then(resolve, reject)
    }
    source.then((value) => {
      if (decided) return
      if (!Array.isArray(value)) return fromApi()
      decided = true
      clearTimeout(timer)
      resolve(value)
    }, fromApi)
  })
}

/**
 * The source's products when they come before the API's answer; the API's
 * otherwise (and the source's if the API then fails).
 */
function firstOf(source: Promise<Product[] | null>, api: Promise<Product[]>): Promise<Product[]> {
  return new Promise((resolve, reject) => {
    let done = false
    let sourceDone = false
    let sourceValue: Product[] | null = null
    let apiFailed = false
    let apiError: unknown = null
    source.then(
      (value) => {
        sourceDone = true
        sourceValue = Array.isArray(value) ? value : null
        if (done) return
        if (sourceValue) {
          done = true
          resolve(sourceValue)
        } else if (apiFailed) {
          done = true
          reject(apiError)
        }
      },
      () => {
        sourceDone = true
        if (!done && apiFailed) {
          done = true
          reject(apiError)
        }
      },
    )
    api.then(
      (value) => {
        if (done) return
        done = true
        resolve(value)
      },
      (error) => {
        apiFailed = true
        apiError = error
        if (done) return
        if (sourceDone) {
          done = true
          if (sourceValue) resolve(sourceValue)
          else reject(error)
        }
      },
    )
  })
}

class Channel {
  readonly product: ChannelProduct

  constructor(client: GraphQLClient, source?: ProductSource, commerceKey?: string, wantLowestPrice?: () => boolean) {
    this.product = new ChannelProduct(client, source, commerceKey, wantLowestPrice)
  }
}

/** CommerceClient — namespaced facade, mirrors the iOS SdkClient. */
export class CommerceClient {
  readonly channel: Channel
  /** Underlying graphql-request client (escape hatch for custom queries). */
  readonly raw: GraphQLClient

  constructor(options: CommerceClientOptions) {
    if (!options.endpoint) throw new Error('[VioCommerce] endpoint is required')
    if (!options.apiKey) throw new Error('[VioCommerce] apiKey is required')

    this.raw = new GraphQLClient(options.endpoint, {
      headers: { Authorization: options.apiKey },
    })
    this.channel = new Channel(this.raw, options.productSource, options.apiKey, options.wantLowestPrice)
  }
}

export function createCommerceClient(options: CommerceClientOptions): CommerceClient {
  return new CommerceClient(options)
}

/** An https URL as given, or '' (http, javascript: and anything else are dropped). */
function httpsUrlOrEmpty(value: unknown): string {
  if (typeof value !== 'string') return ''
  const url = value.trim()
  return /^https:\/\/[^\s]+$/i.test(url) ? url : ''
}
