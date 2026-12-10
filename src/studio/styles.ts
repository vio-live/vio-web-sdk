/**
 * The look of the studio: neutral and compact, so it sits inside a
 * publisher's CMS or Vio's dashboard without shouting. Colours, font, radius
 * and spacing come from the SDK's `--vio-*` tokens when the page has them
 * (`applyVioTheme`), with plain fallbacks when it does not — the studio never
 * injects tokens itself.
 *
 * The layout answers to the width of the ELEMENT, not of the window
 * (container queries): one column from ~360 px, two from 760 px.
 *
 * Studio-only knobs: `--vio-studio-accent` (primary buttons; default the text
 * colour), `--vio-studio-danger`, `--vio-studio-ok`, `--vio-studio-z` (the
 * dialogs' and the preview's stacking level, default 10000).
 */

import { css } from 'lit'

export const studioStyles = css`
  :host {
    display: block;
    box-sizing: border-box;
    width: 100%;
    font-family: var(--vio-font-sans, -apple-system, 'Helvetica Neue', Arial, sans-serif);
    font-size: 14px;
    line-height: 1.4;
    color: var(--vio-color-text, #0a0a0a);
    --_text: var(--vio-color-text, #0a0a0a);
    --_muted: var(--vio-color-text-secondary, #666);
    --_faint: var(--vio-color-text-tertiary, #999);
    --_surface: var(--vio-color-surface, #fff);
    --_surface-2: var(--vio-color-surface-muted, #f2f2f2);
    --_hover: var(--vio-color-surface-hover, #fafafa);
    --_border: var(--vio-color-border, #e5e5e5);
    --_border-strong: var(--vio-color-border-default, #ccc);
    --_accent: var(--vio-studio-accent, var(--vio-color-text, #0a0a0a));
    --_on-accent: var(--vio-color-text-on-primary, #fff);
    --_mark: var(--vio-color-accent, #c14a3b);
    --_danger: var(--vio-studio-danger, #b3261e);
    --_ok: var(--vio-studio-ok, #1a7f4b);
    --_radius: var(--vio-radius-lg, 8px);
    --_radius-sm: var(--vio-radius-md, 4px);
    --_gap: var(--vio-space-md, 16px);
    --_gap-sm: var(--vio-space-sm, 8px);
  }
  :host([hidden]) { display: none; }
  *, *::before, *::after { box-sizing: border-box; }

  .root { container-type: inline-size; display: flex; flex-direction: column; gap: var(--_gap); min-width: 0; }
  .empty { margin: 0; padding: 24px 0; color: var(--_muted); text-align: center; }
  .empty p { margin: 0 0 12px; }

  h2, h3, p { margin: 0; }
  h2 { font-size: 13px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
  h3 { font-size: 12px; font-weight: 600; color: var(--_muted); }
  .count { font-weight: 400; color: var(--_faint); }
  .muted, .hint { color: var(--_muted); font-size: 12px; }
  .mono { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* ── Controls ── */
  button, input, select { font: inherit; color: inherit; }
  :focus-visible { outline: 2px solid var(--_text); outline-offset: 2px; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 32px; padding: 4px 12px; border: 1px solid var(--_border-strong); border-radius: var(--_radius-sm);
    background: var(--_surface); cursor: pointer; white-space: nowrap; font-size: 13px;
  }
  .btn:hover:not(:disabled) { background: var(--_hover); }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn.primary { background: var(--_accent); border-color: var(--_accent); color: var(--_on-accent); }
  .btn.primary:hover:not(:disabled) { background: var(--_accent); opacity: 0.88; }
  .btn.danger { border-color: var(--_danger); color: var(--_danger); }
  .btn.ghost { border-color: transparent; background: transparent; }
  .btn.ghost:hover:not(:disabled) { background: var(--_surface-2); }
  .btn.small { min-height: 26px; padding: 2px 8px; font-size: 12px; }
  .btn.icon { min-width: 26px; min-height: 26px; padding: 0 4px; }
  .link { border: 0; background: none; padding: 0; cursor: pointer; color: var(--_muted); text-decoration: underline; text-underline-offset: 2px; font-size: 12px; }
  .link:hover { color: var(--_text); }
  input[type='text'], input[type='url'], input[type='number'], input[type='search'], select {
    width: 100%; min-height: 32px; padding: 4px 8px; border: 1px solid var(--_border-strong); border-radius: var(--_radius-sm);
    background: var(--_surface); min-width: 0;
  }
  input[aria-invalid='true'] { border-color: var(--_danger); }
  input::placeholder { color: var(--_faint); }
  label.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--_muted); min-width: 0; }
  label.field > span:first-child { font-weight: 600; }
  .field-error { color: var(--_danger); font-size: 12px; margin-top: 2px; }
  label.check { display: flex; align-items: flex-start; gap: 10px; cursor: pointer; }
  label.check input { margin: 3px 0 0; flex: none; }
  label.check > span { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  label.check .check-title { font-weight: 600; }
  label.check .muted { font-size: 12px; }
  .choices { display: grid; gap: 12px; }
  /* What a choice opens into: when full screen opens, the two halves of an A/B test. */
  .choice { display: grid; gap: 10px; min-width: 0; }
  .choices.sub { margin-left: 26px; gap: 8px; }
  .choices.sub .row.halves { align-items: flex-end; }
  .choices.sub .row.halves label.field { flex: 1 1 180px; }
  [data-preview-halves] { margin: 0 0 10px; align-items: center; }
  /* A switch under the choices of a section, apart from them. */
  label.check.hints { margin-top: var(--_gap); padding-top: var(--_gap); border-top: 1px solid var(--_border); }
  [data-preview-halves] .btn[aria-pressed='true'] { border-color: var(--_text); font-weight: 600; }

  /* ── Sections ── */
  .section { border: 1px solid var(--_border); border-radius: var(--_radius); background: var(--_surface); padding: var(--_gap); min-width: 0; }
  .section-head { display: flex; align-items: center; justify-content: space-between; gap: var(--_gap-sm); flex-wrap: wrap; margin-bottom: 4px; }
  .section-blurb { color: var(--_muted); font-size: 12px; margin-bottom: 12px; }
  /* A text of the reel: its field, and «Hide» beside it. */
  .text-row { display: flex; align-items: flex-end; gap: 12px; min-width: 0; }
  .text-row label.field { flex: 1; }
  .text-row label.hide { display: inline-flex; align-items: center; gap: 6px; padding-bottom: 8px; font-size: 12px; color: var(--_muted); white-space: nowrap; cursor: pointer; }
  .text-row label.hide input { margin: 0; }
  .brand-row { display: flex; align-items: flex-start; gap: 12px; min-width: 0; }
  .brand-row .theme-grid { flex: 1; min-width: 0; }
  .avatar-preview { flex: none; width: 44px; height: 44px; margin-top: 18px; border-radius: 50%; overflow: hidden; background: var(--_line, #e5e5e5); }
  .avatar-preview img { display: block; width: 100%; height: 100%; object-fit: cover; }
  details.video-brand { margin-top: 12px; }
  details.video-brand > summary { cursor: pointer; font-size: 12px; font-weight: 600; }
  details.video-brand .section-blurb { margin: 8px 0; }
  details.section > summary { cursor: pointer; font-size: 13px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
  details.section[open] > summary { margin-bottom: 12px; }

  /* ── Header bar ── */
  .bar { display: flex; flex-wrap: wrap; align-items: flex-start; gap: var(--_gap-sm) var(--_gap); }
  .bar-main { flex: 1 1 240px; min-width: 0; }
  .bar-title { display: flex; flex-wrap: wrap; align-items: center; gap: var(--_gap-sm); }
  .title-input { flex: 1 1 200px; max-width: 420px; font-size: 17px !important; font-weight: 600; }
  .bar-actions { display: flex; flex-wrap: wrap; gap: var(--_gap-sm); }
  .badge {
    display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--_border-strong);
    font-size: 11px; white-space: nowrap; color: var(--_muted); background: var(--_surface);
  }
  .badge.live, .badge.ok { border-color: var(--_ok); color: var(--_ok); }
  .badge.warn { border-color: var(--_mark); color: var(--_mark); }
  .badge.bad { border-color: var(--_danger); color: var(--_danger); white-space: normal; }
  .badge.now { border-color: var(--_mark); background: var(--_mark); color: var(--_on-accent); font-weight: 600; text-transform: uppercase; font-size: 9px; }

  /* ── Notices ── */
  .notice { padding: 10px 12px; border: 1px solid var(--_border-strong); border-radius: var(--_radius-sm); background: var(--_surface-2); font-size: 13px; }
  .notice.error { border-color: var(--_danger); background: var(--_surface); }
  .notice.warn { border-color: var(--_mark); background: var(--_surface); }
  .notice-actions { display: flex; flex-wrap: wrap; gap: var(--_gap-sm); margin-top: 8px; }
  .status { min-height: 0; font-size: 12px; color: var(--_ok); }
  .status.error { color: var(--_danger); }
  .status:empty { display: none; }

  /* ── Two columns from 760 px of the element ── */
  .cols { display: grid; gap: var(--_gap); grid-template-columns: minmax(0, 1fr); align-items: start; }
  @container (min-width: 760px) {
    .cols { grid-template-columns: minmax(260px, 4fr) minmax(0, 8fr); }
  }

  /* ── Videos ── */
  .videos { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--_gap-sm); }
  .video { display: flex; gap: 10px; align-items: flex-start; padding: 10px; border: 1px solid var(--_border); border-radius: var(--_radius-sm); min-width: 0; }
  .video[data-selected] { border-color: var(--_text); background: var(--_hover); }
  .pick {
    flex: 0 0 auto; width: 48px; height: 48px; padding: 0; border: 1px solid var(--_border); border-radius: var(--_radius-sm);
    background: var(--_surface-2); cursor: pointer; overflow: hidden; color: var(--_faint); font-size: 12px;
  }
  .pick img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .video-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .video-id { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--_muted); min-width: 0; }
  .video-id input { max-width: 200px; min-height: 24px; font-size: 11px; padding: 2px 6px; }
  .video-id .mono { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--_gap-sm); min-width: 0; }
  .video-order { flex: 0 0 auto; display: flex; flex-direction: column; gap: 2px; }
  progress { width: 100%; height: 6px; accent-color: var(--_text); }
  .paste { display: flex; flex-direction: column; gap: var(--_gap-sm); padding: 10px; border: 1px dashed var(--_border-strong); border-radius: var(--_radius-sm); }
  input[type='file'] { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }

  /* ── Selected video: player beside products from 560 px of the panel ── */
  .selected { container-type: inline-size; }
  .selected-grid { display: grid; gap: var(--_gap); grid-template-columns: minmax(0, 1fr); align-items: start; }
  @container (min-width: 560px) {
    .selected-grid { grid-template-columns: minmax(200px, 280px) minmax(0, 1fr); }
    .player-col { position: sticky; top: 0; }
  }
  .player-col { width: 100%; max-width: 320px; margin: 0 auto; min-width: 0; }
  video[data-player] { display: block; width: 100%; aspect-ratio: 9 / 16; max-height: 60vh; border-radius: var(--_radius-sm); background: #000; object-fit: contain; }
  .player-empty {
    display: flex; align-items: center; justify-content: center; text-align: center; padding: 12px;
    aspect-ratio: 9 / 16; max-height: 40vh; width: 100%; border: 1px dashed var(--_border-strong); border-radius: var(--_radius-sm);
    background: var(--_surface-2); color: var(--_muted); font-size: 12px;
  }
  .timeline { position: relative; height: 24px; margin-top: 8px; border: 1px solid var(--_border); border-radius: var(--_radius-sm); background: var(--_surface-2); cursor: pointer; }
  .timeline .played { position: absolute; inset: 0 auto 0 0; background: var(--_border); pointer-events: none; }
  .timeline .head { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--_text); pointer-events: none; }
  .timeline .mark {
    position: absolute; top: 50%; width: 8px; height: 16px; padding: 0; border: 0; border-radius: 999px; transform: translate(-50%, -50%);
    background: var(--_mark); cursor: pointer;
  }
  .timeline-times { display: flex; justify-content: space-between; margin-top: 2px; font-size: 10px; color: var(--_muted); font-variant-numeric: tabular-nums; }
  .side { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
  .sub-head { display: flex; align-items: center; justify-content: space-between; gap: var(--_gap-sm); margin-bottom: 8px; }

  /* ── Products ── */
  .products, .picker-list, .cue-list, .revisions, .exp-list { list-style: none; margin: 0; padding: 0; }
  .products { display: flex; flex-direction: column; gap: var(--_gap-sm); margin-bottom: 12px; }
  .product { padding: 8px 10px; border: 1px solid var(--_border); border-radius: var(--_radius-sm); min-width: 0; }
  .product[data-active] { border-color: var(--_mark); }
  .product[data-flagged] { border-color: var(--_danger); }
  /* In a narrow panel the buttons drop under the name instead of squeezing it. */
  .product-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
  .thumb { flex: 0 0 auto; width: 36px; height: 36px; border: 1px solid var(--_border); border-radius: var(--_radius-sm); background: var(--_surface-2); object-fit: cover; display: block; }
  .product-text { flex: 1 1 140px; min-width: 0; }
  .product-name { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .product-name > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; font-size: 13px; }
  .product-meta { font-size: 11px; color: var(--_muted); }
  .product-meta .flag { color: var(--_danger); }
  .product-actions { flex: 0 0 auto; display: flex; flex-wrap: wrap; gap: 2px; justify-content: flex-end; margin-left: auto; }
  .product-edit { display: flex; flex-direction: column; gap: 12px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--_border); }
  .focal { display: flex; gap: 12px; align-items: flex-start; }
  .focal-pad { position: relative; flex: 0 0 auto; width: 72px; height: 72px; padding: 0; border: 1px solid var(--_border); border-radius: var(--_radius-sm); background: var(--_surface-2); overflow: hidden; cursor: crosshair; }
  .focal-pad img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .focal-dot { position: absolute; width: 10px; height: 10px; border: 2px solid #fff; border-radius: 50%; background: var(--_mark); transform: translate(-50%, -50%); box-shadow: 0 0 2px rgba(0, 0, 0, 0.5); pointer-events: none; }
  .focal-sliders { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; font-size: 11px; color: var(--_muted); }
  .focal-sliders label { display: flex; align-items: center; gap: 8px; }
  .focal-sliders input[type='range'] { flex: 1 1 auto; min-width: 0; accent-color: var(--_text); }
  .focal-sliders output { width: 32px; text-align: right; font-variant-numeric: tabular-nums; }
  .picker { border: 1px solid var(--_border); border-radius: var(--_radius-sm); }
  .picker-search { padding: 8px; }
  [data-placement] select { max-width: 420px; }
  .picker-list { max-height: 220px; overflow-y: auto; border-top: 1px solid var(--_border); }
  .picker-list li + li { border-top: 1px solid var(--_border); }
  .picker-item { display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 10px; border: 0; background: none; text-align: left; cursor: pointer; min-width: 0; }
  .picker-item:hover:not(:disabled) { background: var(--_hover); }
  .picker-item:disabled { opacity: 0.55; cursor: default; }
  .picker-item .thumb { width: 32px; height: 32px; }
  .picker-note { padding: 10px; font-size: 12px; color: var(--_muted); }

  /* ── Cues ── */
  .cue-add { display: flex; flex-wrap: wrap; align-items: center; gap: var(--_gap-sm); }
  .cue-add select { flex: 1 1 160px; max-width: 240px; }
  .cue-list { margin-top: 8px; }
  .cue { display: flex; flex-wrap: wrap; align-items: center; gap: 4px var(--_gap-sm); padding: 6px 0; min-width: 0; }
  .cue + .cue { border-top: 1px solid var(--_border); }
  .cue-name { flex: 1 1 72px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
  .cue-time { border: 0; background: none; padding: 0 2px; cursor: pointer; font-size: 12px; color: var(--_muted); text-decoration: underline dotted; text-underline-offset: 2px; font-variant-numeric: tabular-nums; }
  .cue input[type='number'] { width: 72px; flex: 0 0 auto; min-height: 28px; }
  .now-time { font-size: 11px; color: var(--_muted); font-variant-numeric: tabular-nums; }

  /* ── Theme ── */
  .theme-grid { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
  @container (min-width: 560px) {
    .theme-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .theme-others { font-size: 11px; color: var(--_muted); }
  .theme-others ul { margin: 4px 0 0; padding-left: 16px; }

  /* ── History, list ── */
  .revisions li, .exp-list li { display: flex; align-items: center; gap: var(--_gap-sm); padding: 8px 0; min-width: 0; }
  .revisions li + li, .exp-list li + li { border-top: 1px solid var(--_border); }
  .grow { flex: 1 1 auto; min-width: 0; }
  .exp-title { display: flex; flex-wrap: wrap; align-items: center; gap: var(--_gap-sm); min-width: 0; }
  .exp-open { border: 0; background: none; padding: 0; cursor: pointer; font-weight: 500; font-size: 13px; text-align: left; overflow: hidden; text-overflow: ellipsis; }
  .exp-open:hover { text-decoration: underline; }
  .create { display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--_gap-sm); margin-bottom: 12px; }
  .create label.field { flex: 1 1 200px; }
  .danger-zone { display: flex; justify-content: flex-end; }

  /* ── Dialogs and the preview ── */
  .scrim {
    position: fixed; inset: 0; z-index: var(--vio-studio-z, 10000); display: flex; align-items: center; justify-content: center;
    padding: 16px; background: rgba(0, 0, 0, 0.45); overflow-y: auto;
  }
  .dialog {
    width: min(440px, 100%); max-height: 100%; overflow-y: auto; padding: 20px; border-radius: var(--_radius); background: var(--_surface);
    color: var(--_text); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25); display: flex; flex-direction: column; gap: 12px;
  }
  .dialog h2 { font-size: 15px; text-transform: none; letter-spacing: 0; }
  .dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--_gap-sm); margin-top: 4px; }
  .dialog.preview { width: min(420px, 100%); }
  .dialog-head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--_gap-sm); }
  /* A phone's width for the height the dialog has: the reel keeps its 9:16. */
  .preview-frame { --vio-reel-max-width: calc(min(70vh, 640px) * 9 / 16); }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition: none !important; animation: none !important; scroll-behavior: auto !important; }
  }
`
