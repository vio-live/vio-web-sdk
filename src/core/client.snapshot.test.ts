// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { createHash } from 'node:crypto'

/**
 * The CDN snapshot in the client: the bootstrap and `getByIds` answer from it
 * when it is there first, and the API's bootstrap still replaces it in place.
 */
const state = vi.hoisted(() => ({
  bootstraps: [] as Array<{ resolve: (v: unknown) => void; reject: (e: unknown) => void }>,
  graphql: [] as Array<{ query: string; variables: Record<string, unknown>; resolve: (v: unknown) => void }>,
}))

vi.mock('./api/vio.js', () => ({
  VioApiError: class extends Error {},
  createVioApi: () => ({
    bootstrap: () => new Promise((resolve, reject) => state.bootstraps.push({ resolve, reject })),
    surface: () => new Promise(() => {}),
  }),
}))

vi.mock('graphql-request', () => ({
  GraphQLClient: class {
    request(query: string, variables: Record<string, unknown>) {
      return new Promise((resolve) => state.graphql.push({ query, variables, resolve }))
    }
  },
}))

let Vio: typeof import('./client.js').Vio
let resetSnapshots: () => void

beforeAll(async () => {
  delete (globalThis as { __VIO_FACADE__?: unknown }).__VIO_FACADE__
  ;({ Vio } = await import('./client.js'))
  ;({ resetSnapshots } = await import('./snapshot.js'))
})

let n = 0
let key = ''
let hash = ''

beforeEach(() => {
  state.bootstraps.length = 0
  state.graphql.length = 0
  resetSnapshots()
  document.head.innerHTML = ''
  delete (window as { __vioSnapshots?: unknown }).__vioSnapshots
  key = `surface-key-${++n}`
  hash = createHash('sha256').update(key).digest('hex').slice(0, 32)
})

const sponsorBlock = (channelKey: string, channelId: number) => ({
  id: 10,
  name: 'Boots',
  commerce: { apiKey: channelKey, channelId },
})

function snapshotDoc(channelKey = 'snap-channel-key') {
  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    market: { currency: 'NOK', shippingCountryCode: 'NO' },
    config: { primarySponsor: sponsorBlock(channelKey, 487), campaigns: [] },
    catalogs: [{ campaignId: 8, sponsorId: 10, channelId: '487', productIds: [421638, 421579] }],
    products: [
      {
        id: 421638,
        title: 'Skin Sip',
        sku: '767390',
        price: { amount: 183.92, currency_code: 'NOK' },
        product_shipping: [
          {
            id: 'ship-1',
            name: 'Levering velges i kassen',
            description: 'Leveringsalternativer og pris velges i kassen',
            logo_url: null,
            default: true,
            shipping_country: [{ country: 'NO', price: { amount: 0.8, amount_incl_taxes: 1, currency_code: 'NOK' } }],
          },
        ],
      },
      // A product written before campaigns added the rates: the API answers for them.
      { id: 421579, title: 'Julekalender', sku: '767377', price: { amount: 1749.5, currency_code: 'NOK' } },
    ],
  }
}

/** What the published script does once it has run. */
function publish(platform = 'web', doc: unknown = snapshotDoc()) {
  const name = `${hash}.${platform}`
  ;(window as { __vioSnapshots?: Record<string, unknown> }).__vioSnapshots = { [name]: doc }
  window.dispatchEvent(new CustomEvent('vio:snapshot', { detail: name }))
}

const script = () => document.head.querySelector('script[src*="/snapshots/"]') as HTMLScriptElement | null

