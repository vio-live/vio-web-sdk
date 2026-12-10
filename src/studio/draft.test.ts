import { describe, expect, it } from 'vitest'
import {
  LABEL_KEYS,
  PLAYER_TEXTS,
  STUDIO_LIMITS,
  THEME_TOKENS,
  activeCueProductId,
  byExperienceNewest,
  cueTime,
  draftErrors,
  errorAt,
  fromCatalogProduct,
  fromExperience,
  fromMedia,
  furtherMedia,
  isDefaultVideoTitle,
  isHttpsUrl,
  isThemeName,
  isThemeValue,
  localErrorPath,
  mediaUsedElsewhere,
  fromBrand,
  fromDraft,
  fromLabels,
  fromPlayer,
  playerMode,
  playerOfMode,
  EXPERIMENT_DEFAULT_MODES,
  experimentFor,
  experimentModes,
  fromExperiment,
  newExperimentId,
  fromRevision,
  normalizeDraft,
  priceLabel,
  revisionMediaIds,
  searchCatalog,
  slugifyVideoId,
  titleError,
  titleFromFileName,
} from './draft.js'
import type { StudioDraft, StudioVideo } from './types.js'

/**
 * The studio's pure logic: the service's answers mapped to the editor's
 * model, the draft normalised for a save, and the draft checked against the
 * service's limits before it is sent.
 */

const raw = {
  id: 1,
  surfaceId: 13,
  campaignId: 12,
  sponsorId: 1338,
  slotId: null,
  slot: null,
  title: 'Smoke vio-reel QA',
  version: 5,
  publishedRevision: 1,
  publishedAt: '2026-11-05T12:07:32.176Z',
  etag: 'W/"exp-1-r1"',
  draft: {
    schemaVersion: 1,
    theme: { '--vio-color-accent': '#f0f' },
    videos: [
      {
        id: 'influencer',
        title: 'Look 1',
        mediaId: 1,
        products: [{ productId: 416052, imageOverrideUrl: null, focal: null }],
        cues: [{ productId: 416052, at: 4.5 }],
      },
    ],
  },
  media: [
    {
      id: 1,
      experienceId: 1,
      provider: 'url',
      status: 'ready',
      playbackUrl: 'https://x/v.m3u8',
      posterUrl: 'https://x/p.jpg',
      durationSeconds: 12.5,
      width: 1080,
      height: 1920,
      createdAt: '2026-11-05T11:30:00.000Z',
    },
  ],
  revisions: [
    { number: 1, publishedBy: 'management', publishedAt: '2026-11-05T12:07:32.176Z', videos: 1 },
    { number: 2, publishedBy: 'dashboard', publishedAt: '2026-11-05T13:00:00.000Z', videos: 1 },
  ],
  createdAt: '2026-11-05T11:00:00.000Z',
  updatedAt: '2026-11-05T12:07:32.176Z',
}

