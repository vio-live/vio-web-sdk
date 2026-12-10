import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vio } from '../core/client.js'
import { Configuration } from '../core/configuration.js'
import {
  MEDIA_POLL_MAX_MS,
  MEDIA_POLL_MS,
  StudioClient,
  createFetchTransport,
  createSessionTransport,
  uploadToProvider,
  waitForMedia,
  type StudioRequest,
  type StudioTransport,
} from './client.js'
import { StudioError, isExperienceStale, isMediaInUse, isSessionExpired, studioErrorOf, toStudioError } from './errors.js'
import { pageSdk } from './sdk.js'
import type { StudioMedia } from './types.js'

/**
 * The studio's client against fakes: what each operation sends (route,
 * query, body, `If-Match`), how an editor session is renewed, how the
 * service's failures become `StudioError`s, the upload to the provider and
 * the media polling.
 */

const json = (status: number, body: unknown): Response =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const EXPIRED = { message: 'Editor session expired', code: 'EDITOR_SESSION_EXPIRED' }

type Call = { url: string; init: RequestInit & { headers: Record<string, string> } }

/** A fetch that answers from `answer(url, init)` and keeps what it was asked. */
function fakeFetch(answer: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = []
  const fn = vi.fn(async (url: unknown, init?: RequestInit) => {
    const call = { url: String(url), init: (init ?? {}) as Call['init'] }
    calls.push(call)
    return answer(call)
  })
  return { fetch: fn as unknown as typeof fetch, calls }
}

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
  Configuration.reset()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('createSessionTransport — the CMS door', () => {
  it('asks {apiBase}/v2/experiences with the session in X-Editor-Session; JSON in, JSON out', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, [{ id: 1 }]))
    const transport = createSessionTransport({ session: 'vio_es_abc.def', apiBase: 'https://api.test/', fetch })
    const out = await transport.request({ method: 'GET', path: '', query: { campaignId: 12, skip: undefined, none: null } })
    expect(out).toEqual([{ id: 1 }])
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://api.test/v2/experiences?campaignId=12')
    expect(calls[0]!.init.method).toBe('GET')
    expect(calls[0]!.init.headers).toEqual({ Accept: 'application/json', 'X-Editor-Session': 'vio_es_abc.def' })
    expect(calls[0]!.init.body).toBeUndefined()
  })

  it('a write sends its JSON body and the version it is based on as If-Match', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { id: 5, version: 4 }))
    const transport = createSessionTransport({ session: { token: 't' }, apiBase: 'https://api.test', fetch })
    await transport.request({ method: 'PUT', path: '/5/draft', body: { title: 'B' }, ifMatch: 3 })
    expect(calls[0]!.url).toBe('https://api.test/v2/experiences/5/draft')
    expect(calls[0]!.init.headers).toEqual({
      Accept: 'application/json',
      'X-Editor-Session': 't',
      'Content-Type': 'application/json',
      'If-Match': '3',
    })
    expect(calls[0]!.init.body).toBe('{"title":"B"}')
  })

  it('a session function is asked once and its token reused', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, {}))
    const session = vi.fn(async () => ({ token: 'first' }))
    const transport = createSessionTransport({ session, apiBase: 'https://api.test', fetch })
    await Promise.all([transport.request({ method: 'GET', path: '' }), transport.request({ method: 'GET', path: '/1' })])
    await transport.request({ method: 'GET', path: '/2' })
    expect(session).toHaveBeenCalledTimes(1)
    expect(calls.map((c) => c.init.headers['X-Editor-Session'])).toEqual(['first', 'first', 'first'])
  })

  it('an expired session is asked for again and the request repeated once', async () => {
    const tokens = ['old', 'new']
    const session = vi.fn(async () => tokens.shift()!)
    const { fetch, calls } = fakeFetch((call) => (call.init.headers['X-Editor-Session'] === 'old' ? json(401, EXPIRED) : json(200, { ok: true })))
    const transport = createSessionTransport({ session, apiBase: 'https://api.test', fetch })
    expect(await transport.request({ method: 'POST', path: '/5/publish', ifMatch: '3' })).toEqual({ ok: true })
    expect(session).toHaveBeenCalledTimes(2)
    expect(calls.map((c) => [c.init.headers['X-Editor-Session'], c.init.headers['If-Match']])).toEqual([
      ['old', '3'],
      ['new', '3'],
    ])
    // The new session stays for what comes after.
    await transport.request({ method: 'GET', path: '' })
    expect(session).toHaveBeenCalledTimes(2)
    expect(calls[2]!.init.headers['X-Editor-Session']).toBe('new')
  })

  it('requests that find the session expired at the same time share ONE renewal', async () => {
    let n = 0
    const session = vi.fn(async () => `token-${++n}`)
    const { fetch, calls } = fakeFetch((call) => (call.init.headers['X-Editor-Session'] === 'token-1' ? json(401, EXPIRED) : json(200, { ok: true })))
    const transport = createSessionTransport({ session, apiBase: 'https://api.test', fetch })
    const results = await Promise.all([1, 2, 3].map((i) => transport.request({ method: 'GET', path: `/${i}` })))
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }])
    // Once to start, once to renew — not once per failed request.
    expect(session).toHaveBeenCalledTimes(2)
    expect(calls.filter((c) => c.init.headers['X-Editor-Session'] === 'token-2')).toHaveLength(3)
  })

  it('renews once per request: a session that is expired again right away reaches the editor', async () => {
    const session = vi.fn(async () => 'always-expired')
    const { fetch, calls } = fakeFetch(() => json(401, EXPIRED))
    const transport = createSessionTransport({ session, apiBase: 'https://api.test', fetch })
    const error = await transport.request({ method: 'GET', path: '' }).catch((e) => e)
    expect(error).toBeInstanceOf(StudioError)
    expect(isSessionExpired(error)).toBe(true)
    expect(calls).toHaveLength(2)
    expect(session).toHaveBeenCalledTimes(2)
  })

  it('a plain token cannot be renewed, and an invalid session is never retried', async () => {
    const expired = fakeFetch(() => json(401, EXPIRED))
    const plain = createSessionTransport({ session: 'a-token', apiBase: 'https://api.test', fetch: expired.fetch })
    expect(isSessionExpired(await plain.request({ method: 'GET', path: '' }).catch((e) => e))).toBe(true)
    expect(expired.calls).toHaveLength(1)

    const invalid = fakeFetch(() => json(401, { message: 'Invalid editor session', code: 'EDITOR_SESSION_INVALID' }))
    const session = vi.fn(async () => 'x')
    const transport = createSessionTransport({ session, apiBase: 'https://api.test', fetch: invalid.fetch })
    const error = (await transport.request({ method: 'GET', path: '' }).catch((e) => e)) as StudioError
    expect(error).toMatchObject({ status: 401, code: 'EDITOR_SESSION_INVALID', message: 'Invalid editor session' })
    expect(invalid.calls).toHaveLength(1)
    expect(session).toHaveBeenCalledTimes(1)
  })

  it('a session function that fails is asked again by the next request; an empty answer is no session', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, {}))
    const session = vi.fn().mockRejectedValueOnce(new Error('my server is down')).mockResolvedValueOnce({ token: 'ok' })
    const transport = createSessionTransport({ session, apiBase: 'https://api.test', fetch })
    await expect(transport.request({ method: 'GET', path: '' })).rejects.toThrow('my server is down')
    expect(calls).toHaveLength(0)
    await transport.request({ method: 'GET', path: '' })
    expect(calls[0]!.init.headers['X-Editor-Session']).toBe('ok')

    const empty = createSessionTransport({ session: async () => ({ token: '' }), apiBase: 'https://api.test', fetch })
    await expect(empty.request({ method: 'GET', path: '' })).rejects.toMatchObject({ status: 401, code: 'EDITOR_SESSION_INVALID' })
  })

  it('the API base defaults to the one Vio.init() resolved from the environment; `environment` and `apiBase` win in that order', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, []))
    const bare = createSessionTransport({ session: 't', fetch })
    // No Vio on the page and no base given: it says so instead of guessing an environment.
    expect(pageSdk()).toBeNull()
    await expect(bare.request({ method: 'GET', path: '' })).rejects.toMatchObject({ code: 'NO_API_BASE' })
    expect(calls).toHaveLength(0)

    Vio.init({ apiKey: 'surface-public-key', environment: 'production' })
    expect(pageSdk()).toEqual({ apiBase: Vio.config.apiBase })
    await bare.request({ method: 'GET', path: '' })
    expect(calls[0]!.url).toBe('https://api.vio.live/v2/experiences')

    await createSessionTransport({ session: 't', environment: 'testing', fetch }).request({ method: 'GET', path: '' })
    expect(calls[1]!.url).toBe('https://api-staging.vio.live/v2/experiences')
    await createSessionTransport({ session: 't', environment: 'testing', apiBase: 'https://proxy.test', fetch }).request({ method: 'GET', path: '' })
    expect(calls[2]!.url).toBe('https://proxy.test/v2/experiences')
  })

  it('a failure carries the status, the code and the details of the service; no answer at all is status 0', async () => {
    const stale = fakeFetch(() =>
      json(409, { message: 'The experience changed since you read it; reload and retry', code: 'EXPERIENCE_STALE', details: { version: 4 } }),
    )
    const error = (await createSessionTransport({ session: 't', apiBase: 'https://api.test', fetch: stale.fetch })
      .request({ method: 'PUT', path: '/5/draft', body: {}, ifMatch: 3 })
      .catch((e) => e)) as StudioError
    expect(error).toBeInstanceOf(StudioError)
    expect(error).toMatchObject({ status: 409, code: 'EXPERIENCE_STALE', details: { version: 4 } })
    expect(error.message).toBe('The experience changed since you read it; reload and retry')
    expect(isExperienceStale(error)).toBe(true)

    const down = createSessionTransport({
      session: 't',
      apiBase: 'https://api.test',
      fetch: (async () => {
        throw new TypeError('Failed to fetch')
      }) as unknown as typeof fetch,
    })
    await expect(down.request({ method: 'GET', path: '' })).rejects.toMatchObject({ status: 0, code: 'NETWORK', message: 'Failed to fetch' })

    // A 5xx without a JSON body still is an error with its status.
    const html = createFetchTransport({ root: 'https://api.test/v2/experiences', fetch: (async () => new Response('<html>', { status: 502 })) as unknown as typeof fetch })
    await expect(html.request({ method: 'GET', path: '' })).rejects.toMatchObject({ status: 502, code: null, message: 'Request failed (502)' })
  })
})

