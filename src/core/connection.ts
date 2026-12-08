/**
 * Who goes first on the connection.
 *
 * On a phone, everything a page downloads shares one slow link. What the
 * reader is waiting for — a reel's first video frame — should not share it
 * with what the page only needs a moment later: the surface's snapshot, the
 * code of the detail, the cart and the checkout. Measured on a 4G profile
 * (2026-12-03): those downloads, started at the same time as the video's,
 * added about a second to the wait for the first frame.
 *
 * `holdConnection()` says «I need it first» and returns how to let go;
 * `whenConnectionFree()` runs something now, or once nobody holds it. A hold
 * always ends by itself after `maxMs`: this is an order of preference, never
 * a lock. The state lives on `globalThis`, so two copies of the SDK on a page
 * share it.
 *
 * On its own (no imports), like `snapshot.ts`.
 */

interface ConnectionState {
  holds: number
  waiting: Array<() => void>
}

/** How long a hold lasts when nobody lets it go. */
export const CONNECTION_HOLD_MAX_MS = 5000

function state(): ConnectionState {
  const g = globalThis as { __VIO_CONNECTION__?: ConnectionState }
  if (!g.__VIO_CONNECTION__ || !Array.isArray(g.__VIO_CONNECTION__.waiting)) g.__VIO_CONNECTION__ = { holds: 0, waiting: [] }
  return g.__VIO_CONNECTION__
}

function run(task: () => void): void {
  try {
    task()
  } catch {
    /* what waited decides; a failure there is its own */
  }
}

/** Whether something on the page asked to go first right now. */
export function connectionHeld(): boolean {
  return state().holds > 0
}

/**
 * Ask to go first. Returns the function that lets go (calling it twice counts
 * once); the hold also ends by itself after `maxMs`.
 */
export function holdConnection(maxMs: number = CONNECTION_HOLD_MAX_MS): () => void {
  const s = state()
  s.holds += 1
  let released = false
  let timer: ReturnType<typeof setTimeout> | null = null
  const release = (): void => {
    if (released) return
    released = true
    if (timer) clearTimeout(timer)
    s.holds = Math.max(0, s.holds - 1)
    if (s.holds === 0) for (const task of s.waiting.splice(0)) run(task)
  }
  timer = setTimeout(release, maxMs)
  return release
}

/** Run `task` now, or once nobody holds the connection. */
export function whenConnectionFree(task: () => void): void {
  const s = state()
  if (s.holds > 0) s.waiting.push(task)
  else run(task)
}

/** Tests only. */
export function resetConnection(): void {
  delete (globalThis as { __VIO_CONNECTION__?: ConnectionState }).__VIO_CONNECTION__
}