describe('Vio + CDN snapshot', () => {
  it('init starts the snapshot of its key and platform, and opens the connections', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    expect(script()!.src).toBe(`https://container.vio.live/reachu-uploads-production/snapshots/${hash}.web.js`)
    const preconnects = Array.from(document.head.querySelectorAll('link[rel="preconnect"]')).map((l) => (l as HTMLLinkElement).href)
    expect(preconnects).toEqual(
      expect.arrayContaining(['https://api.vio.live/', 'https://graph-ql.vio.live/', 'https://container.vio.live/']),
    )
  })

  it('a reel about to show its first frame goes first: the snapshot starts when it lets go, and the products come from the API meanwhile', async () => {
    const { holdConnection } = await import('./connection.js')
    const release = holdConnection()
    try {
      Vio.init({ apiKey: key, environment: 'production' })
      await new Promise((r) => setTimeout(r, 20))
      expect(script()).toBeNull()
      // Nothing waits for a snapshot that has not started: the bootstrap asks the API.
      void Vio.bootstrap().catch(() => undefined)
      await vi.waitFor(() => expect(state.bootstraps).toHaveLength(1))
    } finally {
      release()
    }
    await vi.waitFor(() => expect(script()).not.toBeNull())
    expect(script()!.src).toBe(`https://container.vio.live/reachu-uploads-production/snapshots/${hash}.web.js`)
  })

  it('a <vio-reel> in the page before its code is registered keeps its place for a moment', async () => {
    document.body.innerHTML = '<vio-reel experience-id="7"></vio-reel>'
    try {
      Vio.init({ apiKey: key, environment: 'production' })
      await new Promise((r) => setTimeout(r, 20))
      expect(script()).toBeNull()
      // …and no longer than that: the snapshot comes even if the reel never mounts.
      await vi.waitFor(() => expect(script()).not.toBeNull(), { timeout: 3000 })
    } finally {
      document.body.innerHTML = ''
    }
  })

  it('snapshot: false reads nothing from the CDN', async () => {
    Vio.init({ apiKey: key, environment: 'production', snapshot: false })
    await new Promise((r) => setTimeout(r, 20))
    expect(script()).toBeNull()
  })

  it('the bootstrap answers from the snapshot when it comes first; the API then replaces it', async () => {
    Vio.init({ apiKey: key, environment: 'production', platform: 'vev' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    const pending = Vio.bootstrap()
    publish('vev')
    const res = await pending
    expect(res.primarySponsor?.commerce?.apiKey).toBe('snap-channel-key')
    expect(state.bootstraps).toHaveLength(1) // the API was asked all the same
    const fresh = { primarySponsor: sponsorBlock('api-channel-key', 487), campaigns: [] }
    state.bootstraps[0]!.resolve(fresh)
    await vi.waitFor(() => expect(Vio.bootstrapCache).toBe(fresh))
  })

  it('the API answering first wins, and a late snapshot does not replace it', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    const pending = Vio.bootstrap()
    await vi.waitFor(() => expect(state.bootstraps).toHaveLength(1))
    const fromApi = { primarySponsor: sponsorBlock('api-channel-key', 487), campaigns: [] }
    state.bootstraps[0]!.resolve(fromApi)
    expect(await pending).toBe(fromApi)
    publish('web')
    await new Promise((r) => setTimeout(r, 10))
    expect(Vio.bootstrapCache).toBe(fromApi)
  })

  it('a failing API leaves the snapshot’s bootstrap in place', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    publish('web')
    const res = await Vio.bootstrap()
    expect(res.primarySponsor?.commerce?.apiKey).toBe('snap-channel-key')
    state.bootstraps[0]!.reject(new Error('503'))
    await new Promise((r) => setTimeout(r, 10))
    expect(Vio.bootstrapCache?.primarySponsor?.commerce?.apiKey).toBe('snap-channel-key')
    // and no 5 s backoff: the page has a bootstrap
    await expect(Vio.bootstrap()).resolves.toBeTruthy()
  })

  it('a failing API with no snapshot still rejects as before', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    const pending = Vio.bootstrap()
    script()!.dispatchEvent(new Event('error'))
    await vi.waitFor(() => expect(state.bootstraps).toHaveLength(1))
    state.bootstraps[0]!.reject(new Error('503'))
    await expect(pending).rejects.toThrow('503')
  })

  it('getByIds answers from the snapshot without asking GraphQL', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    publish('web')
    await Vio.bootstrap()
    const products = await Vio.commerceFor(10).channel.product.getByIds({ product_ids: [421579, 421638], currency: 'NOK' })
    expect(products.map((p) => p.id)).toEqual([421579, 421638])
    expect(state.graphql).toHaveLength(0)
  })

  it('getByIds asks GraphQL for what the snapshot cannot answer (useCache: false, an unknown id)', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    publish('web')
    await Vio.bootstrap()
    const commerce = Vio.commerceFor(10)
    const a = commerce.channel.product.getByIds({ product_ids: [421638], useCache: false })
    const b = commerce.channel.product.getByIds({ product_ids: [421638, 1] })
    await vi.waitFor(() => expect(state.graphql).toHaveLength(2))
    for (const call of state.graphql) call.resolve({ Channel: { GetProductsByIds: [{ id: 421638, title: 'live' }] } })
    expect((await a)[0]!.title).toBe('live')
    expect((await b)[0]!.title).toBe('live')
  })

  /** The host sets the bootstrap itself (as Replit does) before the snapshot arrives. */
  const hostBootstrap = () => {
    ;(Vio as unknown as { cachedBootstrap: unknown }).cachedBootstrap = {
      primarySponsor: sponsorBlock('snap-channel-key', 487),
      campaigns: [],
    }
  }

  it('getByIds while the snapshot loads: the snapshot arriving within the wait answers, and GraphQL is never asked', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    hostBootstrap()
    const commerce = Vio.commerceFor(10)
    const blocks = [commerce.channel.product.getByIds({ product_ids: [421638] }), commerce.channel.product.getByIds({ product_ids: [421579, 421638] })]
    await new Promise((r) => setTimeout(r, 50))
    expect(state.graphql).toHaveLength(0)
    publish('web')
    const [a, b] = await Promise.all(blocks)
    expect(a!.map((p) => p.id)).toEqual([421638])
    expect(b!.map((p) => p.id)).toEqual([421579, 421638])
    await new Promise((r) => setTimeout(r, 400))
    expect(state.graphql).toHaveLength(0)
  })

  it('getByIds while the snapshot loads: after the wait GraphQL is asked too, and whichever answers first', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    hostBootstrap()
    const fromSnapshot = Vio.commerceFor(10).channel.product.getByIds({ product_ids: [421638] })
    await vi.waitFor(() => expect(state.graphql).toHaveLength(1))
    publish('web')
    expect((await fromSnapshot)[0]!.title).toBe('Skin Sip')
  })

  it('getByIds while the snapshot loads: a snapshot that cannot answer sends the question to GraphQL at once', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    hostBootstrap()
    const pending = Vio.commerceFor(10).channel.product.getByIds({ product_ids: [1] })
    publish('web')
    await vi.waitFor(() => expect(state.graphql).toHaveLength(1), { timeout: 200 })
    state.graphql[0]!.resolve({ Channel: { GetProductsByIds: [{ id: 1, title: 'live' }] } })
    expect((await pending)[0]!.title).toBe('live')
  })

  it('getByIds while the snapshot loads: a snapshot that never comes leaves the API’s answer', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    hostBootstrap()
    const pending = Vio.commerceFor(10).channel.product.getByIds({ product_ids: [421638] })
    await vi.waitFor(() => expect(state.graphql).toHaveLength(1))
    state.graphql[0]!.resolve({ Channel: { GetProductsByIds: [{ id: 421638, title: 'live' }] } })
    expect((await pending)[0]!.title).toBe('live')
  })

  it('getShippingRates answers from the snapshot without asking GraphQL', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    publish('web')
    await Vio.bootstrap()
    const rates = await Vio.commerceFor(10).channel.product.getShippingRates(421638, { currency: 'NOK', country: 'NO' })
    expect(rates).toEqual([
      {
        id: 'ship-1',
        name: 'Levering velges i kassen',
        price: 1,
        currency: 'NOK',
        default: true,
        description: 'Leveringsalternativer og pris velges i kassen',
        logoUrl: '',
      },
    ])
    expect(state.graphql).toHaveLength(0)
  })

  it('getShippingRatesByIds reads what the snapshot has and asks GraphQL once for the rest', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    publish('web')
    await Vio.bootstrap()
    const pending = Vio.commerceFor(10).channel.product.getShippingRatesByIds([421638, 421579], { currency: 'NOK', country: 'NO' })
    await vi.waitFor(() => expect(state.graphql).toHaveLength(1))
    expect(state.graphql[0]!.variables.productIds).toEqual([421579]) // 421638 came from the snapshot
    state.graphql[0]!.resolve({ Channel: { GetProductsByIds: [{ id: 421579, product_shipping: [] }] } })
    const rates = await pending
    expect(rates.get(421638)?.map((r) => r.price)).toEqual([1])
    expect(rates.get(421579)).toEqual([])
  })

  it('getShippingRates asks GraphQL when the snapshot cannot answer (no rates on its product, another market)', async () => {
    Vio.init({ apiKey: key, environment: 'production' })
    await vi.waitFor(() => expect(script()).not.toBeNull())
    publish('web')
    await Vio.bootstrap()
    const product = Vio.commerceFor(10).channel.product
    const old = product.getShippingRates(421579, { currency: 'NOK', country: 'NO' })
    const sweden = product.getShippingRates(421638, { currency: 'SEK', country: 'SE' })
    await vi.waitFor(() => expect(state.graphql).toHaveLength(2))
    expect(state.graphql.map((c) => c.variables.productIds)).toEqual([[421579], [421638]])
    for (const call of state.graphql) call.resolve({ Channel: { GetProductsByIds: [{ id: 1, product_shipping: [] }] } })
    expect(await old).toEqual([])
    expect(await sweden).toEqual([])
  })
})