describe('fromExperience', () => {
  it('whether the draft is what readers get: as the service says it, null when it does not', () => {
    expect(fromExperience({ ...raw, unpublishedChanges: false })?.unpublishedChanges).toBe(false)
    expect(fromExperience({ ...raw, unpublishedChanges: true })?.unpublishedChanges).toBe(true)
    expect(fromExperience({ ...raw, unpublishedChanges: 'no' })?.unpublishedChanges).toBeNull()
    expect(fromExperience(raw)?.unpublishedChanges).toBeNull()
  })

  it('maps what the editor uses: counters, published revision, version, draft and media as they are, newest revision first', () => {
    expect(fromExperience(raw)).toEqual({
      id: 1,
      surfaceId: 13,
      campaignId: 12,
      sponsorId: 1338,
      slotId: null,
      slot: null,
      title: 'Smoke vio-reel QA',
      version: 5,
      publishedRevision: 1,
      publishedAt: '2026-11-05T12:07:32.176Z',
      etag: 'W/"exp-1-r1"',
      // This answer is from a service that does not say it yet.
      unpublishedChanges: null,
      videoCount: 1,
      mediaCount: 1,
      draft: {
        schemaVersion: 1,
        theme: { '--vio-color-accent': '#f0f' },
        // This answer has no `player`: the default — full screen, opened when the page loads.
        player: { fullscreen: true, opens: 'load' },
        // Nor `brand` or `labels`: nothing takes the place of the brand's own or of the player's texts.
        brand: { name: null, logoUrl: null },
        labels: { products: null, cue: null, sale: null, freeShipping: null },
        videos: [
          {
            id: 'influencer',
            title: 'Look 1',
            brand: null,
            mediaId: 1,
            products: [{ productId: 416052, imageOverrideUrl: null, focal: null }],
            cues: [{ productId: 416052, at: 4.5 }],
          },
        ],
      },
      media: [
        {
          id: 1,
          provider: 'url',
          status: 'ready',
          playbackUrl: 'https://x/v.m3u8',
          dashUrl: null,
          posterUrl: 'https://x/p.jpg',
          durationSeconds: 12.5,
          width: 1080,
          height: 1920,
          errorText: null,
          createdAt: '2026-11-05T11:30:00.000Z',
        },
      ],
      revisions: [
        { number: 2, publishedBy: 'dashboard', publishedAt: '2026-11-05T13:00:00.000Z', videos: 1, player: null, document: null },
        { number: 1, publishedBy: 'management', publishedAt: '2026-11-05T12:07:32.176Z', videos: 1, player: null, document: null },
      ],
      createdAt: '2026-11-05T11:00:00.000Z',
      updatedAt: '2026-11-05T12:07:32.176Z',
    })
  })

  it('a list entry has no media and no revisions (null = the answer did not bring them); a new draft has no published revision', () => {
    const { media: _media, revisions: _revisions, ...listed } = raw
    const fromList = fromExperience(listed)!
    expect(fromList.mediaCount).toBe(0)
    expect(fromList.media).toEqual([])
    expect(fromList.revisions).toBeNull()
    expect(fromList.videoCount).toBe(1)
    const fresh = fromExperience({ id: 2, campaignId: 12, title: 'New', version: 1, publishedRevision: null, draft: { videos: [] } })
    expect(fresh).toMatchObject({
      publishedRevision: null,
      publishedAt: null,
      videoCount: 0,
      mediaCount: 0,
      etag: null,
      draft: { schemaVersion: 1, theme: {}, player: { fullscreen: true, opens: 'load' }, brand: { name: null, logoUrl: null }, labels: { products: null, cue: null, sale: null, freeShipping: null }, videos: [] },
    })
    expect(fromExperience({ id: 3 })!.draft).toEqual({ schemaVersion: 1, theme: {}, player: { fullscreen: true, opens: 'load' }, brand: { name: null, logoUrl: null }, labels: { products: null, cue: null, sale: null, freeShipping: null }, videos: [] })
    expect(fromExperience(null)).toBeNull()
    expect(fromExperience('nope')).toBeNull()
  })

  it('keeps the slot the service names, and a video the service stored without a title gets an empty one', () => {
    const exp = fromExperience({ ...raw, slotId: 77, slot: { id: 77, name: 'article-196-reel-1', platform: 'web' } })!
    expect(exp.slotId).toBe(77)
    expect(exp.slot).toEqual({ id: 77, name: 'article-196-reel-1' })
    expect(fromExperience({ id: 1, draft: { videos: [{ id: 'a', title: null, mediaId: null }] } })!.draft.videos[0]).toEqual({
      id: 'a',
      title: '',
      brand: null,
      mediaId: null,
      products: [],
      cues: [],
    })
  })

  it('a video without products or cues gets empty lists, and a focal point that is not two numbers is dropped', () => {
    const exp = fromExperience({ id: 1, draft: { videos: [{ id: 'a', products: [{ productId: 1, focal: { x: 'no' } }] }] } })!
    expect(exp.draft.videos[0]).toEqual({ id: 'a', title: '', brand: null, mediaId: null, products: [{ productId: 1, imageOverrideUrl: null, focal: null }], cues: [] })
  })

  it('a stable order: newest first, the same date by id', () => {
    const list = [
      { id: 1, createdAt: '2026-11-01T00:00:00Z' },
      { id: 3, createdAt: '2026-11-05T00:00:00Z' },
      { id: 2, createdAt: '2026-11-05T00:00:00Z' },
      { id: 4, createdAt: null },
    ]
    expect([...list].sort(byExperienceNewest).map((x) => x.id)).toEqual([3, 2, 1, 4])
  })

  it('fromMedia: provider url and pending by default', () => {
    expect(fromMedia({ id: 9 })).toMatchObject({ id: 9, provider: 'url', status: 'pending', playbackUrl: null, errorText: null })
    expect(fromMedia({ id: 9, status: 'weird' })!.status).toBe('pending')
    expect(fromMedia(null)).toBeNull()
  })

  it('furtherMedia: of two readings of a media, the one further along wins', () => {
    const pending = fromMedia({ id: 9, status: 'pending' })!
    const ready = fromMedia({ id: 9, status: 'ready', playbackUrl: 'https://x/v.m3u8' })!
    expect(furtherMedia(pending, ready)).toBe(ready)
    expect(furtherMedia(ready, pending)).toBe(ready)
    expect(furtherMedia(null, pending)).toBe(pending)
    expect(furtherMedia(undefined, null)).toBeNull()
  })
})

