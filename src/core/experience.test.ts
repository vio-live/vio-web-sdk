// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activeProductAt,
  brandShown,
  productStartAt,
  readBrand,
  readLabels,
  saleTagText,
  brandInitials,
  cueProductAt,
  EXPERIENCE_CACHE_TTL_MS,
  experienceCacheKey,
  experienceCompatible,
  experienceProductRefs,
  keyTag,
  parseExperience,
  readCachedExperience,
  safeThemeEntries,
  writeCachedExperience,
} from './experience.js'

/** jsdom here has no usable localStorage (opaque origin): a Map stands in. */
function memoryStorage(): Storage {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => Array.from(m.keys())[i] ?? null,
    get length() {
      return m.size
    },
  } as Storage
}

beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()))

const wire = () => ({
  schemaVersion: 1,
  id: 7,
  revision: 3,
  publishedAt: '2026-11-05T12:00:00.000Z',
  campaignId: 12,
  sponsorId: 1338,
  campaign: { id: 12, name: 'Careless Aller' },
  title: 'Slik styler du Careless',
  binding: { slot: null },
  theme: { '--vio-radius-lg': '4px', color: 'red', '--vio-color-accent': 'url(https://evil)' },
  videos: [
    {
      id: 'influencer',
      title: 'Se og shop',
      media: { mediaId: 1, provider: 'cloudflare-stream', playbackUrl: 'https://v.test/a/manifest/video.m3u8', dashUrl: null, posterUrl: 'https://v.test/a.jpg', durationSeconds: 12.5, width: 1080, height: 1920 },
      products: [
        { productId: 416052, imageOverrideUrl: 'https://cdn.test/a.jpg', focal: { x: 0.5, y: 0.2 } },
        { productId: 416053, imageOverrideUrl: null, focal: null },
        { productId: 'nope' },
      ],
      cues: [
        { productId: 416053, at: 8 },
        { productId: 416052, at: 2.5 },
        { productId: 999, at: 1 },
      ],
    },
    { id: 'broken', title: null, media: { playbackUrl: '' }, products: [], cues: [] },
  ],
})

