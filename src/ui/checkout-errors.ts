/**
 * What the shopper reads when a payment cannot be STARTED.
 *
 * Until 2026-10-09 the gateway's own text went straight to the screen:
 * "Kunne ikke starte Vipps-betaling: Payment Vipps not initialize: [vipps]
 * amount must be a positive integer in minor units, got 0" (a cart emptied
 * from another tab), or "Kunne ikke laste betaling: Payment Stripe not intent
 * execute: : Cannot read properties of undefined (reading 'id')". The known
 * causes map to a short Norwegian sentence that says what to do; anything
 * else gets a generic one. The raw text is for `console.warn`, never the
 * panel.
 *
 * Return-flow messages ("Betalingen ble avbrutt eller feilet…", the
 * unverified-return text) are not this: they are already written for the
 * shopper and stay where they are.
 *
 * A payment Commerce refuses because of the cart's discount code says why
 * with a stable word (`GIFT_MAX_ONE_UNIT`, `COUPON_EXPIRED`…): in the error's
 * `extensions.code` and at the end of its text. Those have their own
 * sentences (discount-texts.ts) — `paymentErrorText` reads the code first.
 */

import { discountReasonOf, discountReasonOfError } from '../core/cart/discount-code.js'
import { discountPaymentText } from './discount-texts.js'

/** The cart has no lines: the gateway refuses a zero amount. */
export const EMPTY_CART_MESSAGE = 'Handlekurven er tom. Legg til et produkt og prøv igjen.'
/** A newer checkout replaced this one — the cart changed in another tab. */
export const CART_CHANGED_MESSAGE =
  'Handlekurven ble endret i en annen fane. Last siden på nytt og prøv igjen.'
/**
 * The cart changed while the payment was being started (shopcart
 * `CART_CHANGED`): an update landed between pricing and charging, so
 * nothing was started — not another tab, so it says nothing about one.
 */
export const CART_CHANGED_WHILE_STARTING_MESSAGE = 'Handlekurven ble endret. Se over handlekurven og prøv igjen.'
/** A payment for this cart is already being started (shopcart `PAYMENT_IN_PROGRESS`, a double tap). */
export const PAYMENT_IN_PROGRESS_MESSAGE = 'En betaling for denne handlekurven pågår allerede. Vent litt og prøv igjen.'
/**
 * Back from Vipps: the payment was authorized for another cart than the one
 * there is now (shopcart refused the order, `CART_CHANGED` or
 * `ORDER_AMOUNT_MISMATCH`, and cancelled the authorization).
 */
export const CART_CHANGED_WHILE_PAYING_MESSAGE =
  'Handlekurven ble endret mens du betalte, så betalingen ble avbrutt. Ingenting er trukket. Se over handlekurven og prøv igjen.'
/** This cart was already paid for. */
export const CART_PAID_MESSAGE = 'Denne handlekurven er allerede betalt. Start en ny handlekurv.'
/** Everything else. */
export const PAYMENT_START_FAILED_MESSAGE =
  'Betalingen kunne ikke startes. Prøv igjen, eller velg en annen betalingsmåte.'

/**
 * A payment error without «…, eller velg en annen betalingsmåte»: for a cart
 * only one way to pay can take — a discount code, which only Vipps takes.
 * QA 2026-11-12: a refused Vipps payment told the shopper to pick another
 * method while every other button was off. Every other text is unchanged.
 */
export function withoutOtherMethodHint(text: string): string {
  return String(text ?? '').replace(/,\s*eller velg en annen betalingsmåte\./g, '.')
}

/** The one backend message that is already written for the shopper. */
const SHIPS_APART = 'kan ikke sendes sammen'

/**
 * The sentence to show for a payment that could not start.
 *
 * `raw` is the gateway's or the backend's text, as thrown. `method` is the
 * Vio payment method the start was for (`stripe`, `vipps`, …): the texts are
 * the same for every method today, it is here so a call site says which one
 * failed and a method-specific text can be added without touching them.
 */
export function friendlyPaymentError(raw: string, method: string): string {
  void method
  const text = String(raw ?? '')
  // Refused because of the cart's discount code: the word at the end of the text says why.
  const discount = discountReasonOf(text)
  if (discount) return discountPaymentText(discount)
  const lower = text.toLowerCase()
  if (lower.includes('got 0') || lower.includes('amount must be a positive')) {
    return EMPTY_CART_MESSAGE
  }
  if (lower.includes('replaced by a newer') || text.includes('CHECKOUT_SUPERSEDED')) {
    return CART_CHANGED_MESSAGE
  }
  if (lower.includes('already been paid') || text.includes('CART_ALREADY_PAID')) {
    return CART_PAID_MESSAGE
  }
  if (text.includes('PAYMENT_IN_PROGRESS')) return PAYMENT_IN_PROGRESS_MESSAGE
  if (text.includes('CART_CHANGED')) return CART_CHANGED_WHILE_STARTING_MESSAGE
  if (text.includes(SHIPS_APART)) return norwegianSentence(text)
  return PAYMENT_START_FAILED_MESSAGE
}

/**
 * The Norwegian sentence inside a gateway message, without the technical
 * prefix in front of it ("Payment Vipps not initialize: Produktene …").
 */
function norwegianSentence(text: string): string {
  const at = text.indexOf(SHIPS_APART)
  const prefixEnd = text.lastIndexOf(': ', at)
  return (prefixEnd === -1 ? text : text.slice(prefixEnd + 2)).trim()
}

/**
 * The sentence to show for a payment that could not start, from the error
 * itself: when Commerce refused it because of the cart's discount code, the
 * reason its code names (`extensions.code`, else its text); otherwise as
 * `friendlyPaymentError` reads the text.
 */
export function paymentErrorText(err: unknown, method: string): string {
  const discount = discountReasonOfError(err)
  if (discount) return discountPaymentText(discount)
  return friendlyPaymentError(errorText(err), method)
}

/** A thrown value as text — what the call sites used to build the message from. */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
