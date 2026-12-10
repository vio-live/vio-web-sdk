/**
 * Every text of the studio's UI, in ONE table: English (`en`, the default)
 * and Norwegian Bokmål (`nb`). The elements take the language from their
 * `lang` attribute.
 *
 * The Norwegian is written the way a Norwegian CMS words things — short and
 * plain — not translated word by word: an experience is «en reel», a cue is
 * «et tidsmerke», the sponsor is «annonsøren».
 *
 * Adding a language: one more object of the type `StudioStrings` (TypeScript
 * says which keys are missing) and its entry in `STRINGS`.
 */

import { STUDIO_LIMITS, type DraftErrorCode } from './draft.js'
import type { StudioErrorInfo } from './errors.js'

export type StudioLang = 'en' | 'nb'

/** `nb`, `nb-NO`, `no`, `nn` → Norwegian; anything else → English. */
export function studioLang(value: unknown): StudioLang {
  const tag = String(value ?? '')
    .trim()
    .toLowerCase()
  return /^(nb|no|nn)(-|_|$)/.test(tag) ? 'nb' : 'en'
}

type ValidationCode = DraftErrorCode | 'title_required'

const en = {
  /** For dates and prices. */
  locale: 'en-GB',

  // ── Generic ──
  loading: 'Loading…',
  retry: 'Try again',
  cancel: 'Cancel',
  close: 'Close',
  back: 'Back',
  remove: 'Remove',
  done: 'Done',
  keepIt: 'Keep it',
  secondsUnit: 's',

  // ── Editor: header ──
  editorLabel: 'Experience editor',
  titleLabel: 'Experience title',
  statusDraft: 'Draft',
  statusPublished: (revision: number) => `Published · r${revision}`,
  versionHint: (version: number) => `Draft version ${version}`,
  unsaved: 'Unsaved',
  unpublishedChanges: 'Unpublished changes',
  preview: 'Preview',
  saveDraft: 'Save draft',
  saveShortcut: 'Save draft (Ctrl/⌘ S)',
  saving: 'Saving…',
  publish: 'Publish',
  publishing: 'Publishing…',
  published: 'Published',
  nothingToPublish: 'Readers already get this draft. Change something to publish again.',
  saveFirst: 'Save the draft first',
  saveHint: 'Preview and Publish use the saved draft: save first to include your changes.',

  // ── Editor: notices ──
  fixFields: 'Fix the highlighted fields first',
  draftSaved: 'Draft saved',
  publishedNotice: (revision: number) => `Published · r${revision}`,
  restoredNotice: (revision: number) => `Readers now get r${revision}`,
  staleTitle: 'Someone else changed this experience.',
  staleBody: (version: number | null) =>
    `${version === null ? 'There is a newer version.' : `It is now at version ${version}.`} Reload to get it — changes you have not saved will be lost.`,
  staleClean: 'Reload to get the latest version.',
  reload: 'Reload',
  overwrite: 'Overwrite with my changes',
  overwriteTitle: 'Overwrite the other version?',
  overwriteBody: 'What was saved since you opened this experience is replaced by your version.',
  couldntPublish: (reason: string) => `Couldn't publish: ${reason}`,
  badProducts: "The products marked in red are not in the sponsor's catalogue.",
  loadFailed: "Couldn't load this experience.",
  notFound: "Couldn't find this experience. It may have been deleted.",
  noTransport: 'The editor is not connected: set its `transport` property.',
  deletedNotice: 'This experience was deleted.',

  // ── Placement ──
  placement: 'Placement',
  placementNone: 'No placement',
  placementHint: 'Where on your pages this experience shows. One experience per placement: a new one takes the place of the one that was there.',

  // ── Videos ──
  videos: 'Videos',
  videosBlurb: (max: number) => `In the order they play. Up to ${max} videos; each needs a ready video to publish.`,
  addVideo: 'Add video',
  noVideos: 'No videos yet. Add one, then upload a file or paste a URL.',
  /** The title a new video gets. Kept in this form in every language: an upload replaces it with the file's name. */
  videoDefaultTitle: (n: number) => `Video ${n}`,
  videoLabel: (name: string) => `Video ${name}`,
  videoTitleLabel: (n: number) => `Title of video ${n}`,
  videoTitlePlaceholder: 'Video title',
  videoIdLabel: (n: number) => `Id of video ${n}`,
  editId: (n: number) => `Edit id of video ${n}`,
  idHint: 'The id names this video in links and analytics. It follows the title until you change it.',
  uploadVideo: 'Upload video',
  fileLabel: (name: string) => `Video file for ${name}`,
  pasteUrl: 'Paste URL',
  moveVideoUp: (n: number) => `Move video ${n} up`,
  moveVideoDown: (n: number) => `Move video ${n} down`,
  removeVideo: (name: string) => `Remove video ${name}`,

  // ── Media status ──
  mediaNone: 'No video',
  mediaReady: 'Ready',
  mediaPending: 'Pending…',
  mediaPreparing: 'Preparing…',
  mediaUploading: (percent: number) => `Uploading ${percent}%`,
  mediaProcessing: 'Processing…',
  mediaError: (reason: string) => `Error: ${reason}`,
  processingFailed: 'processing failed',
  stillProcessing: 'still processing after 3 minutes; reload later',
  uploadInterrupted: 'the upload was interrupted',
  videoReady: 'Video ready',
  videoLinked: 'Video linked',
  videoImporting: 'Vio is copying the video. It will be ready in a moment.',
  videoLinkedPlain: 'Video linked as a single file — streaming is not set up here, so it can stall on a slow connection.',

  // ── Paste a URL ──
  pasteTitle: 'Paste a video URL',
  pasteBlurb:
    'A video file hosted elsewhere (mp4, mov). Vio copies it and serves it as streaming, so it adapts to each reader\u2019s connection. An HLS manifest (.m3u8) is used as it is.',
  videoUrl: 'Video URL',
  posterUrl: 'Poster URL',
  posterHint: 'Optional. The still shown before playback.',
  videoUrlError: 'Enter an https URL to an mp4 or HLS manifest.',
  posterUrlError: 'The poster must be an https URL.',
  useVideo: 'Use this video',

  // ── Remove a video ──
  removeVideoTitle: 'Remove this video?',
  removeVideoBody: (name: string) => `“${name}” leaves the draft, with its products and cues.`,
  removeVideoFileFree: 'Its video file is not used by any other video: you can delete it too.',
  removeVideoFileShared: 'Its video file stays because another video uses it.',
  nothingUntilSave: 'Nothing changes until you save.',
  removeAndDeleteFile: 'Remove and delete file',
  fileDeleteFailed: (reason: string) => `Couldn't delete a video file: ${reason}`,

  // ── Selected video ──
  selectedVideo: (name: string) => `Selected video · ${name}`,
  selectVideoHint: 'Select a video to edit its products and cues.',
  playerLabel: (name: string) => `Player of ${name}`,
  playerEmpty: 'Upload a video or paste a URL to preview it here.',
  playerProcessing: 'The video is still processing…',
  playerFailed: (reason: string) => `The video failed: ${reason}`,
  processingError: 'processing error',
  timeline: 'Cue timeline',
  goToCue: (name: string, time: string) => `Go to cue ${name} at ${time}`,
  seekHint: 'Go to this moment in the video',

  // ── Products ──
  products: 'Products',
  productFallback: (id: number) => `Product #${id}`,
  inVideoNow: 'In video now',
  customImage: 'Custom image',
  notInCatalogue: "Not in the sponsor's catalogue",
  editImage: 'Edit image',
  removeProduct: (name: string) => `Remove ${name}`,
  moveProductUp: (name: string) => `Move ${name} up`,
  moveProductDown: (name: string) => `Move ${name} down`,
  imageUrlLabel: 'Replacement image URL',
  imageUrlPlaceholder: 'https://… (leave empty to use the catalogue image)',
  focalPoint: 'Focal point',
  focalSet: 'Set focal point on the image',
  focalX: 'Focal point x',
  focalY: 'Focal point y',
  focalReset: 'Reset focal point',
  searchProducts: "Search the sponsor's products…",
  searchLabel: 'Search products',
  added: 'Added',
  addProduct: (name: string) => `Add ${name}`,
  noMatch: 'No products match.',
  catalogEmpty: 'The sponsor has no products here.',
  catalogLoading: 'Loading products…',
  catalogFailed: "Couldn't load the products.",
  catalogNoChannel: 'This campaign has no sales channel for the sponsor, so there is no catalogue to pick from.',
  moreResults: (shown: number) => `Showing the first ${shown}. Search to narrow down.`,

  // ── Cues ──
  cues: 'Cues',
  cuesNeedProduct: 'Add a product first; cues point to the products of this video.',
  cueProduct: 'Product for the cue',
  addCue: 'Add cue at current time',
  cuesHint:
    'Play the video and pause where the product shows up, pick it here and add a cue. Readers see «I videoen nå» on that product from that second.',
  cueTimeLabel: (name: string) => `Cue time for ${name}`,
  removeCue: (name: string, time: string) => `Remove cue for ${name} at ${time}`,

  // ── Theme ──
  player: 'Player',
  playerBlurb: 'How the reel behaves for readers. A change reaches them when you publish, and each published revision keeps the setting it went out with, so their results can be compared.',
  playerFullscreen: 'Full screen',
  playerFullscreenText: 'The reel takes the whole screen, its videos a feed to swipe through. Readers close it to read, and can open it again from the article.',
  playerOpens: 'When it opens',
  playerOpensLoad: 'On load',
  playerOpensLoadText: 'As soon as the page loads, with the article under it.',
  playerOpensView: 'When the reader reaches it',
  playerOpensViewText: 'The reel plays in the article and takes the whole screen once the reader stops on it.',
  playerFullscreenNone: 'Standard',
  playerFullscreenNoneText: 'The reel stays in the article, its videos one below the other.',
  playerSplit: 'A/B test',
  playerSplitText:
    'Readers of the article are split in two halves, each with its own player, and the results show the halves apart. Every reader is in the test from the moment you publish, until you choose one player again.',
  splitHalf: (letter: string) => `Half ${letter}`,
  splitHalfLabel: (letter: string) => `What half ${letter} gets`,
  splitFullscreenLoad: 'Full screen (on load)',
  splitFullscreenView: 'Full screen (when reached)',
  splitStandard: 'Standard',
  splitShare: 'Readers are split 50/50, and each keeps the half they got.',
  splitNew: 'Changing what a half gets starts a new test, with results of its own.',
  splitSame: 'Both halves get the same player: there is nothing to compare.',
  splitRunning: 'An A/B test is running on this reel: readers get one of its two halves instead of this setting. The test is managed by Vio.',
  splitSummary: (a: string, b: string) => `A/B test: ${a} / ${b}`,
  playerHints: 'First-time hints',
  playerHintsText: 'Shows the reader, once, how to swipe to the next video, move through the products and open one.',
  hintsOff: 'hints off',
  fullscreenLoad: 'full screen on load',
  fullscreenView: 'full screen when reached',
  fullscreenOff: 'standard',
  brand: 'Brand',
  brandBlurb:
    'The name and the avatar readers see over the video. Leave them empty to use the brand’s own name and logo from its Vio profile — a change there reaches every reel without publishing.',
  brandName: 'Name',
  brandAvatar: 'Avatar image',
  brandAvatarPlaceholder: 'https://…',
  brandAvatarHint: 'An https image, square works best: it is shown in a circle.',
  brandFromProfile: 'From the brand’s Vio profile',
  videoBrand: 'This video is of another brand',
  videoBrandBlurb: 'Only when this video is not of the reel’s brand. Leave empty to use the reel’s.',
  videoBrandNameLabel: (name: string) => `Brand name of ${name}`,
  videoBrandAvatarLabel: (name: string) => `Avatar image of ${name}`,
  texts: 'Texts',
  textsBlurb:
    'The texts on the reel. Leave a field empty to use the player’s own, or hide a text. A product in one of the brand’s promotions shows the promotion’s title and price instead of the sale tag.',
  textLabels: {
    products: 'Over the product cards',
    cue: 'On the product the video is showing',
    sale: 'Sale tag',
    freeShipping: 'Free shipping tag',
  },
  textSaleHint: 'Write {percent} where the discount goes, e.g. “−{percent} %”.',
  textHide: 'Hide',
  textHideLabel: (name: string) => `Hide: ${name}`,
  theme: 'Theme',
  themeBlurb: 'CSS tokens the player reads. Leave a field empty to use the default.',
  themeTokens: {
    accent: 'Accent color',
    radius: 'Corner radius',
    height: 'Reel height',
    cardWidth: 'Product card width',
    serif: 'Serif font',
  },
  themeOthers: 'Other tokens in this draft (kept as they are):',

  // ── History ──
  history: 'History',
  historyBlurb: 'Published revisions',
  neverPublished: 'Never published.',
  live: 'live',
  restore: 'Restore',
  restoreRevision: (revision: number) => `Restore revision r${revision}`,
  videosCount: (n: number) => `${n} video${n === 1 ? '' : 's'}`,
  publishedByCms: 'CMS',
  publishedByVio: 'Vio',
  restoreTitle: (revision: number) => `Restore revision r${revision}?`,
  restoreBody: (date: string) => `Readers go back to what was published ${date}. The current revision stays in the history.`,
  keepCurrent: 'Keep current',
  restoring: 'Restoring…',

  // ── Publish ──
  publishTitle: 'Publish this experience?',
  publishBody: (revision: number | null) =>
    `The saved draft becomes ${revision === null ? 'a new revision' : `revision ${revision}`} and replaces what readers see. You can restore an earlier revision from History.`,
  notYet: 'Not yet',

  // ── Delete ──
  deleteExperience: 'Delete experience',
  deleteTitle: (title: string) => `Delete “${title}”?`,
  deleteBody: "It stops showing wherever it is published. This can't be undone.",
  deleteConfirm: 'Delete',
  deleting: 'Deleting…',

  // ── Leaving with unsaved changes ──
  leaveTitle: 'Leave without saving?',
  leaveBody: 'You have unsaved changes.',
  leave: 'Leave',
  stay: 'Keep editing',

  // ── Preview ──
  previewTitle: (title: string) => `Preview · ${title}`,
  previewBlurb: 'The saved draft, as readers will see it. Unsaved changes are not included.',
  previewSplit: 'A/B test — readers get one of its halves:',
  previewHalfLabel: 'The half shown',
  previewNeedsSdk:
    "The preview plays in the real reel, which needs the Vio SDK on this page: call Vio.init({ apiKey }) with the surface's public key.",
  previewLoading: 'Loading the preview…',
  previewFailed: "Couldn't load the preview.",

  // ── The list (<vio-reel-studio>) ──
  experiences: 'Experiences',
  experiencesBlurb: 'Shoppable videos of this campaign. Open one to add its videos, products and cues; readers see it once you publish.',
  newExperience: 'New experience',
  newTitleLabel: 'Title',
  newTitlePlaceholder: 'Autumn looks',
  create: 'Create experience',
  creating: 'Creating…',
  listEmpty: 'No experiences yet. Create the first one.',
  listFailed: "Couldn't load the experiences.",
  edit: 'Edit',
  editLabel: (title: string) => `Edit ${title}`,
  updated: (date: string) => `Updated ${date}`,
  untitled: 'Untitled',
  needsCampaign: 'Set `campaign-id` to create experiences.',

  // ── What the draft check says (./draft.ts → draftErrors) ──
  validation: {
    title_required: () => 'Give the experience a title.',
    title_long: () => `Keep the title under ${STUDIO_LIMITS.title} characters.`,
    brand_name_long: () => `Keep the name under ${STUDIO_LIMITS.brandName} characters.`,
    label_long: () => `Keep the text under ${STUDIO_LIMITS.label} characters.`,
    videos_max: () => `At most ${STUDIO_LIMITS.videos} videos.`,
    video_id: () => 'Use lowercase letters, digits, "-" or "_" (max 64), starting with a letter or digit.',
    video_id_duplicate: (id?: string) => `Another video already uses the id "${id ?? ''}".`,
    products_max: () => `At most ${STUDIO_LIMITS.products} products per video.`,
    product_invalid: () => 'Invalid product.',
    product_duplicate: () => 'The same product is listed twice.',
    image_https: () => 'The image must be an https URL.',
    focal_range: () => 'The focal point goes from 0 to 1.',
    cues_max: () => `At most ${STUDIO_LIMITS.cues} cues per video.`,
    cue_time: () => 'The cue time must be 0 or more seconds.',
    cue_product: () => 'The cue points to a product that is not in this video.',
    theme_max: () => `At most ${STUDIO_LIMITS.themeTokens} theme tokens.`,
    theme_name: () => 'Theme tokens start with "--vio-".',
    theme_value: () => 'The value cannot contain ";", "{", "}" or "url(", and takes up to 64 characters.',
  } as Record<ValidationCode, (id?: string) => string>,

  // ── What the service refuses, by its code (anything else: the service's own message) ──
  errors: {
    NETWORK: () => "Couldn't reach Vio. Check your connection and try again.",
    EDITOR_SESSION_EXPIRED: () => 'Your editing session has expired. Reload the page to continue.',
    EDITOR_SESSION_INVALID: () => 'Your editing session is not valid. Reload the page to continue.',
    EXPERIENCE_EMPTY: () => 'Add at least one video before publishing.',
    MEDIA_NOT_READY: (e) => `The video “${String(e.details?.videoId ?? '')}” has no ready video file yet.`,
    PRODUCT_NOT_IN_SPONSOR_CATALOG: () => "Some products are not in the sponsor's catalogue.",
    SPONSOR_MISSING_COMMERCE_KEY: () => 'This campaign has no sales channel for the sponsor, so there is no catalogue to pick from.',
    CATALOG_UNAVAILABLE: () => 'The product catalogue did not answer. Try again.',
    MEDIA_UPLOADS_NOT_CONFIGURED: () => 'Video uploads are not set up here. Paste a URL instead.',
    MEDIA_PROVIDER_UNAVAILABLE: () => 'The video service did not answer. Try again.',
    MEDIA_IN_USE: () => 'The video file is still used by the saved draft or by a published revision.',
    MEDIA_IMPORT_REFUSED: () => 'Vio could not get a video from that address. Check that the link opens the video file itself.',
    INVALID_MEDIA_URL: () => 'The video must be an https URL.',
  } as Record<string, (e: StudioErrorInfo) => string>,
}

