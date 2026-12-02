/**
 * <vio-promotion-banner> — the brand's live promotion as a campaign header,
 * like the one over a promotion's collection on the brand's own web
 * (ADR-0045): its title, what it gives («25 % ekstra», «Gratis frakt»), its
 * last day («t.o.m. 06.12», Oslo) and its conditions («ved kjøp av 2 varer
 * for minst 699 Kr»), in the brand's badge colours when it has them.
 *
 * `sponsor-id`: whose promotions (else the primary sponsor of the page's
 * campaign); `campaign-id`: the campaign whose channel sells them (the
 * selling block's, as everywhere: `Vio.sponsorCommerce`). One row per live
 * promotion for the page's market — the percentages first, then free
 * shipping. Nothing (and the element takes no room) when none is live; it
 * goes when the last one ends, while the page is open.
 */

import { LitElement, css, html, nothing } from 'lit'
import { property } from 'lit/decorators.js'
import { Vio } from '../../core/client.js'
import { formatPrice, getGlobalCountryCode, type SponsorPromotion } from '../../core/types.js'
import { livePromotionsOf, msUntilAnyPromotionChange, promotionLastDay } from '../../core/promotions.js'
import { promotionConditions, promotionGivesText, promotionUntilText } from '../discount-texts.js'
import { badgeStyle } from '../promotion-price.js'

export class VioPromotionBanner extends LitElement {
  /** The brand whose promotions it shows. Without it, the primary sponsor of the page's campaign. */
  @property({ type: String, attribute: 'sponsor-id' }) sponsorId = ''
  /** The campaign whose channel sells them (optional; the page's otherwise). */
  @property({ type: String, attribute: 'campaign-id' }) campaignId = ''

  private timer: ReturnType<typeof setTimeout> | undefined
  private bootstrapAsked = false

  static override styles = css`
    :host { display: block; }
    :host([data-empty]) { display: none; }
    .banner {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 4px 12px;
      padding: var(--vio-promo-banner-padding, 12px 16px);
      background: var(--vio-promo-banner-bg, var(--vio-color-text, #0a0a0a));
      color: var(--vio-promo-banner-color, #fff);
      font-family: var(--vio-font-sans, -apple-system, sans-serif);
      font-size: 14px;
      line-height: 1.35;
    }
    .banner + .banner { margin-top: 2px; }
    .title { font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
    .gives { font-weight: 700; }
    .details { flex-basis: 100%; font-size: 13px; opacity: 0.9; }
  `

  override connectedCallback(): void {
    super.connectedCallback()
    // Its promotions are in the bootstrap: drawn again once it is here.
    if (!this.bootstrapAsked && !Vio.bootstrapCache && Vio.isInitialized && typeof Vio.bootstrap === 'function') {
      this.bootstrapAsked = true
      Vio.bootstrap().then(
        () => this.requestUpdate(),
        () => {
          /* no bootstrap: no banner */
        },
      )
    }
  }

  override disconnectedCallback(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    super.disconnectedCallback()
  }

  /** The sponsor and campaign it reads: its attributes, else the page campaign's primary sponsor. */
  private context(): { sponsorId: number | undefined; campaignId: number | undefined } {
    const campaignId = Number(this.campaignId) > 0 ? Number(this.campaignId) : undefined
    let sponsorId = Number(this.sponsorId) > 0 ? Number(this.sponsorId) : undefined
    if (sponsorId === undefined && typeof Vio.attribution === 'function') {
      sponsorId = Vio.attribution(null, campaignId !== undefined ? { campaignId } : undefined).sponsorId
    }
    return { sponsorId, campaignId }
  }

  /** Every promotion of the brand's block (live or not: the timer needs the next start or end). */
  private allPromotions(): SponsorPromotion[] {
    const { sponsorId, campaignId } = this.context()
    const facade = Vio as unknown as { sponsorPromotions?: typeof Vio.sponsorPromotions }
    if (sponsorId === undefined || typeof facade.sponsorPromotions !== 'function') return []
    return facade.sponsorPromotions.call(Vio, sponsorId, campaignId !== undefined ? { campaignId } : {})
  }

  override updated(): void {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
    const ms = msUntilAnyPromotionChange(this.allPromotions())
    if (ms !== null) {
      this.timer = setTimeout(() => {
        this.timer = undefined
        this.requestUpdate()
      }, ms + 50)
    }
  }

  override render() {
    const live = livePromotionsOf(this.allPromotions(), { country: getGlobalCountryCode() })
    this.toggleAttribute('data-empty', live.length === 0)
    if (live.length === 0) return nothing
    return live.map((promotion) => {
      const last = promotionLastDay(promotion.endsAt)
      const min = promotion.minSubtotal
      const conditions = promotionConditions({
        minQuantity: promotion.minQuantity,
        minSubtotal: min ? formatPrice(min.amount, min.currency) : null,
      })
      const details = [last ? promotionUntilText(last) : '', conditions ?? ''].filter(Boolean).join(' · ')
      return html`<div class="banner" part="banner" style=${badgeStyle(promotion.badge)}>
        <span class="title" part="title">${promotion.title}</span>
        <span class="gives" part="gives">${promotionGivesText(
          promotion,
          promotion.maxShippingPrice ? formatPrice(promotion.maxShippingPrice.amount, promotion.maxShippingPrice.currency) : null,
        )}</span>
        ${details ? html`<span class="details" part="details">${details}</span>` : ''}
      </div>`
    })
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'vio-promotion-banner': VioPromotionBanner
  }
}
