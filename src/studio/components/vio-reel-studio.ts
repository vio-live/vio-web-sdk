/**
 * <vio-reel-studio> — the Vio reel experiences of a campaign: the list, a new
 * one, and the editor of the one that is open (ADR-0042).
 *
 *   <vio-reel-studio campaign-id="12" lang="nb"></vio-reel-studio>
 *   studio.transport = createSessionTransport({ session: … })
 *
 * What a publisher's CMS mounts: it connects the transport and is done. The
 * list shows each experience's title, whether it is a draft or published, and
 * how many videos it has; "New experience" asks for a title and goes straight
 * into the editor (a new experience is empty: the editor is always next);
 * opening one shows `<vio-reel-editor>` in place, and Back returns to the list.
 *
 * Properties: `transport` (required), `campaignId` (attribute `campaign-id`),
 * `slots`, `lang` and `allowExperiments` (attribute `allow-experiments`; all
 * three handed to the editor), `experienceId` (attribute
 * `experience-id`: the experience that is open; 0 = the list).
 *
 * Events: the editor's (`vio-studio-saved`, `vio-studio-published`,
 * `vio-studio-deleted`, `vio-studio-error`, `vio-studio-close`) pass through
 * — they are composed — and `vio-studio-error` also reports a list or a
 * create that failed.
 */

import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { property, state } from 'lit/decorators.js'
import { live } from 'lit/directives/live.js'
import { StudioClient, type StudioTransport } from '../client.js'
import { titleError } from '../draft.js'
import { studioErrorOf, type StudioErrorInfo } from '../errors.js'
import { dateTimeText, errorText, studioStrings, type StudioStrings } from '../i18n.js'
import { studioStyles } from '../styles.js'
import type { StudioExperience, StudioSlot } from '../types.js'
import type { StudioAction, StudioErrorDetail } from './vio-reel-editor.js'

export class VioReelStudio extends LitElement {
  /** How the studio reaches the experiences routes. Property only. */
  @property({ attribute: false }) transport: StudioTransport | null = null
  /** The campaign whose experiences are listed and where new ones are created. */
  @property({ type: Number, attribute: 'campaign-id' }) campaignId = 0
  /** Handed to the editor: see `<vio-reel-editor>`. */
  @property({ attribute: false }) slots: StudioSlot[] | null = null
  /** Language of the UI: `en` (default) or `nb`. */
  @property({ type: String }) override lang = 'en'
  /** The experience open in the editor; 0 = the list. Follows what the editor opens and closes. */
  @property({ type: Number, attribute: 'experience-id' }) experienceId = 0
  /** Handed to the editor: it offers «A/B test» in Player (the Vio team's dashboard; off by default). */
  @property({ type: Boolean, attribute: 'allow-experiments' }) allowExperiments = false

  @state() private experiences: StudioExperience[] | null = null
  @state() private listError: StudioErrorInfo | null = null
  @state() private creating = false
  @state() private createError: string | null = null
  @state() private newTitle = ''

  private client: StudioClient | null = null
  private listToken = 0

  static override styles = studioStyles