describe('parseExperience', () => {
  it('keeps what the reel can play and sorts the cues', () => {
    const exp = parseExperience(wire())!
    expect(exp).toMatchObject({ id: 7, revision: 3, campaignId: 12, sponsorId: 1338, title: 'Slik styler du Careless' })
    expect(exp.videos).toHaveLength(1)
    const [v] = exp.videos
    expect(v!.products.map((p) => p.productId)).toEqual([416052, 416053])
    expect(v!.products[0]!.focal).toEqual({ x: 0.5, y: 0.2 })
    expect(v!.cues).toEqual([
      { productId: 416052, at: 2.5 },
      { productId: 416053, at: 8 },
    ])
    expect(v!.media.playbackUrl).toBe('https://v.test/a/manifest/video.m3u8')
    expect(exp.theme).toEqual({ '--vio-radius-lg': '4px', color: 'red', '--vio-color-accent': 'url(https://evil)' })
  })

  it('is null for another schema, no id or no campaign', () => {
    expect(parseExperience({ ...wire(), schemaVersion: 2 })).toBeNull()
    expect(parseExperience({ ...wire(), id: 0 })).toBeNull()
    expect(parseExperience({ ...wire(), campaignId: undefined })).toBeNull()
    expect(parseExperience('nope')).toBeNull()
    expect(parseExperience(null)).toBeNull()
  })

  it('player: a document that does not say is full screen, opened when the page loads; only `false` turns it off, only `view` moves its opening to the reader’s arrival', () => {
    const load = { fullscreen: true, opens: 'load' }
    expect(parseExperience(wire())!.player).toEqual(load)
    expect(parseExperience({ ...wire(), player: null })!.player).toEqual(load)
    expect(parseExperience({ ...wire(), player: {} })!.player).toEqual(load)
    expect(parseExperience({ ...wire(), player: { fullscreen: 'false', opens: 'scroll' } })!.player).toEqual(load)
    expect(parseExperience({ ...wire(), player: { fullscreen: true, opens: 'view' } })!.player).toEqual({ fullscreen: true, opens: 'view' })
    expect(parseExperience({ ...wire(), player: { opens: 'view' } })!.player).toEqual({ fullscreen: true, opens: 'view' })
    // Off keeps which of the two it was: turned on again, it goes back to it.
    expect(parseExperience({ ...wire(), player: { fullscreen: false, later: 'ignored' } })!.player).toEqual({ fullscreen: false, opens: 'load' })
    expect(parseExperience({ ...wire(), player: { fullscreen: false, opens: 'view' } })!.player).toEqual({ fullscreen: false, opens: 'view' })
  })

  it('brand: a document that does not say names nobody; a name is trimmed, an avatar is https or nothing; a video says its own only when it has one', () => {
    const none = { name: null, logoUrl: null }
    expect(parseExperience(wire())!.brand).toEqual(none)
    expect(parseExperience(wire())!.videos.map((v) => v.brand)).toEqual(parseExperience(wire())!.videos.map(() => null))
    expect(readBrand(null)).toEqual(none)
    expect(readBrand('Faves')).toEqual(none)
    expect(readBrand({ name: '  ', logoUrl: '' })).toEqual(none)
    expect(readBrand({ name: ' Vendela Kirsebom ', logoUrl: ' https://cdn.test/vk.png ' })).toEqual({ name: 'Vendela Kirsebom', logoUrl: 'https://cdn.test/vk.png' })
    expect(readBrand({ name: 'x'.repeat(200) }).name).toHaveLength(80)
    for (const bad of ['http://cdn.test/vk.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '//cdn.test/vk.png', 'vk.png', 7]) {
      expect(readBrand({ name: 'VK', logoUrl: bad })).toEqual({ name: 'VK', logoUrl: null })
    }

    const raw = wire() as { brand?: unknown; videos: Array<Record<string, unknown>> }
    raw.brand = { name: 'Vendela Kirsebom', logoUrl: 'https://cdn.test/vk.png' }
    raw.videos[0] = { ...raw.videos[0], brand: { name: 'NUDE Beauty' } }
    const doc = parseExperience(raw)!
    expect(doc.brand).toEqual({ name: 'Vendela Kirsebom', logoUrl: 'https://cdn.test/vk.png' })
    expect(doc.videos[0]!.brand).toEqual({ name: 'NUDE Beauty', logoUrl: null })
    // A video that says an empty brand says none.
    raw.videos[0] = { ...raw.videos[0], brand: { name: '', logoUrl: 'ftp://x' } }
    expect(parseExperience(raw)!.videos[0]!.brand).toBeNull()
  })

  it('labels: what a document does not say is null (the reel’s own); an empty text is kept — it is «not shown»', () => {
    const none = { products: null, cue: null, sale: null, freeShipping: null }
    expect(parseExperience(wire())!.labels).toEqual(none)
    expect(readLabels(undefined)).toEqual(none)
    expect(readLabels(['Salg'])).toEqual(none)
    expect(readLabels({ products: ' Shop the look ', cue: 7, sale: '', freeShipping: 'Fri\nfrakt  i dag' })).toEqual({
      products: 'Shop the look',
      cue: null,
      sale: '',
      freeShipping: 'Fri frakt i dag',
    })
    expect(readLabels({ sale: 'x'.repeat(100) }).sale).toHaveLength(40)
    expect(parseExperience({ ...(wire() as object), labels: { sale: '−{percent} %' } })!.labels).toEqual({ ...none, sale: '−{percent} %' })
  })

  it('a preview has no revision and says so', () => {
    const exp = parseExperience({ ...wire(), revision: null, preview: true })!
    expect(exp.revision).toBeNull()
    expect(exp.preview).toBe(true)
  })
})

describe('rules', () => {
  it('compatibility: a page without a campaign takes any; a page with one takes only its own', () => {
    expect(experienceCompatible({ campaignId: 12 }, [])).toBe(true)
    expect(experienceCompatible({ campaignId: 12 }, [12])).toBe(true)
    expect(experienceCompatible({ campaignId: 12 }, [5, 12])).toBe(true)
    expect(experienceCompatible({ campaignId: 12 }, [5])).toBe(false)
  })

  it('cueProductAt names the latest cue at or before the second', () => {
    const cues = [
      { productId: 1, at: 2.5 },
      { productId: 2, at: 8 },
    ]
    expect(cueProductAt(cues, 0)).toBeNull()
    expect(cueProductAt(cues, 2.5)).toBe(1)
    expect(cueProductAt(cues, 7.9)).toBe(1)
    expect(cueProductAt(cues, 8)).toBe(2)
    expect(cueProductAt([], 5)).toBeNull()
  })

  it('activeProductAt: the product the reel marks — the first one until a cue names another, and in a video without cues', () => {
    const products = [
      { productId: 1, imageOverrideUrl: null, focal: null },
      { productId: 2, imageOverrideUrl: null, focal: null },
    ]
    const cues = [
      { productId: 2, at: 3 },
      { productId: 1, at: 8 },
    ]
    expect(activeProductAt({ products, cues }, 0)).toBe(1)
    expect(activeProductAt({ products, cues }, 3)).toBe(2)
    // Going back in the video brings back the product of that moment.
    expect(activeProductAt({ products, cues }, 9)).toBe(1)
    expect(activeProductAt({ products, cues }, 4)).toBe(2)
    expect(activeProductAt({ products, cues: [] }, 5)).toBe(1)
    expect(activeProductAt({ products, cues }, Number.NaN)).toBe(1)
    expect(activeProductAt({ products: [], cues: [] }, 2)).toBeNull()
  })

  it('productStartAt: the second a product comes up — its first cue, the start for the first product without one, nothing for the rest', () => {
    const products = [
      { productId: 1, imageOverrideUrl: null, focal: null },
      { productId: 2, imageOverrideUrl: null, focal: null },
      { productId: 3, imageOverrideUrl: null, focal: null },
    ]
    const cues = [
      { productId: 2, at: 3 },
      { productId: 1, at: 8 },
      { productId: 2, at: 11 },
    ]
    // Named more than once: the first time.
    expect(productStartAt({ products, cues }, 2)).toBe(3)
    // The first product has a cue of its own: that one, not the start.
    expect(productStartAt({ products, cues }, 1)).toBe(8)
    // …and without one it is the product shown from the start.
    expect(productStartAt({ products, cues: [{ productId: 2, at: 3 }] }, 1)).toBe(0)
    // A product the video never marks has no moment.
    expect(productStartAt({ products, cues }, 3)).toBeNull()
    expect(productStartAt({ products, cues }, 99)).toBeNull()
    expect(productStartAt({ products: [], cues: [] }, 1)).toBeNull()
  })

  it('brandShown: the video’s, else the reel’s, else the brand in Vio — and a name never sits beside the avatar of a level below it', () => {
    const none = { name: null, logoUrl: null }
    const faves = { name: 'Faves', logoUrl: 'https://cdn.test/logo.png', avatarUrl: 'https://cdn.test/avatar.png' }
    // Nothing said: the brand in Vio; its avatar before its logo.
    expect(brandShown({ brand: none }, { brand: null }, faves)).toEqual({ name: 'Faves', logoUrl: 'https://cdn.test/avatar.png', logoKind: 'avatar' })
    expect(brandShown({ brand: none }, null, { ...faves, avatarUrl: null })).toEqual({ name: 'Faves', logoUrl: 'https://cdn.test/logo.png', logoKind: 'logo' })
    expect(brandShown({ brand: none }, null, { name: 'Faves' })).toEqual({ name: 'Faves', logoUrl: null, logoKind: null })
    expect(brandShown({ brand: none }, null, null)).toEqual({ name: null, logoUrl: null, logoKind: null })
    expect(brandShown({}, undefined, undefined)).toEqual({ name: null, logoUrl: null, logoKind: null })
    // The reel says who it is of.
    const vk = { name: 'Vendela Kirsebom', logoUrl: 'https://cdn.test/vk.png' }
    expect(brandShown({ brand: vk }, { brand: null }, faves)).toEqual({ ...vk, logoKind: 'avatar' })
    // Only an image: the brand keeps its name. Only a name: it is another brand — not the one in Vio's avatar.
    expect(brandShown({ brand: { name: null, logoUrl: 'https://cdn.test/dec.png' } }, null, faves)).toEqual({ name: 'Faves', logoUrl: 'https://cdn.test/dec.png', logoKind: 'avatar' })
    expect(brandShown({ brand: { name: 'Vendela Kirsebom', logoUrl: null } }, null, faves)).toEqual({ name: 'Vendela Kirsebom', logoUrl: null, logoKind: null })
    // A video of another brand.
    expect(brandShown({ brand: vk }, { brand: { name: 'NUDE Beauty', logoUrl: null } }, faves)).toEqual({ name: 'NUDE Beauty', logoUrl: null, logoKind: null })
    expect(brandShown({ brand: vk }, { brand: { name: null, logoUrl: 'https://cdn.test/v2.png' } }, faves)).toEqual({ name: 'Vendela Kirsebom', logoUrl: 'https://cdn.test/v2.png', logoKind: 'avatar' })
    expect(brandShown({ brand: { name: '  ', logoUrl: ' ' } }, { brand: { name: '', logoUrl: '' } }, faves).name).toBe('Faves')
  })

  it('brandInitials: the first letter of the first two words, or the first two letters of one word', () => {
    expect(brandInitials('Vendela Kirsebom')).toBe('VK')
    expect(brandInitials('  NUDE   Beauty of Sweden ')).toBe('NB')
    expect(brandInitials('Faves')).toBe('Fa')
    expect(brandInitials('Å')).toBe('Å')
    expect(brandInitials('Élégance 🌿 Paris')).toBe('É🌿')
    expect([brandInitials(''), brandInitials('   '), brandInitials(null), brandInitials(undefined)]).toEqual(['', '', '', ''])
  })

  it('saleTagText: the text as it is, or with `{percent}` turned into the discount; nothing when there is no text or no discount to say', () => {
    expect(saleTagText('Salg', 400, 524)).toBe('Salg')
    expect(saleTagText('  Salg ', 400, 524)).toBe('Salg')
    expect(saleTagText('', 400, 524)).toBe('')
    expect(saleTagText(null, 400, 524)).toBe('')
    expect(saleTagText('−{percent} %', 400, 524)).toBe('−24 %')
    expect(saleTagText('Spar {percent}% ({percent})', 750, 1000)).toBe('Spar 25% (25)')
    // 999 → 998 rounds to 0 %: a tag that would say «−0 %» says nothing.
    expect(saleTagText('−{percent} %', 998, 999)).toBe('')
    expect(saleTagText('−{percent} %', 500, 0)).toBe('')
    expect(saleTagText('−{percent} %', Number.NaN, 524)).toBe('')
  })

  it('safeThemeEntries keeps only --vio-* tokens with harmless values', () => {
    expect(safeThemeEntries(parseExperience(wire())!.theme)).toEqual([['--vio-radius-lg', '4px']])
    expect(safeThemeEntries({ '--vio-x': 'red; } body { display:none' })).toEqual([])
    expect(safeThemeEntries(null)).toEqual([])
  })

  it('experienceProductRefs: every product once, with the sponsor of the experience', () => {
    const exp = parseExperience({ ...wire(), videos: [wire().videos[0], { ...wire().videos[0], id: 'two' }] })!
    expect(experienceProductRefs(exp)).toEqual([
      { sponsorId: 1338, productId: 416052 },
      { sponsorId: 1338, productId: 416053 },
    ])
  })
})

describe('cache', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('the key tags the surface key without storing it', () => {
    const key = experienceCacheKey('mote_livestill_hub_api_key_secret', 7)
    expect(key).toBe(`vio.reel.${keyTag('mote_livestill_hub_api_key_secret')}.7`)
    expect(key).not.toContain('secret')
    expect(experienceCacheKey('other_key', 7)).not.toBe(key)
  })

  it('writes and reads back; drops what is too old or broken', () => {
    const key = experienceCacheKey('k', 7)
    const experience = parseExperience(wire())!
    writeCachedExperience(key, { etag: 'W/"exp-7-r3"', experience, savedAt: 1_000 })
    expect(readCachedExperience(key, 2_000)).toEqual({ etag: 'W/"exp-7-r3"', experience, savedAt: 1_000 })
    expect(readCachedExperience(key, 1_000 + EXPERIENCE_CACHE_TTL_MS + 1)).toBeNull()
    expect(localStorage.getItem(key)).toBeNull()
    localStorage.setItem(key, '{not json')
    expect(readCachedExperience(key)).toBeNull()
  })
})
