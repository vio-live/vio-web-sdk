// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  attachSource,
  hlsConfig,
  hlsFirstPiecesOf,
  hlsStartOf,
  isAppleEngine,
  prefetchHlsStart,
  resetHlsPrefetch,
  savesData,
  START_ONLY_SECONDS,
  startBandwidthEstimate,
  wantsHlsJs,
  type HlsConstructor,
} from './hls.js'

/**
 * Which player a reel's video gets (hls.ts): Apple's own where it is the good
 * one, hls.js everywhere else that can run it, the plain source otherwise —
 * and how hls.js is told to start.
 */

const HLS = 'https://videos.test/abc/manifest/video.m3u8'

function browser(opts: { vendor: string; nativeHls: boolean; mse: boolean; downlink?: number; saveData?: boolean }) {
  vi.stubGlobal('navigator', {
    vendor: opts.vendor,
    ...(opts.downlink !== undefined ? { connection: { downlink: opts.downlink, saveData: opts.saveData ?? false } } : {}),
  })
  if (opts.mse) vi.stubGlobal('MediaSource', class {})
  else vi.stubGlobal('MediaSource', undefined)
  vi.stubGlobal('ManagedMediaSource', undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockImplementation((type: string) => (opts.nativeHls && /mpegurl/i.test(type) ? 'maybe' : ''))
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
}
const chrome = (over: Partial<Parameters<typeof browser>[0]> = {}) => browser({ vendor: 'Google Inc.', nativeHls: true, mse: true, ...over })
const safari = () => browser({ vendor: 'Apple Computer, Inc.', nativeHls: true, mse: true })
const iphone = () => browser({ vendor: 'Apple Computer, Inc.', nativeHls: true, mse: false })

function fakeHls(supported = true) {
  const made: Array<{
    config: Record<string, unknown>
    loadSource: ReturnType<typeof vi.fn>
    attachMedia: ReturnType<typeof vi.fn>
    destroy: ReturnType<typeof vi.fn>
    stopLoad: ReturnType<typeof vi.fn>
    startLoad: ReturnType<typeof vi.fn>
  }> = []
  class Hls {
    static isSupported() {
      return supported
    }
    loadSource = vi.fn()
    attachMedia = vi.fn()
    destroy = vi.fn()
    stopLoad = vi.fn()
    startLoad = vi.fn()
    constructor(readonly config: Record<string, unknown> = {}) {
      made.push(this)
    }
  }
  return { Hls: Hls as unknown as HlsConstructor, made }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('which player', () => {
  it('Apple browsers use their own; a browser with Media Source uses hls.js even when it says it plays HLS', () => {
    safari()
    expect(isAppleEngine()).toBe(true)
    expect(wantsHlsJs()).toBe(false)
    iphone()
    expect(wantsHlsJs()).toBe(false)
    chrome()
    expect(isAppleEngine()).toBe(false)
    expect(wantsHlsJs()).toBe(true)
    browser({ vendor: '', nativeHls: false, mse: true })
    expect(wantsHlsJs()).toBe(true)
    browser({ vendor: '', nativeHls: false, mse: false })
    expect(wantsHlsJs()).toBe(false)
  })

  it('a plain file goes straight into the video, and comes out on detach', async () => {
    chrome()
    const video = document.createElement('video')
    const load = vi.fn()
    const attached = await attachSource(video, 'https://videos.test/a.mp4', { load })
    expect(video.getAttribute('src')).toBe('https://videos.test/a.mp4')
    expect(load).not.toHaveBeenCalled()
    attached.detach()
    expect(video.hasAttribute('src')).toBe(false)
  })

  it('HLS in Chrome goes through hls.js, which plays its first segment and never a quality larger than the player', async () => {
    chrome({ downlink: 1.45 })
    const { Hls, made } = fakeHls()
    const video = document.createElement('video')
    const attached = await attachSource(video, HLS, { load: async () => Hls })
    expect(video.hasAttribute('src')).toBe(false)
    expect(made).toHaveLength(1)
    expect(made[0]!.config).toMatchObject({ startLevel: -1, testBandwidth: false, capLevelToPlayerSize: true, abrEwmaDefaultEstimate: 400_000 })
    expect(made[0]!.loadSource).toHaveBeenCalledWith(HLS)
    expect(made[0]!.attachMedia).toHaveBeenCalledWith(video)
    attached.detach()
    expect(made[0]!.destroy).toHaveBeenCalled()
  })

  it('HLS in Safari and on an iPhone is the plain source: hls.js is not even asked for', async () => {
    for (const set of [safari, iphone]) {
      set()
      const video = document.createElement('video')
      const load = vi.fn()
      await attachSource(video, HLS, { load })
      expect(video.getAttribute('src')).toBe(HLS)
      expect(load).not.toHaveBeenCalled()
    }
  })

  it('hls.js not loading, or not supported, leaves the manifest as the source (the browser\'s own player, if it has one)', async () => {
    chrome()
    const a = document.createElement('video')
    await attachSource(a, HLS, { load: async () => null })
    expect(a.getAttribute('src')).toBe(HLS)
    const b = document.createElement('video')
    await attachSource(b, HLS, { load: async () => fakeHls(false).Hls })
    expect(b.getAttribute('src')).toBe(HLS)
  })
})

describe('how far ahead a video downloads (Angelo, 2026-12-10: the next video is ready)', () => {
  it('a neighbour played by hls.js is held to its first piece before anything is asked for, and let go when it is the one on screen', async () => {
    chrome({ downlink: 10 })
    const { Hls, made } = fakeHls()
    // What hls.js would keep ahead by itself: `hlsConfig` says 12 s at least, and its own ceiling is far above.
    const ahead: Array<Record<string, unknown>> = []
    const video = document.createElement('video')
    const load = async () => {
      const Wrapped = function (this: unknown, config: Record<string, unknown>) {
        const hls = new (Hls as unknown as new (c: Record<string, unknown>) => { config: Record<string, unknown>; loadSource: ReturnType<typeof vi.fn> })({ ...config, maxMaxBufferLength: 600 })
        // At the moment the manifest is asked for the limit is already there: no piece is downloaded before it.
        hls.loadSource.mockImplementation(() => ahead.push({ ...hls.config }))
        return hls
      } as unknown as HlsConstructor
      ;(Wrapped as unknown as { isSupported: () => boolean }).isSupported = () => true
      return Wrapped
    }
    const attached = await attachSource(video, HLS, { load, buffer: 'start' })
    expect(attached.player).toBe('hls.js')
    expect(START_ONLY_SECONDS).toBeLessThan(4)
    expect(ahead).toHaveLength(1)
    expect(ahead[0]).toMatchObject({ maxBufferLength: START_ONLY_SECONDS, maxMaxBufferLength: START_ONLY_SECONDS })
    // The one on screen: back to what the player wants.
    attached.buffer('all')
    expect(made[0]!.config).toMatchObject({ maxBufferLength: 12, maxMaxBufferLength: 600 })
    // The reader moved on: it keeps what it has and asks for no more.
    attached.buffer('start')
    expect(made[0]!.config).toMatchObject({ maxBufferLength: START_ONLY_SECONDS, maxMaxBufferLength: START_ONLY_SECONDS })
  })

  it('the video on screen is attached with no limit of ours', async () => {
    chrome({ downlink: 10 })
    const { Hls, made } = fakeHls()
    const attached = await attachSource(document.createElement('video'), HLS, { load: async () => Hls })
    expect(made[0]!.config.maxBufferLength).toBe(12)
    expect(made[0]!.config.maxMaxBufferLength).toBeUndefined()
    // Held and let go again, nothing of ours is left behind.
    attached.buffer('start')
    attached.buffer('all')
    expect(made[0]!.config.maxBufferLength).toBe(12)
    expect('maxMaxBufferLength' in made[0]!.config).toBe(false)
  })

  it('a video the reader left asks for nothing more — what was on its way included — and goes on from where it is when it is wanted again', async () => {
    chrome({ downlink: 10 })
    const { Hls, made } = fakeHls()
    const video = document.createElement('video')
    let ready = 0
    Object.defineProperty(video, 'readyState', { configurable: true, get: () => ready })
    const attached = await attachSource(video, HLS, { load: async () => Hls })
    const hls = made[0]!
    // A stream stopped before the player knows it never comes back: till then it is only held to its start.
    attached.buffer('none')
    expect(hls.stopLoad).not.toHaveBeenCalled()
    expect(hls.config.maxBufferLength).toBe(START_ONLY_SECONDS)

    ready = 1
    attached.buffer('none')
    attached.buffer('none')
    expect(hls.stopLoad).toHaveBeenCalledTimes(1)
    expect(hls.startLoad).not.toHaveBeenCalled()

    // The next one again: on to its start. Then the one on screen: as far as the player wants. Asked to go on once.
    attached.buffer('start')
    expect(hls.startLoad.mock.calls).toEqual([[-1]])
    expect(hls.config.maxBufferLength).toBe(START_ONLY_SECONDS)
    attached.buffer('all')
    attached.buffer('all')
    expect(hls.startLoad).toHaveBeenCalledTimes(1)
    expect(hls.config.maxBufferLength).toBe(12)
    expect(hls.stopLoad).toHaveBeenCalledTimes(1)
  })

  it("the browser's own player is not ours to hold: the handle says who plays, and holding it changes nothing", async () => {
    iphone()
    const video = document.createElement('video')
    const attached = await attachSource(video, HLS, { load: vi.fn(), buffer: 'start' })
    expect(attached.player).toBe('browser')
    expect(() => attached.buffer('start')).not.toThrow()
    expect(() => attached.buffer('none')).not.toThrow()
    expect(() => attached.buffer('all')).not.toThrow()
    expect(video.getAttribute('src')).toBe(HLS)
  })

  it('Save-Data is read from the browser, and is «no» where the browser does not say', () => {
    chrome({ downlink: 10, saveData: true })
    expect(savesData()).toBe(true)
    chrome({ downlink: 10 })
    expect(savesData()).toBe(false)
    safari()
    expect(savesData()).toBe(false)
  })
})

describe('the first segment', () => {
  it('is the lightest on a slow, unknown or data-saving connection, and a middle quality on a fast one', () => {
    chrome({ downlink: 1.45 })
    expect(startBandwidthEstimate()).toBe(400_000)
    chrome()
    expect(startBandwidthEstimate()).toBe(400_000)
    chrome({ downlink: 10, saveData: true })
    expect(startBandwidthEstimate()).toBe(400_000)
    chrome({ downlink: 10 })
    expect(startBandwidthEstimate()).toBe(1_500_000)
    expect(hlsConfig().abrEwmaDefaultEstimate).toBe(1_500_000)
  })
})

describe('the start of the stream, asked for at once', () => {
  const BASE = 'https://videos.test/abc/manifest/'
  const MASTER = `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-INDEPENDENT-SEGMENTS
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="group_audio",NAME="original",LANGUAGE="en",DEFAULT=YES,AUTOSELECT=YES,URI="audio.m3u8"
#EXT-X-STREAM-INF:RESOLUTION=720x1280,CODECS="avc1.4d401f,mp4a.40.2",BANDWIDTH=2143216,AVERAGE-BANDWIDTH=1680323,AUDIO="group_audio"
v720.m3u8
#EXT-X-STREAM-INF:RESOLUTION=1080x1920,CODECS="avc1.4d4028,mp4a.40.2",BANDWIDTH=4305006,AUDIO="group_audio"
v1080.m3u8
#EXT-X-STREAM-INF:RESOLUTION=240x426,CODECS="avc1.42c015,mp4a.40.2",BANDWIDTH=500138,AUDIO="group_audio"
v240.m3u8
`
  const media = (dir: string) => `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-PLAYLIST-TYPE:VOD
#EXT-X-MAP:URI="../../abc/${dir}/init.mp4?p=signed"
#EXT-X-INDEPENDENT-SEGMENTS
#EXTINF:4.00000,
../../abc/${dir}/seg_1.mp4?p=signed
#EXTINF:4.00000,
../../abc/${dir}/seg_2.mp4?p=signed
`
  const answers: Record<string, string> = {
    [`${BASE}video.m3u8`]: MASTER,
    [`${BASE}audio.m3u8`]: media('audio/131'),
    [`${BASE}v240.m3u8`]: media('video/426'),
  }
  const fakeFetch = () =>
    vi.fn(async (url: string, _init?: RequestInit) => {
      const body = answers[url]
      return new Response(body ?? 'bytes', { status: 200 })
    })

  afterEach(() => resetHlsPrefetch())

  it('reads from the master the lightest variant and the default audio, and from a playlist its init and first segment', () => {
    expect(hlsStartOf(MASTER, `${BASE}video.m3u8`)).toEqual({ audioPlaylist: `${BASE}audio.m3u8`, videoPlaylist: `${BASE}v240.m3u8` })
    expect(hlsFirstPiecesOf(media('video/426'), `${BASE}v240.m3u8`)).toEqual([
      'https://videos.test/abc/video/426/init.mp4?p=signed',
      'https://videos.test/abc/video/426/seg_1.mp4?p=signed',
    ])
    // A stream with the audio inside the video, and a playlist that is not one.
    expect(hlsStartOf('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nonly.m3u8\n', `${BASE}video.m3u8`)).toEqual({ audioPlaylist: null, videoPlaylist: `${BASE}only.m3u8` })
    expect(hlsFirstPiecesOf('not a playlist', `${BASE}x.m3u8`)).toEqual([])
  })

  it('on a slow connection asks for the playlists, the init and the first segments of audio and of the lightest video — as hls.js will', async () => {
    chrome({ downlink: 1.45 })
    const doFetch = fakeFetch()
    await prefetchHlsStart(`${BASE}video.m3u8`, { fetch: doFetch as unknown as typeof fetch })
    expect(doFetch.mock.calls.map(([url]) => url).sort()).toEqual(
      [
        `${BASE}video.m3u8`,
        `${BASE}audio.m3u8`,
        `${BASE}v240.m3u8`,
        'https://videos.test/abc/audio/131/init.mp4?p=signed',
        'https://videos.test/abc/audio/131/seg_1.mp4?p=signed',
        'https://videos.test/abc/video/426/init.mp4?p=signed',
        'https://videos.test/abc/video/426/seg_1.mp4?p=signed',
      ].sort(),
    )
    for (const [, init] of doFetch.mock.calls) expect(init).toEqual({ mode: 'cors', credentials: 'omit' })
    // Once per manifest and page.
    await prefetchHlsStart(`${BASE}video.m3u8`, { fetch: doFetch as unknown as typeof fetch })
    expect(doFetch).toHaveBeenCalledTimes(7)
  })

  it('on a fast connection hls.js starts higher: only the master and the audio playlist are asked for', async () => {
    chrome({ downlink: 10 })
    const doFetch = fakeFetch()
    await prefetchHlsStart(`${BASE}video.m3u8`, { fetch: doFetch as unknown as typeof fetch })
    expect(doFetch.mock.calls.map(([url]) => url)).toEqual([`${BASE}video.m3u8`, `${BASE}audio.m3u8`])
  })

  it('a plain file is left alone, and a network that fails is not an error', async () => {
    chrome({ downlink: 1.45 })
    const doFetch = fakeFetch()
    await prefetchHlsStart('https://videos.test/a.mp4', { fetch: doFetch as unknown as typeof fetch })
    expect(doFetch).not.toHaveBeenCalled()
    const failing = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(prefetchHlsStart(`${BASE}other.m3u8`, { fetch: failing as unknown as typeof fetch })).resolves.toBeUndefined()
  })
})