  private get t(): StudioStrings {
    return studioStrings(this.lang)
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has('transport')) this.client = this.transport ? new StudioClient(this.transport) : null
  }

  override updated(changed: PropertyValues): void {
    const firstTransport = changed.has('transport') && !!this.transport && this.experiences === null
    if (firstTransport || changed.has('campaignId')) void this.refresh()
  }

  private fail(action: StudioAction, e: unknown): StudioErrorInfo {
    const error = studioErrorOf(e)
    this.dispatchEvent(
      new CustomEvent<StudioErrorDetail>('vio-studio-error', { detail: { action, experienceId: null, error }, bubbles: true, composed: true }),
    )
    return error
  }

  /** Reads the list again (after a save elsewhere, for instance). */
  async refresh(): Promise<void> {
    const client = this.client
    const token = ++this.listToken
    if (!client) return
    this.listError = null
    try {
      const list = await client.list(this.campaignId > 0 ? this.campaignId : null)
      if (token !== this.listToken) return
      this.experiences = list
    } catch (e) {
      if (token !== this.listToken) return
      this.listError = this.fail('list', e)
    }
  }

  private async create(e: Event): Promise<void> {
    e.preventDefault()
    const client = this.client
    if (!client || this.creating) return
    const t = this.t
    const problem = titleError(this.newTitle)
    if (problem) {
      this.createError = t.validation[problem]()
      return
    }
    if (!(this.campaignId > 0)) {
      this.createError = t.needsCampaign
      return
    }
    this.creating = true
    this.createError = null
    try {
      const created = await client.create({ campaignId: this.campaignId, title: this.newTitle })
      this.newTitle = ''
      this.experiences = [created, ...(this.experiences ?? [])]
      // A new experience is empty: what comes next is always the editor.
      this.experienceId = created.id
    } catch (err) {
      this.createError = errorText(t, this.fail('create', err))
    } finally {
      this.creating = false
    }
  }

  private open(id: number): void {
    this.experienceId = id
  }

  /** The editor asked to leave (Back, or it deleted the experience): back to the list, read again. */
  private readonly onEditorClose = (): void => {
    this.experienceId = 0
    void this.refresh()
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('[data-field="new-title"]')?.focus?.())
  }

  override render(): TemplateResult {
    const t = this.t
    if (!this.transport) return html`<p class="empty" role="note">${t.noTransport}</p>`
    if (this.experienceId > 0) {
      return html`
        <vio-reel-editor
          .transport=${this.transport}
          .slots=${this.slots}
          .experienceId=${this.experienceId}
          lang=${this.lang}
          ?allow-experiments=${this.allowExperiments}
          @vio-studio-close=${this.onEditorClose}
        ></vio-reel-editor>
      `
    }
    return html`
      <div class="root" part="list">
        <section class="section">
          <div class="section-head"><h2>${t.experiences}</h2></div>
          <p class="section-blurb">${t.experiencesBlurb}</p>
          ${this.renderCreate()} ${this.renderList()}
        </section>
      </div>
    `
  }

  private renderCreate(): TemplateResult {
    const t = this.t
    return html`
      <form class="create" data-create novalidate @submit=${(e: Event) => void this.create(e)}>
        <label class="field">
          <span>${t.newExperience}</span>
          <input
            type="text"
            data-field="new-title"
            aria-label=${`${t.newExperience}: ${t.newTitleLabel}`}
            aria-invalid=${this.createError ? 'true' : 'false'}
            placeholder=${t.newTitlePlaceholder}
            .value=${live(this.newTitle)}
            @input=${(e: Event) => {
              this.newTitle = (e.target as HTMLInputElement).value
              this.createError = null
            }}
          />
        </label>
        <button type="submit" class="btn primary" data-action="create" ?disabled=${this.creating}>${this.creating ? t.creating : t.create}</button>
      </form>
      ${this.createError ? html`<p class="field-error" role="alert" data-create-error>${this.createError}</p>` : nothing}
    `
  }

  private renderList(): TemplateResult {
    const t = this.t
    if (this.listError && !this.experiences) {
      return html`
        <p class="muted" role="alert" data-list-error>${t.listFailed} ${errorText(t, this.listError)}</p>
        <p style="margin-top:8px"><button type="button" class="btn small" @click=${() => void this.refresh()}>${t.retry}</button></p>
      `
    }
    if (!this.experiences) return html`<p class="muted" aria-busy="true">${t.loading}</p>`
    if (this.experiences.length === 0) return html`<p class="muted" data-list-empty>${t.listEmpty}</p>`
    return html`
      <ul class="exp-list">
        ${this.experiences.map((exp) => {
          const title = exp.title || t.untitled
          const meta = [exp.updatedAt ? t.updated(dateTimeText(t, exp.updatedAt)) : '', t.videosCount(exp.videoCount)].filter(Boolean).join(' · ')
          return html`
            <li data-experience=${exp.id}>
              <div class="grow">
                <div class="exp-title">
                  <button type="button" class="exp-open" @click=${() => this.open(exp.id)}>${title}</button>
                  <span class="badge ${exp.publishedRevision === null ? '' : 'live'}">
                    ${exp.publishedRevision === null ? t.statusDraft : t.statusPublished(exp.publishedRevision)}
                  </span>
                </div>
                <div class="muted">${meta}</div>
              </div>
              <button type="button" class="btn small" aria-label=${t.editLabel(title)} @click=${() => this.open(exp.id)}>${t.edit}</button>
            </li>
          `
        })}
      </ul>
    `
  }
}
