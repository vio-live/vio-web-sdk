/**
 * HLS for `<vio-reel>` (ADR-0042 point 6). Cloudflare Stream serves the
 * videos as HLS manifests. Apple's browsers (Safari, everything on iOS) play
 * them with their own player; the others go through `hls.js`, which is loaded
 * ONCE, from a CDN, and only when a reel is on the page — the SDK bundle does
 * not grow for pages without one. A plain file (`url` media, `.mp4`) goes
 * straight into `<video src>`.
 *
 * Why `hls.js` also where the browser says it plays HLS by itself (Chrome
 * since 142): measured on a 4G profile (2026-12-03), Chrome's own player
 * asked for the playlists, the init segments and the first segments one after
 * the other (2.9 s from the manifest to the first frame) and stayed on the
 * lowest quality for the whole video. `hls.js` asks for audio and video at
 * the same time (2.0 s) and moves up as the connection allows.
 */

/** Pinned: a `latest` could change behaviour under a page that was published once (ADR-0042 point 10). */
export const HLS_JS_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js'

export interface HlsLike {
  loadSource(url: string): void
  attachMedia(video: HTMLVideoElement): void
  destroy(): void
  /** The live configuration: `hls.js` reads it on every tick, so a change takes effect at once. */
  config?: Record<string, unknown>
  /** Stops asking for the stream, what is on its way included; what it has stays. */
  stopLoad?(): void
  /** Goes on asking, from where the video is (`-1`). */
  startLoad?(startPosition?: number): void
}

export interface HlsConstructor {
  isSupported(): boolean
  new (config?: Record<string, unknown>): HlsLike
}

/**
 * Apple's engine (Safari, and every browser on iOS): its own HLS player is
 * the good one there, and an iPhone has no Media Source for `hls.js` to use.
 */
export function isAppleEngine(): boolean {
  try {
    return typeof navigator !== 'undefined' && /apple/i.test(String(navigator.vendor ?? ''))
  } catch {
    return false
  }
}

/** Whether an HLS source in this browser goes through `hls.js` (so it is worth loading before the video is known). */
export function wantsHlsJs(video?: HTMLVideoElement | null): boolean {
  try {
    if (typeof document === 'undefined') return false
    if (isAppleEngine() && canPlayHlsNatively(video ?? document.createElement('video'))) return false
    const g = globalThis as { MediaSource?: unknown; ManagedMediaSource?: unknown }
    return typeof g.MediaSource !== 'undefined' || typeof g.ManagedMediaSource !== 'undefined'
  } catch {
    return false
  }
}

/**
 * The bandwidth `hls.js` assumes before it has measured any (bits per second);
 * it decides the quality of the FIRST segment. The start is what matters: on
 * a slow or unknown connection the first segment is the lightest one, on a
 * fast one it is a middle quality — never the heaviest. From the second
 * segment on the measured speed decides.
 */
export function startBandwidthEstimate(): number {
  try {
    const c = (navigator as { connection?: { downlink?: number; saveData?: boolean } }).connection
    const mbps = c && !c.saveData ? Number(c.downlink) : NaN
    if (Number.isFinite(mbps) && mbps >= 3) return 1_500_000
  } catch {
    /* no Network Information here */
  }
  return 400_000
}