export type StudioStrings = typeof en

const nb: StudioStrings = {
  locale: 'nb-NO',

  loading: 'Laster inn …',
  retry: 'Prøv igjen',
  cancel: 'Avbryt',
  close: 'Lukk',
  back: 'Tilbake',
  remove: 'Fjern',
  done: 'Ferdig',
  keepIt: 'Behold',
  secondsUnit: 's',

  editorLabel: 'Rediger reel',
  titleLabel: 'Tittel på reelen',
  statusDraft: 'Utkast',
  statusPublished: (revision) => `Publisert · r${revision}`,
  versionHint: (version) => `Utkast, versjon ${version}`,
  unsaved: 'Ikke lagret',
  unpublishedChanges: 'Upubliserte endringer',
  preview: 'Forhåndsvis',
  saveDraft: 'Lagre utkast',
  saveShortcut: 'Lagre utkast (Ctrl/⌘ S)',
  saving: 'Lagrer …',
  publish: 'Publiser',
  publishing: 'Publiserer …',
  published: 'Publisert',
  nothingToPublish: 'Leserne får allerede dette utkastet. Endre noe for å publisere på nytt.',
  saveFirst: 'Lagre utkastet først',
  saveHint: 'Forhåndsvisning og publisering bruker det lagrede utkastet. Lagre først for å få med endringene.',

  fixFields: 'Rett opp de markerte feltene først',
  draftSaved: 'Utkastet er lagret',
  publishedNotice: (revision) => `Publisert · r${revision}`,
  restoredNotice: (revision) => `Leserne får nå r${revision}`,
  staleTitle: 'Noen andre har endret denne reelen.',
  staleBody: (version) =>
    `${version === null ? 'Det finnes en nyere versjon.' : `Den er nå på versjon ${version}.`} Last inn på nytt for å hente den – endringer du ikke har lagret, går tapt.`,
  staleClean: 'Last inn på nytt for å hente siste versjon.',
  reload: 'Last inn på nytt',
  overwrite: 'Overskriv med mine endringer',
  overwriteTitle: 'Overskrive den andre versjonen?',
  overwriteBody: 'Det som er lagret siden du åpnet reelen, erstattes av din versjon.',
  couldntPublish: (reason) => `Kunne ikke publisere: ${reason}`,
  badProducts: 'Produktene som er markert i rødt, finnes ikke i annonsørens katalog.',
  loadFailed: 'Kunne ikke laste inn reelen.',
  notFound: 'Fant ikke denne reelen. Den kan være slettet.',
  noTransport: 'Editoren er ikke koblet til: sett egenskapen `transport`.',
  deletedNotice: 'Reelen er slettet.',

  placement: 'Plassering',
  placementNone: 'Ingen plassering',
  placementHint: 'Hvor på sidene dine reelen vises. Én reel per plassering – en ny tar plassen til den som sto der.',

  videos: 'Videoer',
  videosBlurb: (max) => `I den rekkefølgen de spilles av. Opptil ${max} videoer. Hver må ha en ferdig video før du kan publisere.`,
  addVideo: 'Legg til video',
  noVideos: 'Ingen videoer ennå. Legg til en, og last opp en fil eller lim inn en lenke.',
  videoDefaultTitle: (n) => `Video ${n}`,
  videoLabel: (name) => `Video ${name}`,
  videoTitleLabel: (n) => `Tittel på video ${n}`,
  videoTitlePlaceholder: 'Tittel på videoen',
  videoIdLabel: (n) => `Id for video ${n}`,
  editId: (n) => `Endre id for video ${n}`,
  idHint: 'Id-en brukes i lenker og statistikk. Den følger tittelen til du endrer den selv.',
  uploadVideo: 'Last opp video',
  fileLabel: (name) => `Videofil for ${name}`,
  pasteUrl: 'Lim inn lenke',
  moveVideoUp: (n) => `Flytt video ${n} opp`,
  moveVideoDown: (n) => `Flytt video ${n} ned`,
  removeVideo: (name) => `Fjern video ${name}`,

  mediaNone: 'Ingen video',
  mediaReady: 'Klar',
  mediaPending: 'Venter …',
  mediaPreparing: 'Forbereder …',
  mediaUploading: (percent) => `Laster opp ${percent} %`,
  mediaProcessing: 'Behandles …',
  mediaError: (reason) => `Feil: ${reason}`,
  processingFailed: 'behandlingen feilet',
  stillProcessing: 'behandles fortsatt etter 3 minutter – last inn på nytt senere',
  uploadInterrupted: 'opplastingen ble avbrutt',
  videoReady: 'Videoen er klar',
  videoLinked: 'Videoen er lagt til',
  videoImporting: 'Vio kopierer videoen. Den er klar om et øyeblikk.',
  videoLinkedPlain: 'Videoen er lagt til som én fil – strømming er ikke satt opp her, så den kan hakke på en treg tilkobling.',

  pasteTitle: 'Lim inn lenke til en video',
  pasteBlurb:
    'En videofil som ligger et annet sted (mp4, mov). Vio kopierer den og leverer den som strømming, så den tilpasser seg tilkoblingen til hver leser. Et HLS-manifest (.m3u8) brukes som det er.',
  videoUrl: 'Lenke til videoen',
  posterUrl: 'Lenke til forsidebilde',
  posterHint: 'Valgfritt. Bildet som vises før videoen starter.',
  videoUrlError: 'Skriv inn en https-lenke til en mp4-fil eller et HLS-manifest.',
  posterUrlError: 'Forsidebildet må være en https-lenke.',
  useVideo: 'Bruk denne videoen',

  removeVideoTitle: 'Fjerne denne videoen?',
  removeVideoBody: (name) => `«${name}» fjernes fra utkastet, sammen med produktene og tidsmerkene.`,
  removeVideoFileFree: 'Videofilen brukes ikke av andre videoer, så du kan slette den også.',
  removeVideoFileShared: 'Videofilen blir liggende fordi en annen video bruker den.',
  nothingUntilSave: 'Ingenting endres før du lagrer.',
  removeAndDeleteFile: 'Fjern og slett filen',
  fileDeleteFailed: (reason) => `Kunne ikke slette en videofil: ${reason}`,

  selectedVideo: (name) => `Valgt video · ${name}`,
  selectVideoHint: 'Velg en video for å redigere produktene og tidsmerkene.',
  playerLabel: (name) => `Avspiller for ${name}`,
  playerEmpty: 'Last opp en video eller lim inn en lenke for å se den her.',
  playerProcessing: 'Videoen behandles fortsatt …',
  playerFailed: (reason) => `Videoen feilet: ${reason}`,
  processingError: 'feil under behandling',
  timeline: 'Tidslinje',
  goToCue: (name, time) => `Gå til ${name} ved ${time}`,
  seekHint: 'Gå til dette tidspunktet i videoen',

  products: 'Produkter',
  productFallback: (id) => `Produkt #${id}`,
  inVideoNow: 'I videoen nå',
  customImage: 'Eget bilde',
  notInCatalogue: 'Ikke i annonsørens katalog',
  editImage: 'Endre bilde',
  removeProduct: (name) => `Fjern ${name}`,
  moveProductUp: (name) => `Flytt ${name} opp`,
  moveProductDown: (name) => `Flytt ${name} ned`,
  imageUrlLabel: 'Lenke til eget bilde',
  imageUrlPlaceholder: 'https://… (la stå tomt for å bruke katalogbildet)',
  focalPoint: 'Fokuspunkt',
  focalSet: 'Velg fokuspunkt i bildet',
  focalX: 'Fokuspunkt x',
  focalY: 'Fokuspunkt y',
  focalReset: 'Nullstill fokuspunktet',
  searchProducts: 'Søk i annonsørens produkter …',
  searchLabel: 'Søk i produkter',
  added: 'Lagt til',
  addProduct: (name) => `Legg til ${name}`,
  noMatch: 'Ingen produkter passer.',
  catalogEmpty: 'Annonsøren har ingen produkter her.',
  catalogLoading: 'Laster inn produkter …',
  catalogFailed: 'Kunne ikke laste inn produktene.',
  catalogNoChannel: 'Kampanjen har ingen salgskanal for annonsøren, så det finnes ingen katalog å velge fra.',
  moreResults: (shown) => `Viser de ${shown} første. Søk for å finne flere.`,

  cues: 'Tidsmerker',
  cuesNeedProduct: 'Legg til et produkt først. Tidsmerkene viser til produktene i denne videoen.',
  cueProduct: 'Produkt for tidsmerket',
  addCue: 'Legg til tidsmerke her',
  cuesHint:
    'Spill av videoen og stopp der produktet dukker opp. Velg produktet her og legg til et tidsmerke. Leserne ser «I videoen nå» på produktet fra det sekundet.',
  cueTimeLabel: (name) => `Tidspunkt for ${name}`,
  removeCue: (name, time) => `Fjern tidsmerket for ${name} ved ${time}`,

  player: 'Spiller',
  playerBlurb: 'Hvordan reelen oppfører seg for leserne. En endring når dem når du publiserer, og hver publiserte versjon beholder innstillingen den gikk ut med, slik at resultatene kan sammenlignes.',
  playerFullscreen: 'Fullskjerm',
  playerFullscreenText: 'Reelen tar hele skjermen, med videoene som en feed å sveipe i. Leserne lukker den for å lese, og kan åpne den igjen fra artikkelen.',
  playerOpens: 'Når den åpnes',
  playerOpensLoad: 'Når siden lastes',
  playerOpensLoadText: 'Så snart siden er lastet, med artikkelen under.',
  playerOpensView: 'Når leseren kommer til den',
  playerOpensViewText: 'Reelen spilles i artikkelen og tar hele skjermen når leseren stopper ved den.',
  playerFullscreenNone: 'Standard',
  playerFullscreenNoneText: 'Reelen blir i artikkelen, med videoene under hverandre.',
  playerSplit: 'A/B-test',
  playerSplitText:
    'Leserne av artikkelen deles i to halvdeler, hver med sin spiller, og resultatene viser halvdelene hver for seg. Alle lesere er med i testen fra du publiserer, til du velger én spiller igjen.',
  splitHalf: (letter) => `Halvdel ${letter}`,
  splitHalfLabel: (letter) => `Hva halvdel ${letter} får`,
  splitFullscreenLoad: 'Fullskjerm (når siden lastes)',
  splitFullscreenView: 'Fullskjerm (når leseren kommer til den)',
  splitStandard: 'Standard',
  splitShare: 'Leserne deles 50/50, og hver beholder halvdelen sin.',
  splitNew: 'Endrer du hva en halvdel får, starter en ny test med egne resultater.',
  splitSame: 'Begge halvdelene får samme spiller: det er ingenting å sammenligne.',
  splitRunning: 'Det kjører en A/B-test på denne reelen: leserne får en av de to halvdelene i stedet for denne innstillingen. Testen styres av Vio.',
  splitSummary: (a, b) => `A/B-test: ${a} / ${b}`,
  playerHints: 'Tips første gang',
  playerHintsText: 'Viser leseren, én gang, hvordan man sveiper til neste video, blar i produktene og åpner ett.',
  hintsOff: 'uten tips',
  fullscreenLoad: 'fullskjerm ved lasting',
  fullscreenView: 'fullskjerm når leseren kommer til den',
  fullscreenOff: 'standard',
  brand: 'Merke',
  brandBlurb:
    'Navnet og avataren leserne ser over videoen. La dem stå tomme for å bruke merkets eget navn og logo fra Vio-profilen – en endring der når alle reels uten publisering.',
  brandName: 'Navn',
  brandAvatar: 'Avatarbilde',
  brandAvatarPlaceholder: 'https://…',
  brandAvatarHint: 'Et https-bilde, helst kvadratisk: det vises i en sirkel.',
  brandFromProfile: 'Fra merkets Vio-profil',
  videoBrand: 'Denne videoen er fra et annet merke',
  videoBrandBlurb: 'Bare når denne videoen ikke er fra reelens merke. La stå tomt for å bruke reelens.',
  videoBrandNameLabel: (name) => `Merkenavn for ${name}`,
  videoBrandAvatarLabel: (name) => `Avatarbilde for ${name}`,
  texts: 'Tekster',
  textsBlurb:
    'Tekstene på reelen. La et felt stå tomt for å bruke spillerens egen tekst, eller skjul en tekst. Et produkt i en av merkets kampanjer viser kampanjens tittel og pris i stedet for salgsmerket.',
  textLabels: {
    products: 'Over produktkortene',
    cue: 'På produktet videoen viser',
    sale: 'Salgsmerke',
    freeShipping: 'Merke for fri frakt',
  },
  textSaleHint: 'Skriv {percent} der rabatten skal stå, f.eks. «−{percent} %».',
  textHide: 'Skjul',
  textHideLabel: (name) => `Skjul: ${name}`,
  theme: 'Utseende',
  themeBlurb: 'CSS-variabler som spilleren bruker. La et felt stå tomt for å bruke standardverdien.',
  themeTokens: {
    accent: 'Aksentfarge',
    radius: 'Hjørneradius',
    height: 'Høyde på reelen',
    cardWidth: 'Bredde på produktkortene',
    serif: 'Seriffskrift',
  },
  themeOthers: 'Andre variabler i utkastet (beholdes som de er):',

  history: 'Historikk',
  historyBlurb: 'Publiserte versjoner',
  neverPublished: 'Aldri publisert.',
  live: 'aktiv',
  restore: 'Gjenopprett',
  restoreRevision: (revision) => `Gjenopprett versjon r${revision}`,
  videosCount: (n) => `${n} ${n === 1 ? 'video' : 'videoer'}`,
  publishedByCms: 'CMS',
  publishedByVio: 'Vio',
  restoreTitle: (revision) => `Gjenopprette versjon r${revision}?`,
  restoreBody: (date) => `Leserne får tilbake det som ble publisert ${date}. Den nåværende versjonen blir liggende i historikken.`,
  keepCurrent: 'Behold nåværende',
  restoring: 'Gjenoppretter …',

  publishTitle: 'Publisere denne reelen?',
  publishBody: (revision) =>
    `Det lagrede utkastet blir ${revision === null ? 'en ny versjon' : `versjon ${revision}`} og erstatter det leserne ser. Du kan gjenopprette en tidligere versjon fra Historikk.`,
  notYet: 'Ikke ennå',

  deleteExperience: 'Slett reelen',
  deleteTitle: (title) => `Slette «${title}»?`,
  deleteBody: 'Den forsvinner fra alle steder den er publisert. Dette kan ikke angres.',
  deleteConfirm: 'Slett',
  deleting: 'Sletter …',

  leaveTitle: 'Forlate uten å lagre?',
  leaveBody: 'Du har endringer som ikke er lagret.',
  leave: 'Forlat',
  stay: 'Fortsett å redigere',

  previewTitle: (title) => `Forhåndsvisning · ${title}`,
  previewBlurb: 'Det lagrede utkastet, slik leserne vil se det. Endringer som ikke er lagret, er ikke med.',
  previewSplit: 'A/B-test — leserne får en av halvdelene:',
  previewHalfLabel: 'Halvdelen som vises',
  previewNeedsSdk:
    'Forhåndsvisningen bruker den ekte reelen, som trenger Vio SDK på denne siden: kall Vio.init({ apiKey }) med den offentlige nøkkelen.',
  previewLoading: 'Laster inn forhåndsvisningen …',
  previewFailed: 'Kunne ikke laste inn forhåndsvisningen.',

  experiences: 'Reels',
  experiencesBlurb: 'Shoppbare videoer i denne kampanjen. Åpne en for å legge til videoer, produkter og tidsmerker. Leserne ser den når du publiserer.',
  newExperience: 'Ny reel',
  newTitleLabel: 'Tittel',
  newTitlePlaceholder: 'Høstens antrekk',
  create: 'Opprett reel',
  creating: 'Oppretter …',
  listEmpty: 'Ingen reels ennå. Opprett den første.',
  listFailed: 'Kunne ikke laste inn reels.',
  edit: 'Rediger',
  editLabel: (title) => `Rediger ${title}`,
  updated: (date) => `Oppdatert ${date}`,
  untitled: 'Uten tittel',
  needsCampaign: 'Sett `campaign-id` for å opprette reels.',

  validation: {
    title_required: () => 'Gi reelen en tittel.',
    title_long: () => `Hold tittelen under ${STUDIO_LIMITS.title} tegn.`,
    brand_name_long: () => `Hold navnet under ${STUDIO_LIMITS.brandName} tegn.`,
    label_long: () => `Hold teksten under ${STUDIO_LIMITS.label} tegn.`,
    videos_max: () => `Maks ${STUDIO_LIMITS.videos} videoer.`,
    video_id: () => 'Bruk små bokstaver, tall, «-» eller «_» (maks 64 tegn), og start med en bokstav eller et tall.',
    video_id_duplicate: (id) => `En annen video bruker allerede id-en «${id ?? ''}».`,
    products_max: () => `Maks ${STUDIO_LIMITS.products} produkter per video.`,
    product_invalid: () => 'Ugyldig produkt.',
    product_duplicate: () => 'Samme produkt er lagt til to ganger.',
    image_https: () => 'Bildet må være en https-lenke.',
    focal_range: () => 'Fokuspunktet går fra 0 til 1.',
    cues_max: () => `Maks ${STUDIO_LIMITS.cues} tidsmerker per video.`,
    cue_time: () => 'Tidspunktet må være 0 sekunder eller mer.',
    cue_product: () => 'Tidsmerket viser til et produkt som ikke er i denne videoen.',
    theme_max: () => `Maks ${STUDIO_LIMITS.themeTokens} variabler.`,
    theme_name: () => 'Variabler starter med «--vio-».',
    theme_value: () => 'Verdien kan ikke inneholde «;», «{», «}» eller «url(», og kan ha opptil 64 tegn.',
  },

  errors: {
    NETWORK: () => 'Fikk ikke kontakt med Vio. Sjekk nettforbindelsen og prøv igjen.',
    EDITOR_SESSION_EXPIRED: () => 'Økten er utløpt. Last inn siden på nytt for å fortsette.',
    EDITOR_SESSION_INVALID: () => 'Økten er ikke gyldig. Last inn siden på nytt for å fortsette.',
    EXPERIENCE_EMPTY: () => 'Legg til minst én video før du publiserer.',
    MEDIA_NOT_READY: (e) => `Videoen «${String(e.details?.videoId ?? '')}» har ingen ferdig videofil ennå.`,
    PRODUCT_NOT_IN_SPONSOR_CATALOG: () => 'Noen produkter finnes ikke i annonsørens katalog.',
    SPONSOR_MISSING_COMMERCE_KEY: () => 'Kampanjen har ingen salgskanal for annonsøren, så det finnes ingen katalog å velge fra.',
    CATALOG_UNAVAILABLE: () => 'Produktkatalogen svarte ikke. Prøv igjen.',
    MEDIA_UPLOADS_NOT_CONFIGURED: () => 'Opplasting av video er ikke satt opp her. Lim inn en lenke i stedet.',
    MEDIA_PROVIDER_UNAVAILABLE: () => 'Videotjenesten svarte ikke. Prøv igjen.',
    MEDIA_IN_USE: () => 'Videofilen brukes fortsatt av det lagrede utkastet eller av en publisert versjon.',
    MEDIA_IMPORT_REFUSED: () => 'Vio kunne ikke hente en video fra den adressen. Sjekk at lenken åpner selve videofilen.',
    INVALID_MEDIA_URL: () => 'Videoen må være en https-lenke.',
  },
}

export const STRINGS: Record<StudioLang, StudioStrings> = { en, nb }

export const studioStrings = (lang: unknown): StudioStrings => STRINGS[studioLang(lang)]

/** What to tell the editor about a failure: the table's words for a known code, else the service's own message. */
export function errorText(t: StudioStrings, error: StudioErrorInfo): string {
  const known = error.code ? t.errors[error.code] : undefined
  return known ? known(error) : error.message
}

/** A date and time as the language writes it; '' when there is none. */
export function dateTimeText(t: StudioStrings, iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(ms)) return ''
  try {
    return new Intl.DateTimeFormat(t.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms))
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
  }
}