describe('createFetchTransport — any door (the dashboard builds its own on it)', () => {
  it('takes the root and the auth headers, each as a value or a function asked on every request', async () => {
    const { fetch, calls } = fakeFetch(() => json(200, { ok: true }))
    let token = 'firebase-1'
    const transport = createFetchTransport({ root: () => 'https://dash.test/api/experiences/', headers: async () => ({ Authorization: `Bearer ${token}` }), fetch })
    await transport.request({ method: 'GET', path: '/5', query: { preview: 'draft' } })
    token = 'firebase-2'
    await transport.request({ method: 'DELETE', path: '/5/media/9' })
    expect(calls.map((c) => [c.init.method, c.url, c.init.headers.Authorization])).toEqual([
      ['GET', 'https://dash.test/api/experiences/5?preview=draft', 'Bearer firebase-1'],
      ['DELETE', 'https://dash.test/api/experiences/5/media/9', 'Bearer firebase-2'],
    ])
  })

  it('an empty answer (a delete) is null, not an error', async () => {
    const { fetch } = fakeFetch(() => new Response(null, { status: 204 }))
    expect(await createFetchTransport({ root: 'https://x', fetch }).request({ method: 'DELETE', path: '/1' })).toBeNull()
  })
})

describe('errors', () => {
  it('toStudioError reads a host transport’s own error class: status, and code / message / details on it or on its body', () => {
    class ApiError extends Error {
      constructor(
        readonly status: number,
        readonly body: Record<string, unknown>,
      ) {
        super(String(body.message ?? 'Request failed'))
      }
    }
    const foreign = new ApiError(409, { message: 'in use', code: 'MEDIA_IN_USE', details: { mediaId: 9 } })
    expect(toStudioError(foreign)).toMatchObject({ status: 409, code: 'MEDIA_IN_USE', message: 'in use', details: { mediaId: 9 } })
    expect(isMediaInUse(foreign)).toBe(true)
    expect(isExperienceStale(foreign)).toBe(false)
    expect(isExperienceStale(new ApiError(400, { code: 'EXPERIENCE_STALE' }))).toBe(false)
    expect(isExperienceStale(null)).toBe(false)
    expect(toStudioError({ status: 400, code: 'X', message: 'flat' })).toMatchObject({ status: 400, code: 'X', message: 'flat' })
  })

  it('studioErrorOf gives the plain fields the events carry', () => {
    const e = new StudioError(400, { message: 'Products not in the sponsor catalog: 1, 2', code: 'PRODUCT_NOT_IN_SPONSOR_CATALOG', details: { productIds: [1, 2] } })
    expect(studioErrorOf(e)).toEqual({
      status: 400,
      code: 'PRODUCT_NOT_IN_SPONSOR_CATALOG',
      message: 'Products not in the sponsor catalog: 1, 2',
      details: { productIds: [1, 2] },
    })
    expect(studioErrorOf(new Error('Failed to fetch'))).toMatchObject({ status: null, code: null, message: 'Failed to fetch' })
    expect(studioErrorOf('boom')).toMatchObject({ status: null, message: 'boom' })
  })
})