describe('the catalogue', () => {
  const products = [
    { id: 416052, name: 'Careless tights', sku: 'CT-1', imageUrl: 'https://x/t.jpg', price: 299, currency: 'NOK' },
    { id: 416053, name: 'Careless top Été', sku: null, imageUrl: null, price: null, currency: 'NOK' },
  ].map((p) => fromCatalogProduct(p)!)

  it('fromCatalogProduct keeps what the picker shows and drops what has no id', () => {
    expect(products[0]).toEqual({ id: 416052, name: 'Careless tights', sku: 'CT-1', imageUrl: 'https://x/t.jpg', price: 299, currency: 'NOK' })
    expect(fromCatalogProduct({ id: 7 })).toEqual({ id: 7, name: '#7', sku: null, imageUrl: null, price: null, currency: '' })
    expect(fromCatalogProduct({ name: 'no id' })).toBeNull()
    expect(fromCatalogProduct(null)).toBeNull()
  })

  it('searchCatalog: every word, in the name, the sku or the id, without accents or case', () => {
    expect(searchCatalog(products, '').map((p) => p.id)).toEqual([416052, 416053])
    expect(searchCatalog(products, 'TIGHTS').map((p) => p.id)).toEqual([416052])
    expect(searchCatalog(products, 'ct-1').map((p) => p.id)).toEqual([416052])
    expect(searchCatalog(products, 'ete').map((p) => p.id)).toEqual([416053])
    expect(searchCatalog(products, 'careless top').map((p) => p.id)).toEqual([416053])
    expect(searchCatalog(products, '416053').map((p) => p.id)).toEqual([416053])
    expect(searchCatalog(products, 'shoes')).toEqual([])
  })

  it('priceLabel writes the price as the language does, and nothing without a price', () => {
    expect(priceLabel(299, 'NOK', 'en-GB')).toMatch(/299/)
    expect(priceLabel(null, 'NOK')).toBeNull()
    expect(priceLabel(10, 'not-a-currency')).toBe('10 not-a-currency')
    expect(priceLabel(10, '')).toBe('10')
  })
})

