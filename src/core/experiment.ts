/**
 * A/B tests of the reel's player (`experiment` of an experience, see
 * `./experience.ts`): which half a reader gets, and remembering it.
 *
 * An experience in Vio either has one fixed player, or runs a test: then
 * every reader is split between its variants, gets their variant's `player`
 * instead of the document's, and every event the reel sends for them says
 * which test and which half. The half is chosen ONCE per browser and test
 * and kept:
 *
 *   - in `localStorage`, under `vio.ab.<test id>` (the variant's id, nothing
 *     else): the same half on every page of the site and on every later
 *     visit, for as long as the test keeps that id and that variant;
 *   - where the browser keeps nothing (private modes, in-app browsers, a
 *     sandboxed frame), or while a host that asked for consent has not given
 *     it (`persist: false`), in this page's memory only: the half holds for
 *     the page view — a newer revision of the same test does not move the
 *     reader — and the next page load draws again.
 *
 * Nothing here reads the page's URL: who is in a test, and what each half
 * gets, is decided in Vio and nowhere else.
 *
 * Pure but for the storage; never throws.
 */

import type { ExperienceExperiment, ExperienceExperimentVariant, ExperiencePlayer } from './experience.js'
import { storageGet, storageRemove, storageSet } from './safe-storage.js'

/** Where a browser keeps its half of a test: `vio.ab.<test id>` → the variant's id. */
export const EXPERIMENT_STORAGE_PREFIX = 'vio.ab.'

export const experimentStorageKey = (experimentId: string): string => `${EXPERIMENT_STORAGE_PREFIX}${experimentId}`

/** The test and the half a reader is in: what their events carry (`experiment_id` / `variant_id`). */
export interface ExperimentAssignment {
  experimentId: string
  variantId: string
}

/** What a reader gets from an experience that may run a test. */
export interface ExperimentPlacement {
  /** The player for this reader: their half's, or the document's own when it runs no test. */
  player: ExperiencePlayer
  /** The test and the half; `null` when the experience runs no test. */
  assignment: ExperimentAssignment | null
}

export interface ExperimentEnvironment {
  /** A number in [0, 1) — `Math.random` unless a test gives its own. */
  random?: () => number
  /** `false`: nothing is written to the device (no consent yet); the half lives in this page's memory. */
  persist?: boolean
}

/** This page's memory: the half each test gave here, whatever the storage did with it. */
const page = new Map<string, string>()

/**
 * The variant a number in [0, 1) falls in, each variant taking its weight's
 * share in the order the test lists them (50/50: below 0.5 the first).
 */
export function pickVariant(experiment: ExperienceExperiment, roll: number): ExperienceExperimentVariant {
  const variants = experiment.variants
  const total = variants.reduce((sum, v) => sum + v.weight, 0)
  const at = (Number.isFinite(roll) ? Math.min(Math.max(roll, 0), 0.999999999) : 0) * total
  let upTo = 0
  for (const variant of variants) {
    upTo += variant.weight
    if (at < upTo) return variant
  }
  return variants[variants.length - 1]!
}

/** The half this browser already has in that test (this page's memory first, else what it stored), if the test still has it. */
export function rememberedVariant(experiment: ExperienceExperiment): ExperienceExperimentVariant | null {
  const id = page.get(experiment.id) ?? storageGet('local', experimentStorageKey(experiment.id))
  return (id && experiment.variants.find((v) => v.id === id)) || null
}

function remember(experimentId: string, variantId: string, persist: boolean): void {
  page.set(experimentId, variantId)
  // `memory: false`: this module keeps its own, also when the storage must not be written.
  if (persist) storageSet('local', experimentStorageKey(experimentId), variantId, { memory: false })
}

/** Forget this browser's half of a test: the next reader of it here is placed again. */
export function forgetVariant(experimentId: string): void {
  page.delete(experimentId)
  storageRemove('local', experimentStorageKey(experimentId))
}

/** Forget every half this browser stored (consent withdrawn); the ones of this page view stay in its memory. */
export function forgetStoredVariants(): void {
  try {
    if (typeof localStorage === 'undefined') return
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(EXPERIMENT_STORAGE_PREFIX)) keys.push(key)
    }
    for (const key of keys) localStorage.removeItem(key)
  } catch {
    /* no storage: nothing was kept */
  }
}

/**
 * Place a reader: the player they get and, when the experience runs a test,
 * the ids their events carry. No test → the document's own player. A half
 * this browser already has → that one. Otherwise one is drawn by weight and
 * kept.
 *
 * A half says how the reel uses the screen. The first-time hints are the
 * document's to turn off for everyone (`own.hints: false` holds in both
 * halves); a half says `hints: false` itself only in a test of the hints.
 */
export function placeReader(
  experiment: ExperienceExperiment | null | undefined,
  own: ExperiencePlayer,
  env: ExperimentEnvironment = {},
): ExperimentPlacement {
  if (!experiment || experiment.variants.length < 2) return { player: own, assignment: null }
  let variant = rememberedVariant(experiment)
  if (!variant) {
    let roll = 0
    try {
      roll = (env.random ?? Math.random)()
    } catch {
      /* the first half */
    }
    variant = pickVariant(experiment, roll)
  }
  // Also for a half already held: one drawn before consent is stored once the page may.
  remember(experiment.id, variant.id, env.persist !== false)
  const player = own.hints === false && variant.player.hints !== false ? { ...variant.player, hints: false } : variant.player
  return { player, assignment: { experimentId: experiment.id, variantId: variant.id } }
}

// ── One exposure per page view ─────────────────────────────────────────────

const exposed = new Set<string>()

/**
 * True the first time this page view places a reader in that test of that
 * experience — when `experiment_exposure` is sent. A newer revision of the
 * same test, or the reel mounted again on the same page, is not a second
 * exposure; another test, another experience or another page (a route change
 * of a single-page site) is a new one.
 */
export function firstExposure(experienceId: number, experimentId: string): boolean {
  let path = ''
  try {
    path = typeof location !== 'undefined' ? location.pathname : ''
  } catch {
    /* no location: one page */
  }
  const key = `${path}|${experienceId}|${experimentId}`
  if (exposed.has(key)) return false
  exposed.add(key)
  return true
}

/** Tests only: forget this page's halves and exposures. */
export function resetExperiments(): void {
  page.clear()
  exposed.clear()
}
