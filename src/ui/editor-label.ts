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

/**
 * What takes no room on the page: zero-width space, non-joiner and joiner,
 * word joiner, BOM, soft hyphen. ONE list for everything here, escaped.
 */
const INVISIBLE_CHARS = '\\u200B-\\u200D\\u2060\\uFEFF\\u00AD'
const INVISIBLE = new RegExp(`[${INVISIBLE_CHARS}]`, 'g')
const HAS_INVISIBLE = new RegExp(`[${INVISIBLE_CHARS}]`)

/** The text without what takes no room, trimmed: '' when nothing would show. */
export function visibleText(text: unknown): string {
  return typeof text === 'string' ? text.replace(INVISIBLE, '').trim() : ''
}

/** «[Label] rest» at the very start (spaces and invisible characters before it are fine). */
const LEADING_LABEL = new RegExp(`^[\\s${INVISIBLE_CHARS}]*\\[([^[\\]\\n]*)\\]([\\s\\S]*)$`)

/**
 * The editor's text split into the label for the image (`badge`, '' when it
 * has none) and the description that is left (trimmed; it may be empty).
 */
export function editorLabelOf(text: string): { badge: string; description: string } {
  const raw = String(text ?? '')
  const m = LEADING_LABEL.exec(raw)
  if (m) {
    const inside = m[1] ?? ''
    const rest = (m[2] ?? '').trim()
    const badge = visibleText(inside)
    if (badge && [...badge].length <= CARD_LABEL_MAX_LENGTH) return { badge, description: rest }
    // Brackets with only invisible characters in them («[U+200B] text») show nothing: no label, and the text
    // as if they were not there. Empty or blank brackets («[ ] text») are seen, so the text stays as it is.
    if (!badge && HAS_INVISIBLE.test(inside)) return { badge: '', description: rest }
  }
  return { badge: '', description: raw }
}