describe('the draft: normalise and check', () => {
  const video = (over: Partial<StudioVideo> = {}): StudioVideo => ({
    id: 'look-1',
    title: 'Look 1',
    mediaId: 3,
    products: [{ productId: 416052, imageOverrideUrl: null, focal: null }],
    cues: [],
    ...over,
  })
  const paths = (draft: Partial<StudioDraft>) => draftErrors(draft).map((e) => e.path)

  it('normalizeDraft: schemaVersion 1, numbers as numbers, cues by time, the focal point clamped, no empty theme values', () => {
    const out = normalizeDraft({
      theme: { '--vio-color-accent': ' #f0f ', '--vio-radius-lg': '' },
      videos: [
        {
          id: ' look-1 ',
          title: ' Look 1 ',
          mediaId: '3' as unknown as number,
          products: [
            { productId: '416052' as unknown as number, imageOverrideUrl: ' ', focal: { x: 1.4, y: -0.2 } },
            { productId: 7, imageOverrideUrl: 'https://x/a.jpg', focal: null },
          ],
          cues: [
            { productId: '7' as unknown as number, at: '9' as unknown as number },
            { productId: 416052, at: 4.5 },
            { productId: 7, at: -3 },
          ],
        },
      ],
    })
    expect(out).toEqual({
      schemaVersion: 1,
      theme: { '--vio-color-accent': '#f0f' },
      player: { fullscreen: true, opens: 'load' },
      brand: { name: null, logoUrl: null },
      labels: { products: null, cue: null, sale: null, freeShipping: null },
      videos: [
        {
          id: 'look-1',
          title: 'Look 1',
          brand: null,
          mediaId: 3,
          products: [
            { productId: 416052, imageOverrideUrl: null, focal: { x: 1, y: 0 } },
            { productId: 7, imageOverrideUrl: 'https://x/a.jpg', focal: null },
          ],
          cues: [
            { productId: 7, at: 0 },
            { productId: 416052, at: 4.5 },
            { productId: 7, at: 9 },
          ],
        },
      ],
    })
    expect(normalizeDraft({ videos: [video({ mediaId: '' as unknown as number })] }).videos[0]!.mediaId).toBeNull()
    expect(normalizeDraft(null)).toEqual({ schemaVersion: 1, theme: {}, player: { fullscreen: true, opens: 'load' }, brand: { name: null, logoUrl: null }, labels: { products: null, cue: null, sale: null, freeShipping: null }, videos: [] })
  })

  it('player.hints: the first-time hints are on unless they are turned off — only `false` is read, saved and said of a revision', () => {
    const load = { fullscreen: true, opens: 'load' }
    for (const on of [undefined, true, null, 'false', 0]) {
      expect(fromPlayer({ hints: on })).toEqual(load)
      expect('hints' in fromPlayer({ hints: on })).toBe(false)
    }
    expect(fromPlayer({ hints: false })).toEqual({ ...load, hints: false })
    expect(fromDraft({ videos: [], player: { fullscreen: false, opens: 'view', hints: false } }).player).toEqual({ fullscreen: false, opens: 'view', hints: false })
    // What is saved: turned off travels; on (said or not) does not.
    expect(normalizeDraft({ videos: [], theme: {}, schemaVersion: 1, player: { hints: false } }).player).toEqual({ ...load, hints: false })
    expect(normalizeDraft({ videos: [], theme: {}, schemaVersion: 1, player: { hints: true } }).player).toEqual(load)
    expect(normalizeDraft({ videos: [], theme: {}, schemaVersion: 1 }).player).toEqual(load)
    // A revision keeps what it went out with; the setting is not how the reel uses the screen.
    expect(fromRevision({ number: 3, player: { fullscreen: true, hints: false } }).player).toEqual({ ...load, hints: false })
    expect(playerMode(fromPlayer({ hints: false }))).toBe('load')
    // The halves an editor writes say nothing of the hints: the draft's own word holds for both.
    expect(experimentFor('load', 'off', null).variants.map((v) => 'hints' in v.player)).toEqual([false, false])
    // A half that does say (a test of the hints, set from outside) is read whole.
    expect(fromExperiment({ id: 't', variants: [{ id: 'a', weight: 50, player: {} }, { id: 'b', weight: 50, player: { hints: false } }] })!.variants[1]!.player).toEqual({ ...load, hints: false })
  })

  it('experiment: the A/B test of the player is read and saved whole — and a draft or a revision without one says nothing of it', () => {
    const wire = {
      id: 'ab-20261210-k3f9x2',
      variants: [
        { id: 'a', weight: 50, player: { fullscreen: true, opens: 'load' } },
        { id: 'b', weight: 50, player: { fullscreen: false } },
      ],
    }
    const read = {
      id: 'ab-20261210-k3f9x2',
      variants: [
        { id: 'a', weight: 50, player: { fullscreen: true, opens: 'load' } },
        { id: 'b', weight: 50, player: { fullscreen: false, opens: 'load' } },
      ],
    }
    expect(fromDraft({ videos: [], experiment: wire }).experiment).toEqual(read)
    expect(fromRevision({ number: 3, player: {}, experiment: wire }).experiment).toEqual(read)
    expect(normalizeDraft({ videos: [], theme: {}, schemaVersion: 1, experiment: { ...wire, id: ' ab-20261210-k3f9x2 ' } as never }).experiment).toEqual(read)
    // None: the key is not there at all — the service reads a draft that says nothing as «no test».
    for (const none of [undefined, null, 'split', {}, { id: 't' }, { variants: [] }]) {
      expect('experiment' in fromDraft({ videos: [], experiment: none })).toBe(false)
      expect('experiment' in fromRevision({ number: 3, experiment: none })).toBe(false)
      expect('experiment' in normalizeDraft({ videos: [], theme: {}, schemaVersion: 1, experiment: none as never })).toBe(false)
      expect(fromExperiment(none)).toBeNull()
    }
    // The draft's own player stays next to it: what the preview shows, and what readers get again when the test ends.
    expect(fromDraft({ videos: [], player: { fullscreen: true, opens: 'view' }, experiment: wire }).player).toEqual({ fullscreen: true, opens: 'view' })
  })

  it('experiment: a new test gets a new id — one the service takes and the analytics keep', () => {
    const id = newExperimentId(new Date(Date.UTC(2026, 11, 10, 9)), () => 0.5)
    expect(id).toBe('ab-20261210-iiiiii')
    const ids = new Set(Array.from({ length: 200 }, () => newExperimentId()))
    expect(ids.size).toBe(200)
    for (const one of [id, ...ids, newExperimentId(new Date(), () => 0), newExperimentId(new Date(), () => 0.999999), newExperimentId(new Date(), () => 1)]) {
      // The service: lowercase letters, digits and hyphens, 40 at most.
      expect(one).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/)
      // The collector: `[A-Za-z0-9._:-]`, 64 at most — anything else it stores empty, and the reader drops out of the test's numbers.
      expect(one).toMatch(/^[A-Za-z0-9._:-]{1,64}$/)
    }
    // The halves' ids are `a` and `b`: they fit too.
    for (const v of experimentFor('load', 'off', null).variants) expect(v.id).toMatch(/^[A-Za-z0-9._:-]{1,64}$/)
  })

  it('experiment: two halves, 50/50 — the saved test while they are its halves, another test (a new id) as soon as one is not', () => {
    expect(EXPERIMENT_DEFAULT_MODES).toEqual(['load', 'off'])
    expect((['load', 'view', 'off'] as const).map(playerOfMode)).toEqual([
      { fullscreen: true, opens: 'load' },
      { fullscreen: true, opens: 'view' },
      { fullscreen: false, opens: 'load' },
    ])
    const fresh = experimentFor('load', 'off', null, () => 'ab-1')
    expect(fresh).toEqual({
      id: 'ab-1',
      variants: [
        { id: 'a', weight: 50, player: { fullscreen: true, opens: 'load' } },
        { id: 'b', weight: 50, player: { fullscreen: false, opens: 'load' } },
      ],
    })
    expect(experimentModes(fresh)).toEqual(['load', 'off'])
    expect(experimentModes(null)).toBeNull()
    expect(experimentModes({ id: 't', variants: [fresh.variants[0]!] })).toBeNull()

    // A saved test whose «Standard» half kept another opening: it is that test as it is, not a rewritten one.
    const saved = { id: 'ab-saved', variants: [fresh.variants[0]!, { id: 'b', weight: 50, player: { fullscreen: false, opens: 'view' as const } }] }
    const again = experimentFor('load', 'off', saved, () => 'ab-2')
    expect(again).toEqual(saved)
    expect(again).not.toBe(saved)
    // Another comparison is another test: its results never land under the saved one's id.
    expect(experimentFor('load', 'view', saved, () => 'ab-2')).toMatchObject({ id: 'ab-2', variants: [{ player: { fullscreen: true, opens: 'load' } }, { player: { fullscreen: true, opens: 'view' } }] })
    expect(experimentFor('off', 'load', saved, () => 'ab-3').id).toBe('ab-3')
  })

  it('player: full screen is on unless it is turned off, in what is read and in what is saved; a revision says the one it had (ADR-0054)', () => {
    // Only an explicit false turns it off.
    expect(fromPlayer(undefined)).toEqual({ fullscreen: true, opens: 'load' })
    expect(fromPlayer({})).toEqual({ fullscreen: true, opens: 'load' })
    expect(fromPlayer({ fullscreen: 'no', opens: 'later' })).toEqual({ fullscreen: true, opens: 'load' })
    expect(fromPlayer({ opens: 'view' })).toEqual({ fullscreen: true, opens: 'view' })
    expect(fromPlayer({ fullscreen: false })).toEqual({ fullscreen: false, opens: 'load' })
    expect(fromDraft({ videos: [], player: { fullscreen: false, opens: 'view', other: 1 } }).player).toEqual({ fullscreen: false, opens: 'view' })
    // The editor shows them as one choice of three.
    expect([fromPlayer({}), fromPlayer({ opens: 'view' }), fromPlayer({ fullscreen: false, opens: 'view' })].map(playerMode)).toEqual(['load', 'view', 'off'])
    // What travels in a save keeps it, and a host's draft without it stays on.
    expect(normalizeDraft({ videos: [], player: { fullscreen: false } }).player).toEqual({ fullscreen: false, opens: 'load' })
    expect(normalizeDraft({ videos: [], player: { fullscreen: true, opens: 'view' } }).player).toEqual({ fullscreen: true, opens: 'view' })
    expect(normalizeDraft({ videos: [] }).player).toEqual({ fullscreen: true, opens: 'load' })
    // A revision: what the service said it went out with; null when it did not say.
    expect(fromRevision({ number: 3, player: { fullscreen: false } }).player).toEqual({ fullscreen: false, opens: 'load' })
    expect(fromRevision({ number: 3, player: { fullscreen: true, opens: 'view' } }).player).toEqual({ fullscreen: true, opens: 'view' })
    expect(fromRevision({ number: 3, player: {} }).player).toEqual({ fullscreen: true, opens: 'load' })
    expect(fromRevision({ number: 3 }).player).toBeNull()
  })

  it('a valid draft has no errors (an empty one too)', () => {
    expect(draftErrors({ theme: {}, videos: [] })).toEqual([])
    expect(draftErrors({ theme: { '--vio-color-accent': '#f0f' }, videos: [video({ cues: [{ productId: 416052, at: 0 }] })] })).toEqual([])
    expect(draftErrors(null)).toEqual([])
  })

  it('video ids follow the service pattern and are unique', () => {
    const bad = (id: string) => paths({ videos: [video({ id })] })
    expect(bad('')).toEqual(['videos[0].id'])
    expect(bad('Look 1')).toEqual(['videos[0].id'])
    expect(bad('-x')).toEqual(['videos[0].id'])
    expect(bad('a'.repeat(65))).toEqual(['videos[0].id'])
    expect(bad('look_1-b')).toEqual([])
    expect(draftErrors({ videos: [video(), video()] })).toEqual([
      { path: 'videos[1].id', code: 'video_id_duplicate', message: 'Another video already uses the id "look-1".', id: 'look-1' },
    ])
  })

  it('the limits (30 videos, 12 products, 60 cues), cue times, cues of a product of the video, https images, focal 0..1', () => {
    const many = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i))
    expect(paths({ videos: many(31, (i) => video({ id: `v${i}` })) })).toContain('videos')
    expect(paths({ videos: many(30, (i) => video({ id: `v${i}` })) })).not.toContain('videos')
    const products = many(13, (i) => ({ productId: i + 1, imageOverrideUrl: null, focal: null }))
    expect(paths({ videos: [video({ products })] })).toEqual(['videos[0].products'])
    expect(paths({ videos: [video({ cues: many(61, () => ({ productId: 416052, at: 1 })) })] })).toEqual(['videos[0].cues'])
    expect(paths({ videos: [video({ cues: [{ productId: 416052, at: -1 }] })] })).toEqual(['videos[0].cues[0].at'])
    expect(paths({ videos: [video({ cues: [{ productId: 416052, at: 86_401 }] })] })).toEqual(['videos[0].cues[0].at'])
    expect(paths({ videos: [video({ cues: [{ productId: 999, at: 1 }] })] })).toEqual(['videos[0].cues[0].productId'])
    expect(paths({ videos: [video({ products: [{ productId: 1, imageOverrideUrl: 'http://x/a.jpg', focal: null }] })] })).toEqual([
      'videos[0].products[0].imageOverrideUrl',
    ])
    expect(paths({ videos: [video({ products: [{ productId: 1, imageOverrideUrl: null, focal: { x: 2, y: 0 } }] })] })).toEqual([
      'videos[0].products[0].focal',
    ])
    expect(
      paths({
        videos: [
          video({
            products: [
              { productId: 1, imageOverrideUrl: null, focal: null },
              { productId: 1, imageOverrideUrl: null, focal: null },
            ],
          }),
        ],
      }),
    ).toEqual(['videos[0].products[1].productId'])
    expect(paths({ videos: [video({ products: [{ productId: 0, imageOverrideUrl: null, focal: null }] })] })).toEqual(['videos[0].products[0].productId'])
    expect(paths({ videos: [video({ title: 'x'.repeat(121) })] })).toEqual(['videos[0].title'])
    expect(STUDIO_LIMITS).toMatchObject({ videos: 30, products: 12, cues: 60, title: 120 })
  })

  it('theme tokens are --vio-* names, with values that cannot load anything or leave their declaration', () => {
    expect(draftErrors({ videos: [], theme: { '--color': 'red' } })).toEqual([
      { path: 'theme.--color', code: 'theme_name', message: 'Theme tokens start with "--vio-".' },
    ])
    expect(paths({ videos: [], theme: { '--vio-color-accent': 'url(x)' } })).toEqual(['theme.--vio-color-accent'])
    expect(paths({ videos: [], theme: { '--vio-radius-lg': '12px; }' } })).toEqual(['theme.--vio-radius-lg'])
    expect(paths({ videos: [], theme: { '--vio-font-serif': 'x'.repeat(65) } })).toEqual(['theme.--vio-font-serif'])
    const tooMany = Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`--vio-t${i}`, '1px']))
    expect(paths({ videos: [], theme: tooMany })).toEqual(['theme'])
    expect(isThemeName('--vio-reel-height')).toBe(true)
    expect(isThemeName('--vioreel')).toBe(false)
    expect(isThemeName('--vio-UPPER')).toBe(false)
    expect(isThemeValue('Georgia, serif')).toBe(true)
    expect(isThemeValue('a{b}')).toBe(false)
    expect(isThemeValue('expression(alert(1))')).toBe(false)
    expect(isThemeValue('<b>')).toBe(false)
    expect(THEME_TOKENS.map((t) => t.name)).toEqual(['--vio-color-accent', '--vio-radius-lg', '--vio-reel-height', '--vio-reel-card-width', '--vio-font-serif'])
  })

  it('the experience title: required, at most 120 characters', () => {
    expect(titleError('Winter looks')).toBeNull()
    expect(titleError('   ')).toBe('title_required')
    expect(titleError('x'.repeat(121))).toBe('title_long')
  })

  it('slugifyVideoId: from the title, in the service pattern, unique', () => {
    expect(slugifyVideoId('Look 1 — Été!')).toBe('look-1-ete')
    expect(slugifyVideoId('   ')).toBe('video')
    expect(slugifyVideoId('---')).toBe('video')
    expect(slugifyVideoId('Look 1', ['look-1'])).toBe('look-1-2')
    expect(slugifyVideoId('Look 1', ['look-1', 'look-1-2'])).toBe('look-1-3')
    expect(slugifyVideoId('x'.repeat(80)).length).toBe(64)
    expect(slugifyVideoId('x'.repeat(80), ['x'.repeat(64)]).length).toBeLessThanOrEqual(64)
  })

  it('the title of an upload: the file name made readable, only over a default title', () => {
    expect(titleFromFileName('look_otono-final.mp4')).toBe('look otono final')
    expect(titleFromFileName('clip.final.MOV')).toBe('clip final')
    expect(titleFromFileName('')).toBe('')
    expect(isDefaultVideoTitle('Video 3')).toBe(true)
    expect(isDefaultVideoTitle('  ')).toBe(true)
    expect(isDefaultVideoTitle('Look 1')).toBe(false)
  })

  it('isHttpsUrl: https only, a real URL, no spaces', () => {
    expect(isHttpsUrl('https://cdn.example.com/a.mp4')).toBe(true)
    expect(isHttpsUrl(' https://cdn.example.com/a.mp4 ')).toBe(true)
    expect(isHttpsUrl('http://cdn.example.com/a.mp4')).toBe(false)
    expect(isHttpsUrl('https://')).toBe(false)
    expect(isHttpsUrl('https://a b')).toBe(false)
    expect(isHttpsUrl('')).toBe(false)
  })
})