describe('StudioClient — one method per operation', () => {
  const experience = { id: 5, campaignId: 12, title: 'Smoke', version: 6, publishedRevision: 2, draft: { videos: [] } }

  function fakeTransport(answer: (req: StudioRequest) => unknown = () => experience) {
    const requests: StudioRequest[] = []
    const transport: StudioTransport = {
      request: async (req) => {
        requests.push(req)
        return answer(req)
      },
    }
    return { client: new StudioClient(transport), requests }
  }

  it('needs a transport', () => {
    expect(() => new StudioClient(null as unknown as StudioTransport)).toThrow(/transport/)
  })

  it('list: GET with the campaign, mapped and newest first', async () => {
    const { client, requests } = fakeTransport(() => [
      { ...experience, id: 1, createdAt: '2026-11-01T00:00:00Z' },
      { ...experience, id: 2, createdAt: '2026-11-05T00:00:00Z' },
    ])
    const list = await client.list(12)
    expect(requests).toEqual([{ method: 'GET', path: '', query: { campaignId: 12 } }])
    expect(list.map((e) => e.id)).toEqual([2, 1])
    expect(list[0]).toMatchObject({ videoCount: 0, revisions: null })
    await client.list()
    expect(requests[1]!.query).toEqual({ campaignId: undefined })
  })

  it('create: POST with a numeric campaign and the title trimmed', async () => {
    const { client, requests } = fakeTransport()
    const created = await client.create({ campaignId: '12' as unknown as number, title: '  Autumn looks ' })
    expect(requests).toEqual([{ method: 'POST', path: '', body: { campaignId: 12, title: 'Autumn looks' } }])
    expect(created).toMatchObject({ id: 5, campaignId: 12, publishedRevision: 2 })
    await client.create({ campaignId: 12, title: 'x', sponsorId: 1338, slotId: 7 })
    expect(requests[1]!.body).toEqual({ campaignId: 12, title: 'x', sponsorId: 1338, slotId: 7 })
  })

  it('get asks for the editor view; preview asks for the resolved draft and does not map it', async () => {
    const { client, requests } = fakeTransport((req) => (req.query?.preview ? { preview: true, videos: [] } : experience))
    expect((await client.get(5)).version).toBe(6)
    expect(await client.preview(5)).toEqual({ preview: true, videos: [] })
    expect(requests).toEqual([
      { method: 'GET', path: '/5', query: { view: 'editor' } },
      { method: 'GET', path: '/5', query: { preview: 'draft' } },
    ])
  })

  it('updateDraft: PUT with If-Match and the draft normalised; only the fields given travel', async () => {
    const { client, requests } = fakeTransport()
    const exp = { id: 5, version: 3 }
    await client.updateDraft(exp, {
      title: ' New title ',
      draft: {
        schemaVersion: 1,
        theme: { '--vio-radius-lg': '' },
        videos: [
          {
            id: 'a',
            title: 'A',
            mediaId: '3' as unknown as number,
            products: [],
            cues: [
              { productId: 1, at: 2 },
              { productId: 1, at: 1 },
            ],
          },
        ],
      },
    })
    expect(requests[0]).toEqual({
      method: 'PUT',
      path: '/5/draft',
      ifMatch: '3',
      body: {
        title: 'New title',
        draft: {
          schemaVersion: 1,
          theme: {},
          // The host gave no `player`: the default goes out — full screen, opened when the page loads.
          player: { fullscreen: true, opens: 'load' },
          // Nor `brand` or `labels`: the brand's own name and avatar, the player's texts.
          brand: { name: null, logoUrl: null },
          labels: { products: null, cue: null, sale: null, freeShipping: null },
          videos: [
            {
              id: 'a',
              title: 'A',
              brand: null,
              mediaId: 3,
              products: [],
              cues: [
                { productId: 1, at: 1 },
                { productId: 1, at: 2 },
              ],
            },
          ],
        },
      },
    })
    await client.updateDraft(exp, { title: 'Only title' })
    expect(requests[1]!.body).toEqual({ title: 'Only title' })
    await client.updateDraft(exp, { slotId: null, sponsorId: 1338 })
    expect(requests[2]!.body).toEqual({ slotId: null, sponsorId: 1338 })
  })

  it('the A/B test of the player travels with the draft and comes back with the experience and its revisions', async () => {
    const test = {
      id: 'ab-20261210-k3f9x2',
      variants: [
        { id: 'a', weight: 50, player: { fullscreen: true, opens: 'load' as const } },
        { id: 'b', weight: 50, player: { fullscreen: false, opens: 'load' as const } },
      ],
    }
    const { client, requests } = fakeTransport(() => ({
      ...experience,
      draft: { ...experience.draft, experiment: test },
      revisions: [
        { number: 2, player: { fullscreen: true }, experiment: test },
        { number: 1, player: { fullscreen: true }, experiment: null },
      ],
    }))
    const saved = await client.updateDraft({ id: 5, version: 3 }, { draft: { schemaVersion: 1, theme: {}, experiment: test, videos: [] } })
    expect((requests[0]!.body as { draft: Record<string, unknown> }).draft).toEqual({
      schemaVersion: 1,
      theme: {},
      player: { fullscreen: true, opens: 'load' },
      experiment: test,
      brand: { name: null, logoUrl: null },
      labels: { products: null, cue: null, sale: null, freeShipping: null },
      videos: [],
    })
    expect(saved.draft.experiment).toEqual(test)
    expect(saved.revisions!.map((r) => [r.number, r.experiment?.id ?? null])).toEqual([
      [2, 'ab-20261210-k3f9x2'],
      [1, null],
    ])
    // The first-time hints next to it: turned off they travel with the player; on, nothing is said.
    await client.updateDraft({ id: 5, version: 4 }, { draft: { schemaVersion: 1, theme: {}, player: { fullscreen: true, opens: 'load', hints: false }, videos: [] } })
    expect((requests[1]!.body as { draft: Record<string, unknown> }).draft.player).toEqual({ fullscreen: true, opens: 'load', hints: false })
    await client.updateDraft({ id: 5, version: 4 }, { draft: { schemaVersion: 1, theme: {}, player: { fullscreen: true, opens: 'load', hints: true }, videos: [] } })
    expect((requests[2]!.body as { draft: Record<string, unknown> }).draft.player).toEqual({ fullscreen: true, opens: 'load' })
    requests.length = 1
    // Ending the test: a draft that says none sends no `experiment` at all.
    await client.updateDraft({ id: 5, version: 4 }, { draft: { schemaVersion: 1, theme: {}, experiment: null, videos: [] } })
    expect('experiment' in (requests[1]!.body as { draft: Record<string, unknown> }).draft).toBe(false)
  })

  it('publish and rollback carry the version that was read; delete and revisions', async () => {
    const { client, requests } = fakeTransport((req) => (req.path.endsWith('/revisions') ? [{ number: 1 }, { number: 2 }] : experience))
    expect(await client.publish({ id: 5, version: 3 })).toMatchObject({ publishedRevision: 2, version: 6 })
    await client.rollback({ id: 5, version: 7 }, '2' as unknown as number)
    await client.remove(5)
    expect((await client.revisions(5)).map((r) => r.number)).toEqual([2, 1])
    expect(requests).toEqual([
      { method: 'POST', path: '/5/publish', ifMatch: '3' },
      { method: 'POST', path: '/5/rollback', ifMatch: '7', body: { revision: 2 } },
      { method: 'DELETE', path: '/5' },
      { method: 'GET', path: '/5/revisions' },
    ])
  })

  it('media: an upload answers where to send the file, a url is ready at once; read, list, delete', async () => {
    const answers: unknown[] = [
      { id: 9, status: 'pending', provider: 'cloudflare-stream', upload: { url: 'https://upload.cf/x', expiresAt: '2026-11-05T13:00:00Z' } },
      { id: 10, status: 'ready', provider: 'url', playbackUrl: 'https://x/v.mp4', upload: null },
      { id: 11, status: 'ready', provider: 'url' },
      { id: 12, status: 'pending' },
      { id: 9, status: 'ready', playbackUrl: 'https://x/v.m3u8' },
      [{ id: 9 }, { id: 10 }],
      { message: 'Media deleted' },
    ]
    const { client, requests } = fakeTransport(() => answers.shift())
    const upload = await client.createMedia(5, { kind: 'upload', name: 'clip.mp4' })
    expect(upload).toMatchObject({ id: 9, status: 'pending', provider: 'cloudflare-stream', upload: { url: 'https://upload.cf/x', expiresAt: '2026-11-05T13:00:00Z' } })
    const url = await client.createMedia(5, { kind: 'url', src: ' https://x/v.mp4 ', posterUrl: 'https://x/p.jpg' })
    expect(url).toMatchObject({ id: 10, status: 'ready', upload: null })
    await client.createMedia(5, { kind: 'url', src: 'https://x/v.mp4' })
    await client.createMedia(5, { kind: 'upload' })
    expect(await client.getMedia(5, 9)).toMatchObject({ id: 9, status: 'ready' })
    expect((await client.listMedia(5)).map((m) => m.id)).toEqual([9, 10])
    await client.deleteMedia(5, 9)
    expect(requests).toEqual([
      { method: 'POST', path: '/5/media', body: { kind: 'upload', name: 'clip.mp4' } },
      { method: 'POST', path: '/5/media', body: { kind: 'url', src: 'https://x/v.mp4', posterUrl: 'https://x/p.jpg' } },
      { method: 'POST', path: '/5/media', body: { kind: 'url', src: 'https://x/v.mp4' } },
      { method: 'POST', path: '/5/media', body: { kind: 'upload' } },
      { method: 'GET', path: '/5/media/9' },
      { method: 'GET', path: '/5/media' },
      { method: 'DELETE', path: '/5/media/9' },
    ])
  })

  it('catalog: the sponsor’s products for the picker', async () => {
    const { client, requests } = fakeTransport(() => [
      { id: 416052, name: 'Careless tights', sku: 'CT-1', imageUrl: 'https://x/t.jpg', price: 299, currency: 'NOK' },
      { name: 'no id' },
    ])
    expect(await client.catalog(5)).toEqual([{ id: 416052, name: 'Careless tights', sku: 'CT-1', imageUrl: 'https://x/t.jpg', price: 299, currency: 'NOK' }])
    expect(requests).toEqual([{ method: 'GET', path: '/5/catalog' }])
  })

  it('whatever a transport throws reaches the editor as a StudioError', async () => {
    const transport: StudioTransport = {
      request: async () => {
        throw Object.assign(new Error('Version mismatch'), { status: 409, body: { message: 'Version mismatch', code: 'EXPERIENCE_STALE', details: { version: 4 } } })
      },
    }
    const error = await new StudioClient(transport).publish({ id: 5, version: 3 }).catch((e) => e)
    expect(error).toBeInstanceOf(StudioError)
    expect(error).toMatchObject({ status: 409, code: 'EXPERIENCE_STALE', details: { version: 4 } })
  })

  it('an answer that is not an experience is an error, not a broken editor', async () => {
    const { client } = fakeTransport(() => null)
    await expect(client.get(5)).rejects.toMatchObject({ code: 'BAD_ANSWER' })
  })
})

