/**
 * Errors of the studio. The campaigns service answers every failure as
 * `{ message, code?, details? }`; `StudioError` carries that with the HTTP
 * status, so the editor can act on the code (`EXPERIENCE_STALE`,
 * `MEDIA_IN_USE`, `EDITOR_SESSION_EXPIRED`…) instead of parsing a message.
 *
 * No DOM here: the server helper (./server.ts) uses it too.
 */

export interface StudioErrorBody {
  message?: unknown
  code?: unknown
  details?: unknown
}

export class StudioError extends Error {
  /** HTTP status; 0 = the request never got an answer (network, aborted). */
  readonly status: number
  /** The service's error code, e.g. `EXPERIENCE_STALE`; null when it gave none. */
  readonly code: string | null
  /** Structured data of the error (`details.path`, `details.version`, `details.productIds`…). */
  readonly details: Record<string, unknown> | null

  constructor(status: number, body?: StudioErrorBody | string | null) {
    const b: StudioErrorBody = typeof body === 'string' ? { message: body } : (body ?? {})
    const message = typeof b.message === 'string' && b.message.trim() ? b.message : status ? `Request failed (${status})` : 'Request failed'
    super(message)
    this.name = 'StudioError'
    this.status = status
    this.code = typeof b.code === 'string' && b.code ? b.code : null
    this.details = b.details && typeof b.details === 'object' && !Array.isArray(b.details) ? (b.details as Record<string, unknown>) : null
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Any failure as a `StudioError`. A transport written by a host (the
 * dashboard's own fetch wrapper) may throw its own error class: what is read
 * from it is `status`, and `code` / `message` / `details` either on the error
 * or on its `body` (the service's JSON).
 */
export function toStudioError(e: unknown): StudioError {
  if (e instanceof StudioError) return e
  if (isRecord(e)) {
    const body = isRecord(e.body) ? e.body : {}
    const status = typeof e.status === 'number' && Number.isFinite(e.status) ? e.status : 0
    return new StudioError(status, {
      message: body.message ?? e.message,
      code: body.code ?? e.code,
      details: body.details ?? e.details,
    })
  }
  return new StudioError(0, { message: typeof e === 'string' ? e : undefined })
}

/** 409 of a save, publish or rollback: the version that was read is no longer the service's. */
export const isExperienceStale = (e: unknown): boolean => {
  const err = e == null ? null : toStudioError(e)
  return !!err && err.status === 409 && err.code === 'EXPERIENCE_STALE'
}

/** 409 of a media delete: the saved draft still uses it. */
export const isMediaInUse = (e: unknown): boolean => {
  const err = e == null ? null : toStudioError(e)
  return !!err && err.status === 409 && err.code === 'MEDIA_IN_USE'
}

/** 401 of an editor session that ran out: a new one can be asked for. */
export const isSessionExpired = (e: unknown): boolean => {
  const err = e == null ? null : toStudioError(e)
  return !!err && err.status === 401 && err.code === 'EDITOR_SESSION_EXPIRED'
}

/** The plain fields of a failure — what the `vio-studio-error` event carries. */
export interface StudioErrorInfo {
  status: number | null
  code: string | null
  message: string
  details: Record<string, unknown> | null
}

export function studioErrorOf(e: unknown): StudioErrorInfo {
  const err = toStudioError(e)
  return { status: err.status || null, code: err.code, message: err.message || 'Something went wrong', details: err.details }
}