describe('what the service refuses, at the field it is about', () => {
  it('localErrorPath drops the service prefix', () => {
    expect(localErrorPath('draft.videos[0].id')).toBe('videos[0].id')
    expect(localErrorPath('draft.theme.--vio-x')).toBe('theme.--vio-x')
    expect(localErrorPath('draft')).toBe('')
    expect(localErrorPath('videos[1].cues')).toBe('videos[1].cues')
    expect(localErrorPath(undefined)).toBeNull()
  })

  it('errorAt: the field itself or a part of it, never an entry of a list for the list', () => {
    expect(errorAt('videos[0].id', 'videos[0].id')).toBe(true)
    expect(errorAt('videos[0].products[1].focal.x', 'videos[0].products[1].focal')).toBe(true)
    expect(errorAt('videos[0].products[1].focal.x', 'videos[0].products')).toBe(false)
    expect(errorAt('videos[10].id', 'videos[1].id')).toBe(false)
  })
})

describe('helpers of the view', () => {
  it('cueTime: m:ss with tenths when there are', () => {
    expect(cueTime(0)).toBe('0:00')
    expect(cueTime(4.5)).toBe('0:04.5')
    expect(cueTime(65)).toBe('1:05')
    expect(cueTime(-3)).toBe('0:00')
    expect(cueTime('x')).toBe('0:00')
    // A tenth that rounds up carries into the seconds (and the minutes).
    expect(cueTime(4.96)).toBe('0:05')
    expect(cueTime(59.97)).toBe('1:00')
  })

  it('activeCueProductId: the product of the last cue at or before the current time', () => {
    const cues = [
      { productId: 2, at: 10 },
      { productId: 1, at: 2 },
    ]
    expect(activeCueProductId(cues, 0)).toBeNull()
    expect(activeCueProductId(cues, 2)).toBe(1)
    expect(activeCueProductId(cues, 9.9)).toBe(1)
    expect(activeCueProductId(cues, 10)).toBe(2)
    expect(activeCueProductId([], 5)).toBeNull()
    expect(activeCueProductId(null, 5)).toBeNull()
  })

  it('mediaUsedElsewhere: another video of the draft uses the same file', () => {
    const a = { mediaId: 1 }
    const b = { mediaId: 2 }
    const c = { mediaId: '1' as unknown as number }
    const videos = [a, b, c]
    expect(mediaUsedElsewhere(videos, 1, a)).toBe(true)
    expect(mediaUsedElsewhere(videos, 2, b)).toBe(false)
    expect(mediaUsedElsewhere(videos, 9, a)).toBe(false)
    expect(mediaUsedElsewhere(null, 1)).toBe(false)
  })

  it('revisionMediaIds: the files the published revisions play', () => {
    const revisions = [
      { document: { videos: [{ id: 'a', media: { mediaId: 1 } }, { id: 'b', media: { mediaId: 2 } }] } },
      { document: { videos: [{ id: 'a', media: { mediaId: 2 } }, { id: 'c', media: {} }, 'junk'] } },
      // A summary, as the full read of the experience brings them: no document.
      { document: null },
    ]
    expect([...revisionMediaIds(revisions)].sort()).toEqual([1, 2])
    expect(revisionMediaIds(null).size).toBe(0)
  })
})