describe('uploadToProvider — the file goes straight to the provider (XHR, with progress)', () => {
  class FakeXHR {
    static instances: FakeXHR[] = []
    upload: { onprogress?: (e: unknown) => void } = {}
    headers: Record<string, string> = {}
    method = ''
    url = ''
    body: unknown = null
    status = 0
    responseText = ''
    aborted = false
    onload: () => void = () => {}
    onerror: () => void = () => {}
    onabort: () => void = () => {}
    constructor() {
      FakeXHR.instances.push(this)
    }
    open(method: string, url: string): void {
      this.method = method
      this.url = url
    }
    setRequestHeader(k: string, v: string): void {
      this.headers[k] = v
    }
    send(body: unknown): void {
      this.body = body
    }
    abort(): void {
      this.aborted = true
      this.onabort()
    }
  }

  beforeEach(() => {
    FakeXHR.instances = []
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
  })

  it('POST multipart with the field `file`, no headers; progress 0..1; resolves on 2xx', async () => {
    const file = new Blob(['abc'], { type: 'video/mp4' })
    const progress: number[] = []
    const done = uploadToProvider('https://upload.cf/x', file, (f) => progress.push(f))
    const xhr = FakeXHR.instances[0]!
    expect(xhr.method).toBe('POST')
    expect(xhr.url).toBe('https://upload.cf/x')
    expect(xhr.headers).toEqual({})
    expect(xhr.body).toBeInstanceOf(FormData)
    expect((xhr.body as FormData).get('file')).toBeInstanceOf(Blob)
    xhr.upload.onprogress!({ lengthComputable: true, loaded: 50, total: 200 })
    xhr.status = 200
    xhr.onload()
    await expect(done).resolves.toBeUndefined()
    expect(progress).toEqual([0.25, 1])
  })

  it('rejects with a StudioError when the provider refuses, the network fails or it is cancelled', async () => {
    const refused = uploadToProvider('https://upload.cf/x', new Blob(['a']))
    FakeXHR.instances[0]!.status = 413
    FakeXHR.instances[0]!.responseText = 'too large'
    FakeXHR.instances[0]!.onload()
    await expect(refused).rejects.toMatchObject({ status: 413, code: 'UPLOAD_FAILED', message: 'Upload failed (413): too large' })

    const offline = uploadToProvider('https://upload.cf/x', new Blob(['a']))
    FakeXHR.instances[1]!.onerror()
    await expect(offline).rejects.toMatchObject({ status: 0, code: 'UPLOAD_FAILED' })

    const stop = new AbortController()
    const cancelled = uploadToProvider('https://upload.cf/x', new Blob(['a']), undefined, { signal: stop.signal })
    stop.abort()
    await expect(cancelled).rejects.toMatchObject({ status: 0, code: 'UPLOAD_CANCELLED' })
    expect(FakeXHR.instances[2]!.aborted).toBe(true)

    await expect(uploadToProvider('', new Blob(['a']))).rejects.toMatchObject({ code: 'UPLOAD_FAILED' })
  })
})

