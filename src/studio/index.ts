/**
 * `@vio-live/web-sdk/studio` — the editor of Vio reel experiences (shoppable
 * video, ADR-0042) as web components.
 *
 * ONE editor for everyone who edits a reel: Vio's dashboard and a
 * publisher's CMS mount the same elements and only differ in the transport
 * they hand them.
 *
 *   import { createSessionTransport } from '@vio-live/web-sdk/studio'   // registers the elements
 *
 *   const studio = document.querySelector('vio-reel-studio')
 *   studio.transport = createSessionTransport({
 *     // The publisher's own server asks Vio for a session (studio/server) and answers { token }.
 *     session: () => fetch('/cms/vio-session', { method: 'POST' }).then((r) => r.json()),
 *   })
 *
 * Importing this entry registers `<vio-reel-studio>` and `<vio-reel-editor>`
 * (through `registerVioStudio()`, also exported). It is a separate entry on
 * purpose: none of it is in the bundles a reader's page loads.
 *
 * The server half — asking Vio for an editor session with the management key
 * — is `@vio-live/web-sdk/studio/server`, and is NOT reachable from here.
 */

import { registerVioStudio } from './elements.js'

// Register on import, as `@vio-live/web-sdk/ui` does. This call pins the registration into this entry.
registerVioStudio()

export { registerVioStudio, VioReelEditor, VioReelStudio } from './elements.js'
export type {
  StudioAction,
  StudioSavedDetail,
  StudioPublishedDetail,
  StudioDeletedDetail,
  StudioErrorDetail,
  StudioCloseDetail,
  StudioPreviewDetail,
} from './components/vio-reel-editor.js'

// Client
export {
  StudioClient,
  createSessionTransport,
  createFetchTransport,
  uploadToProvider,
  waitForMedia,
  MEDIA_POLL_MS,
  MEDIA_POLL_MAX_MS,
  type StudioTransport,
  type StudioRequest,
  type SessionTransportOptions,
  type FetchTransportOptions,
  type EditorSessionAnswer,
  type ExperienceRef,
  type CreateMediaInput,
  type WaitForMediaOptions,
  type WaitedMedia,
} from './client.js'
export {
  StudioError,
  toStudioError,
  studioErrorOf,
  isExperienceStale,
  isMediaInUse,
  isSessionExpired,
  type StudioErrorInfo,
  type StudioErrorBody,
} from './errors.js'

// The draft: model, limits, checks (pure)
export {
  STUDIO_LIMITS,
  THEME_TOKENS,
  VIDEO_ID_RE,
  THEME_NAME_RE,
  fromExperience,
  fromDraft,
  fromMedia,
  fromRevision,
  fromCatalogProduct,
  byExperienceNewest,
  byRevisionNewest,
  normalizeDraft,
  draftErrors,
  titleError,
  localErrorPath,
  slugifyVideoId,
  titleFromFileName,
  isDefaultVideoTitle,
  isHttpsUrl,
  isThemeName,
  isThemeValue,
  cueTime,
  activeCueProductId,
  mediaUsedElsewhere,
  searchCatalog,
  type DraftError,
  type DraftErrorCode,
  type ThemeTokenField,
} from './draft.js'
// The A/B test of the player: what a host that builds its own form needs to write one.
export { fromExperiment, newExperimentId, experimentModes, experimentFor, playerOfMode, EXPERIMENT_DEFAULT_MODES } from './draft.js'
export type { StudioExperiment, StudioExperimentVariant } from './types.js'
export type {
  StudioExperience,
  StudioDraft,
  StudioDraftInput,
  StudioPlayer,
  StudioOpens,
  StudioPlayerMode,
  StudioVideo,
  StudioProductRef,
  StudioCue,
  StudioFocal,
  StudioMedia,
  StudioMediaStatus,
  StudioCreatedMedia,
  StudioUploadTarget,
  StudioRevision,
  StudioSlot,
  StudioCatalogProduct,
  StudioDraftPatch,
  StudioCreateInput,
} from './types.js'

// Texts
export { STRINGS as STUDIO_STRINGS, studioLang, type StudioLang, type StudioStrings } from './i18n.js'