describe('the brand and the texts of a reel (Angelo, 2026-12-10)', () => {
  const none = { products: null, cue: null, sale: null, freeShipping: null }
  const video = (over: Partial<StudioVideo> = {}): StudioVideo => ({ id: 'a', title: 'A', mediaId: 1, products: [], cues: [], ...over })

  it('fromDraft: what the service does not say is null; an empty text stays empty («not shown»); a video names a brand only when it has one', () => {
    const draft = fromDraft({
      brand: { name: 'Vendela Kirsebom', logoUrl: null, colour: 'red' },
      labels: { sale: '', cue: 'Vises nå', other: 'x' },
      videos: [{ id: 'a', brand: { name: 'NUDE Beauty' } }, { id: 'b', brand: { name: null, logoUrl: null } }, { id: 'c' }],
    })
    expect(draft.brand).toEqual({ name: 'Vendela Kirsebom', logoUrl: null })
    expect(draft.labels).toEqual({ ...none, sale: '', cue: 'Vises nå' })
    expect(draft.videos.map((v) => v.brand)).toEqual([{ name: 'NUDE Beauty', logoUrl: null }, null, null])
    expect(fromBrand('x')).toEqual({ name: null, logoUrl: null })
    expect(fromLabels(null)).toEqual(none)
  })

  it('normalizeDraft: names and images trimmed, empty ones null; a text trimmed to one line, an empty one kept', () => {
    const out = normalizeDraft({
      theme: {},
      brand: { name: '  Vendela Kirsebom ', logoUrl: '  ' },
      labels: { products: '  Shop   the look ', sale: '', cue: undefined as unknown as null, freeShipping: null },
      videos: [
        video({ brand: { name: ' ', logoUrl: ' https://x/a.png ' } }),
        video({ id: 'b', brand: { name: '', logoUrl: null } }),
      ],
    })
    expect(out.brand).toEqual({ name: 'Vendela Kirsebom', logoUrl: null })
    expect(out.labels).toEqual({ products: 'Shop the look', cue: null, sale: '', freeShipping: null })
    expect(out.videos.map((v) => v.brand)).toEqual([{ name: null, logoUrl: 'https://x/a.png' }, null])
  })

  it('draftErrors: a name or a text too long, an avatar that is not https — for the reel and for a video', () => {
    const errors = draftErrors({
      theme: {},
      brand: { name: 'x'.repeat(STUDIO_LIMITS.brandName + 1), logoUrl: 'http://x/a.png' },
      labels: { ...none, sale: 'x'.repeat(STUDIO_LIMITS.label + 1), cue: 'x'.repeat(STUDIO_LIMITS.label) },
      videos: [video({ brand: { name: 'NUDE Beauty', logoUrl: 'javascript:alert(1)' } })],
    })
    expect(errors.map((e) => [e.path, e.code])).toEqual([
      ['brand.name', 'brand_name_long'],
      ['brand.logoUrl', 'image_https'],
      ['labels.sale', 'label_long'],
      ['videos[0].brand.logoUrl', 'image_https'],
    ])
    expect(draftErrors({ theme: {}, brand: { name: 'Vendela Kirsebom', logoUrl: 'https://x/a.png' }, labels: { ...none, sale: '' }, videos: [] })).toEqual([])
  })

  it('the texts, in the order the editor lists them', () => {
    expect(LABEL_KEYS).toEqual(['products', 'cue', 'sale', 'freeShipping'])
    expect(Object.keys(PLAYER_TEXTS)).toEqual([...LABEL_KEYS])
  })
})