/** The reader asked their browser to use less data (Save-Data). False where the browser does not say. */
export function savesData(): boolean {
  try {
    return (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true
  } catch {
    return false
  }
}

/** How `<vio-reel>` runs `hls.js`. */
export function hlsConfig(): Record<string, unknown> {
  return {
    maxBufferLength: 12,
    backBufferLength: 10,
    // The first segment is PLAYED. With `testBandwidth` (the default) hls.js
    // downloads the lightest first segment only to measure, throws it away and
    // downloads the first segment again in another quality: twice the wait.
    startLevel: -1,
    testBandwidth: false,
    abrEwmaDefaultEstimate: startBandwidthEstimate(),
    // Never a quality larger than the player draws.
    capLevelToPlayerSize: true,
  }
}

export const isHlsUrl = (url: string): boolean => /\.m3u8(\?|#|$)/i.test(url)

export function canPlayHlsNatively(video: HTMLVideoElement): boolean {
  try {
    return typeof video.canPlayType === 'function' && video.canPlayType('application/vnd.apple.mpegurl') !== ''
  } catch {
    return false
  }
}

let loading: Promise<HlsConstructor | null> | null = null

/** `window.Hls` once the script is there; `null` when it cannot be loaded (the reel then tries the manifest as a plain src). */
export function loadHls(url: string = HLS_JS_URL): Promise<HlsConstructor | null> {
  const w = globalThis as { Hls?: HlsConstructor; document?: Document }
  if (w.Hls) return Promise.resolve(w.Hls)
  if (loading) return loading
  if (!w.document) return Promise.resolve(null)
  loading = new Promise<HlsConstructor | null>((resolve) => {
    const script = w.document!.createElement('script')
    script.src = url
    script.async = true
    script.onload = () => resolve(w.Hls ?? null)
    script.onerror = () => {
      loading = null
      resolve(null)
    }
    w.document!.head.appendChild(script)
  })
  return loading
}

/** Tests only: forget a failed or stubbed load. */
export function resetHlsLoader(): void {
  loading = null
}

// ── The start of the stream, asked for at once ──────────────────────────────

export interface HlsStart {
  /** The audio playlist the master names as default; null when the audio is inside the video. */
  audioPlaylist: string | null
  /** The lightest video playlist. */
  videoPlaylist: string | null
}

const attr = (line: string, name: string): string | null => {
  const m = new RegExp(`(?:^|[:,])${name}=(?:"([^"]*)"|([^",]*))`).exec(line)
  return m ? (m[1] ?? m[2] ?? null) : null
}
const resolveUrl = (ref: string | null, base: string): string | null => {
  if (!ref) return null
  try {
    return new URL(ref, base).toString()
  } catch {
    return null
  }
}

/** What a master playlist says a player on a slow connection starts with: the lightest variant and the default audio. */
export function hlsStartOf(master: string, masterUrl: string): HlsStart {
  const lines = String(master ?? '').split(/\r?\n/)
  let audio: string | null = null
  let fallbackAudio: string | null = null
  let video: string | null = null
  let lightest = Infinity
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!.trim()
    if (line.startsWith('#EXT-X-MEDIA:') && attr(line, 'TYPE') === 'AUDIO') {
      const uri = attr(line, 'URI')
      if (uri && attr(line, 'DEFAULT') === 'YES') audio ??= uri
      if (uri) fallbackAudio ??= uri
    } else if (line.startsWith('#EXT-X-STREAM-INF:')) {
      const bandwidth = Number(attr(line, 'BANDWIDTH'))
      let next = i + 1
      while (next < lines.length && (lines[next]!.trim() === '' || lines[next]!.trim().startsWith('#'))) next += 1
      const uri = lines[next]?.trim()
      if (uri && Number.isFinite(bandwidth) && bandwidth < lightest) {
        lightest = bandwidth
        video = uri
      }
    }
  }
  return { audioPlaylist: resolveUrl(audio ?? fallbackAudio, masterUrl), videoPlaylist: resolveUrl(video, masterUrl) }
}

/** The init segment and the first segment a media playlist names. */
export function hlsFirstPiecesOf(playlist: string, playlistUrl: string): string[] {
  const lines = String(playlist ?? '').split(/\r?\n/)
  const out: string[] = []
  const map = lines.find((l) => l.trim().startsWith('#EXT-X-MAP:'))
  const init = resolveUrl(map ? attr(map.trim(), 'URI') : null, playlistUrl)
  if (init) out.push(init)
  const at = lines.findIndex((l) => l.trim().startsWith('#EXTINF'))
  if (at >= 0) {
    let next = at + 1
    while (next < lines.length && (lines[next]!.trim() === '' || lines[next]!.trim().startsWith('#'))) next += 1
    const first = resolveUrl(lines[next]?.trim() ?? null, playlistUrl)
    if (first) out.push(first)
  }
  return out
}

const started = new Set<string>()

/**
 * Asks for the start of an HLS stream at once, while `hls.js` is still
 * downloading: the master, the playlists and — on a slow or unknown
 * connection, where `hls.js` starts with the lightest quality — the init and
 * first segments of audio and video. They land in the browser's cache, so
 * `hls.js` finds them there instead of asking for each one after the other
 * (five steps in a row on a phone: about a second).
 *
 * Only where the video goes through `hls.js` (same requests, same cache);
 * never for the browser's own player. Once per manifest and page. Never throws.
 */
export async function prefetchHlsStart(masterUrl: string, opts: { fetch?: typeof fetch; segments?: boolean } = {}): Promise<void> {
  try {
    if (!isHlsUrl(masterUrl) || started.has(masterUrl)) return
    started.add(masterUrl)
    const doFetch = opts.fetch ?? (typeof fetch === 'function' ? fetch : null)
    if (!doFetch) return
    // As hls.js asks: CORS, no credentials — the same entry of the cache.
    const get = (url: string) => doFetch(url, { mode: 'cors', credentials: 'omit' })
    const text = async (url: string): Promise<string | null> => {
      try {
        const res = await get(url)
        return res.ok ? await res.text() : null
      } catch {
        return null
      }
    }
    const master = await text(masterUrl)
    if (!master) return
    const start = hlsStartOf(master, masterUrl)
    // On a fast connection hls.js starts higher than the lightest quality: only the audio is known for sure.
    const segments = opts.segments ?? startBandwidthEstimate() < 1_000_000
    const playlists = [start.audioPlaylist, segments ? start.videoPlaylist : null].filter((u): u is string => !!u)
    await Promise.all(
      playlists.map(async (url) => {
        const body = await text(url)
        if (!body || !segments) return
        await Promise.all(
          hlsFirstPiecesOf(body, url).map(async (piece) => {
            try {
              const res = await get(piece)
              // Read to the end: only a complete answer is kept by the cache.
              if (res.ok) await res.arrayBuffer()
            } catch {
              /* hls.js asks again */
            }
          }),
        )
      }),
    )
  } catch {
    /* a head start, never an error */
  }
}

/** Tests only. */
export function resetHlsPrefetch(): void {
  started.clear()
}

/**
 * How much of a video is downloaded ahead of where it is: `all` — as far as
 * the player wants (the video on screen); `start` — its first piece only (the
 * one after it: ready to take over, not downloaded whole); `none` — nothing
 * more, and what was on its way is dropped (a video the reader left: the
 * connection is the next one's).
 */
export type BufferMode = 'all' | 'start' | 'none'

/**
 * What `hls.js` keeps ahead for a video that only holds its start: less than
 * one piece of the stream, so exactly the first one is downloaded (about four
 * seconds) and nothing after it.
 */
export const START_ONLY_SECONDS = 2

export interface AttachedSource {
  detach(): void
  /** Who plays it: the browser's own player, or `hls.js`. */
  readonly player: 'browser' | 'hls.js'
  /**
   * Says how much is downloaded ahead from now on. Only `hls.js` obeys: the
   * browser's own player decides by itself (the reel readies it another way,
   * see `<vio-reel>`'s `prime`).
   */
  buffer(mode: BufferMode): void
}

/**
 * Puts `src` into the video: natively when the browser can, through
 * `hls.js` when it must. Resolves once the source is wired (not once it
 * plays). The returned handle undoes it — the reel detaches videos far from
 * the one on screen so a long feed does not hold every stream open.
 */
export async function attachSource(
  video: HTMLVideoElement,
  src: string,
  opts: { hlsUrl?: string; load?: typeof loadHls; buffer?: BufferMode } = {},
): Promise<AttachedSource> {
  const plain = (): AttachedSource => {
    video.src = src
    return {
      player: 'browser',
      buffer() {
        /* the browser's own player decides */
      },
      detach() {
        video.removeAttribute('src')
        try {
          video.load()
        } catch {
          /* jsdom */
        }
      },
    }
  }
  if (!isHlsUrl(src) || !wantsHlsJs(video)) return plain()
  const Hls = await (opts.load ?? loadHls)(opts.hlsUrl)
  // Without hls.js: the browser's own player when it has one, else the manifest as a plain source.
  if (!Hls || !Hls.isSupported()) return plain()
  const hls = new Hls(hlsConfig())
  // What this player keeps ahead when nobody holds it back (its own defaults fill what `hlsConfig` leaves out).
  const full = { maxBufferLength: hls.config?.maxBufferLength, maxMaxBufferLength: hls.config?.maxMaxBufferLength }
  let asking = true
  const buffer = (mode: BufferMode): void => {
    const config = hls.config
    if (!config) return
    if (mode === 'all') {
      for (const key of ['maxBufferLength', 'maxMaxBufferLength'] as const) {
        if (full[key] !== undefined) config[key] = full[key]
        else delete config[key]
      }
    } else {
      config.maxBufferLength = START_ONLY_SECONDS
      config.maxMaxBufferLength = START_ONLY_SECONDS
    }
    // A stream stopped before the player knows it would not come back when asked again:
    // only a video that already has its description is stopped (till then it holds to its start).
    const stop = mode === 'none' && video.readyState >= 1
    if (stop === !asking) return
    try {
      if (stop) hls.stopLoad?.()
      else hls.startLoad?.(-1)
      asking = !stop
    } catch {
      /* it goes on as it was */
    }
  }
  // Before the first piece is asked for: a neighbour never downloads past its start.
  if (opts.buffer === 'start') buffer('start')
  hls.loadSource(src)
  hls.attachMedia(video)
  return {
    player: 'hls.js',
    buffer,
    detach() {
      try {
        hls.destroy()
      } catch {
        /* already gone */
      }
    },
  }
}
