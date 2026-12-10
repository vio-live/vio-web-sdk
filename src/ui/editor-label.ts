/**
 * The editor's own text for a card (`<vio-product-carousel descriptions>`)
 * can start with a label in brackets: «[Bestseller] Myk ull til hverdags».
 * The label goes on the card's image, where the brand's promotion badge goes
 * (under it when both); the rest, trimmed, is the card's description.
 *
 * Only the editor's text: the catalogue's description is never read this
 * way. A label that is empty or longer than CARD_LABEL_MAX_LENGTH is no
 * label — the text stays as it is. Pure, no DOM.
 */

/** The longest label (in characters) an editor's text can put on a card's image. */
export const CARD_LABEL_MAX_LENGTH = 24

/** What takes no room on the page: zero-width space and joiners, word joiner, BOM, soft hyphen. */
const INVISIBLE = /[​-‍⁠﻿­]/g

/** The text without what takes no room, trimmed: '' when nothing would show. */
export function visibleText(text: unknown): string {
  return typeof text === 'string' ? text.replace(INVISIBLE, '').trim() : ''
}

/** «[Label] rest» at the very start (spaces and invisible characters before it are fine). */
const LEADING_LABEL = /^[\s​-‍⁠﻿]*\[([^[\]\n]*)\]([\s\S]*)$/

/**
 * The editor's text split into the label for the image (`badge`, '' when it
 * has none) and the description that is left (trimmed; it may be empty).
 */
export function editorLabelOf(text: string): { badge: string; description: string } {
  const m = LEADING_LABEL.exec(String(text ?? ''))
  if (m) {
    const badge = visibleText(m[1])
    if (badge && [...badge].length <= CARD_LABEL_MAX_LENGTH) return { badge, description: (m[2] ?? '').trim() }
  }
  return { badge: '', description: String(text ?? '') }
}
