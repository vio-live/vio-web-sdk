import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { StudioError, createEditorSession } from './server.js'

/**
 * The server half of the studio: asking Vio for an editor session with the
 * surface's management key. It runs on the publisher's server, never in a
 * browser — and nothing a browser loads may import it.
 */

const KEY = 'test_mgmt_key_0123456789abcdef'
const session = { token: 'vio_es_payload.signature', expiresAt: '2026-12-03T13:00:00.000Z', surfaceId: 13, campaignId: null }

function fakeFetch(answer: () => Response) {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const fn = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return answer()
  }) as unknown as typeof fetch
  return { fetch: fn, calls }
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createEditorSession', () => {
  it('POSTs {apiBase}/v2/experiences/sessions with the management key in X-Management-Key and returns the session', async () => {
    const { fetch, calls } = fakeFetch(() => json(201, session))
    const out = await createEditorSession({ managementKey: KEY, apiBase: 'https://api.test/', fetch })
    expect(out).toEqual(session)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://api.test/v2/experiences/sessions')
    expect(calls[0]!.init.method).toBe('POST')
    expect(calls[0]!.init.headers).toEqual({ 'X-Management-Key': KEY, 'Content-Type': 'application/json', Accept: 'application/json' })
    expect(calls[0]!.init.body).toBe('{}')
    // Never in the URL: it would end up in logs.
    expect(calls[0]!.url).not.toContain(KEY)
  })

  it('scopes it to a campaign and sets how long it lasts; `environment` names the API base', async () => {
    const { fetch, calls } = fakeFetch(() => json(201, { ...session, campaignId: 12 }))
    const out = await createEditorSession({ managementKey: ` ${KEY} `, environment: 'production', campaignId: 12, ttlSeconds: 600, fetch })
    expect(out.campaignId).toBe(12)
    expect(calls[0]!.url).toBe('https://api.vio.live/v2/experiences/sessions')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ campaignId: 12, ttlSeconds: 600 })
    expect((calls[0]!.init.headers as Record<string, string>)['X-Management-Key']).toBe(KEY)
    await createEditorSession({ managementKey: KEY, environment: 'testing', fetch })
    expect(calls[1]!.url).toBe('https://api-staging.vio.live/v2/experiences/sessions')
  })

  it('uses the global fetch by default', async () => {
    const global = vi.fn(async () => json(201, session))
    vi.stubGlobal('fetch', global)
    await createEditorSession({ managementKey: KEY, apiBase: 'https://api.test' })
    expect(global).toHaveBeenCalledTimes(1)
  })

  it('what Vio refuses is a StudioError with its status and code — and never carries the key', async () => {
    const wrong = fakeFetch(() => json(401, { message: 'Invalid management key' }))
    const refused = (await createEditorSession({ managementKey: KEY, apiBase: 'https://api.test', fetch: wrong.fetch }).catch((e) => e)) as StudioError
    expect(refused).toBeInstanceOf(StudioError)
    expect(refused).toMatchObject({ status: 401, message: 'Invalid management key' })

    const foreign = fakeFetch(() => json(404, { message: 'Campaign not found' }))
    await expect(createEditorSession({ managementKey: KEY, apiBase: 'https://api.test', campaignId: 999, fetch: foreign.fetch })).rejects.toMatchObject({
      status: 404,
    })

    const down = (async () => {
      throw new TypeError(`fetch failed for request with x-management-key ${KEY}`)
    }) as unknown as typeof fetch
    const offline = (await createEditorSession({ managementKey: KEY, apiBase: 'https://api.test', fetch: down }).catch((e) => e)) as StudioError
    expect(offline).toMatchObject({ status: 0, code: 'NETWORK' })
    expect(`${offline.message} ${JSON.stringify(offline)}`).not.toContain(KEY)

    const odd = fakeFetch(() => json(201, { hello: 'world' }))
    await expect(createEditorSession({ managementKey: KEY, apiBase: 'https://api.test', fetch: odd.fetch })).rejects.toMatchObject({ code: 'BAD_ANSWER' })
  })

  it('needs the key and an API base', async () => {
    const { fetch, calls } = fakeFetch(() => json(201, session))
    await expect(createEditorSession({ managementKey: '', apiBase: 'https://api.test', fetch })).rejects.toThrow(/managementKey is required/)
    await expect(createEditorSession({ managementKey: KEY, fetch })).rejects.toThrow(/apiBase.*environment/)
    expect(calls).toHaveLength(0)
  })

  it('REFUSES TO RUN IN A BROWSER: the management key must never be there', async () => {
    const { fetch, calls } = fakeFetch(() => json(201, session))
    vi.stubGlobal('document', {})
    await expect(createEditorSession({ managementKey: KEY, apiBase: 'https://api.test', fetch })).rejects.toThrow(/server-only/)
    expect(calls).toHaveLength(0)
  })
})

describe('the server module stays out of the browser, and the browser out of it', () => {
  /** The code of a module, without its comments (the docs quote import lines). */
  const source = (file: string) =>
    readFileSync(new URL(file, import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
  const imports = (file: string) => Array.from(new Set(Array.from(source(file).matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g), (m) => m[1]!)))

  it('imports no Lit and no DOM code: only the environments table and the error class', () => {
    expect(imports('./server.ts').sort()).toEqual(['../core/environments.js', './errors.js'])
    expect(imports('./errors.ts')).toEqual([])
    expect(imports('../core/environments.ts')).toEqual([])
  })

  it('no module of the browser entry imports it', () => {
    for (const file of ['./index.ts', './elements.ts', './client.ts', './draft.ts', './i18n.ts', './sdk.ts', './styles.ts', './components/vio-reel-editor.ts', './components/vio-reel-studio.ts']) {
      expect(imports(file).filter((path) => /(^|\/)server(\.js)?$/.test(path)), file).toEqual([])
      expect(source(file), file).not.toContain('X-Management-Key')
    }
  })
})