describe('waitForMedia — polling every 5 s, 3 min at most', () => {
  const media = (over: Partial<StudioMedia>): StudioMedia => ({
    id: 9,
    provider: 'cloudflare-stream',
    status: 'pending',
    playbackUrl: null,
    dashUrl: null,
    posterUrl: null,
    durationSeconds: null,
    width: null,
    height: null,
    errorText: null,
    createdAt: null,
    ...over,
  })

  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('the defaults are the dashboard’s', () => {
    expect([MEDIA_POLL_MS, MEDIA_POLL_MAX_MS]).toEqual([5000, 180_000])
  })

  it('reads again until ready and reports every reading', async () => {
    const read = vi
      .fn<() => Promise<StudioMedia>>()
      .mockResolvedValueOnce(media({}))
      .mockResolvedValueOnce(media({}))
      .mockResolvedValueOnce(media({ status: 'ready', playbackUrl: 'https://x/v.m3u8' }))
    const seen: string[] = []
    const done = waitForMedia(read, 9, { onUpdate: (m) => seen.push(m.status) })
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(4999)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(5000)
    const result = await done
    expect(read).toHaveBeenCalledTimes(3)
    expect(result).toMatchObject({ status: 'ready', playbackUrl: 'https://x/v.m3u8' })
    expect(result.timedOut).toBeUndefined()
    expect(seen).toEqual(['pending', 'pending', 'ready'])
  })

  it('an error ends it; out of time, the last reading with timedOut', async () => {
    const failed = waitForMedia(vi.fn().mockResolvedValue(media({ status: 'error', errorText: 'bad codec' })), 9)
    await vi.advanceTimersByTimeAsync(0)
    expect(await failed).toMatchObject({ status: 'error', errorText: 'bad codec' })

    const read = vi.fn().mockResolvedValue(media({}))
    const slow = waitForMedia(read, 9, { intervalMs: 10, maxMs: 30 })
    await vi.advanceTimersByTimeAsync(100)
    expect(await slow).toMatchObject({ status: 'pending', timedOut: true })
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('3 minutes of a video that never gets ready: 36 readings, then it gives up', async () => {
    const read = vi.fn().mockResolvedValue(media({}))
    const done = waitForMedia(read, 9)
    await vi.advanceTimersByTimeAsync(MEDIA_POLL_MAX_MS)
    expect(await done).toMatchObject({ timedOut: true })
    expect(read).toHaveBeenCalledTimes(36)
  })

  it('a reading that fails is one attempt and the polling goes on; a 404 ends it', async () => {
    const read = vi
      .fn<() => Promise<StudioMedia>>()
      .mockRejectedValueOnce(new StudioError(0, { message: 'Failed to fetch', code: 'NETWORK' }))
      .mockResolvedValueOnce(media({ status: 'ready' }))
    const done = waitForMedia(read, 9, { intervalMs: 10 })
    await vi.advanceTimersByTimeAsync(10)
    expect(await done).toMatchObject({ status: 'ready' })

    const gone = waitForMedia(vi.fn().mockRejectedValue(new StudioError(404, { message: 'Media not found' })), 9, { intervalMs: 10 })
    const outcome = gone.catch((e) => e)
    await vi.advanceTimersByTimeAsync(0)
    expect(await outcome).toMatchObject({ status: 404 })
  })

  it('stops at once when it is aborted (the editor was closed)', async () => {
    const stop = new AbortController()
    const read = vi.fn().mockResolvedValue(media({}))
    const done = waitForMedia(read, 9, { signal: stop.signal })
    await vi.advanceTimersByTimeAsync(0)
    expect(read).toHaveBeenCalledTimes(1)
    stop.abort()
    expect(await done).toMatchObject({ status: 'pending', aborted: true })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(read).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
