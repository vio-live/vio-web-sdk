/**
 * The hosts of each Vio environment. On its own (no imports) so the tiny
 * `./preload` entry can know them without pulling in the SDK.
 */

export type Environment = 'development' | 'testing' | 'production'

export interface EnvironmentUrls {
  apiBase: string
  graphQLBase: string
  eventsBase: string
  /**
   * Where campaigns publishes each surface's snapshot (config + products,
   * every ~90 s): `<snapshotBase><sha256(apiKey)[:32]>.<platform>.js`.
   * Production goes through Cloudflare (`container.vio.live`); QA's storage
   * account is not behind it, so its blob URL is used as is.
   */
  snapshotBase: string
  /**
   * Where the reels' videos are served from (Cloudflare Stream's domain of the
   * account), when the environment has one: a `<vio-reel>` opens that
   * connection before it knows which video it will play. Absent = it opens it
   * when it knows.
   */
  videoBase?: string
}

export const ENVIRONMENT_URLS: Record<Environment, EnvironmentUrls> = {
  // The Vio Backend development environment was removed on 2026-09-16; its REST
  // and events hosts now point at staging (Commerce GraphQL dev is unaffected).
  development: {
    apiBase: 'https://api-staging.vio.live',
    graphQLBase: 'https://graph-ql-dev.vio.live',
    eventsBase: 'https://events-staging.vio.live',
    snapshotBase: 'https://containerqasc.blob.core.windows.net/reachu-uploads-qa/snapshots/',
    videoBase: 'https://customer-docibe57hcyl6gbk.cloudflarestream.com',
  },
  // No separate staging GraphQL deployment yet — shares dev's.
  testing: {
    apiBase: 'https://api-staging.vio.live',
    graphQLBase: 'https://graph-ql-dev.vio.live',
    eventsBase: 'https://events-staging.vio.live',
    snapshotBase: 'https://containerqasc.blob.core.windows.net/reachu-uploads-qa/snapshots/',
    videoBase: 'https://customer-docibe57hcyl6gbk.cloudflarestream.com',
  },
  // No `videoBase` yet: video streaming is not set up in production.
  production: {
    apiBase: 'https://api.vio.live',
    graphQLBase: 'https://graph-ql.vio.live',
    eventsBase: 'https://events.vio.live',
    snapshotBase: 'https://container.vio.live/reachu-uploads-production/snapshots/',
  },
}
