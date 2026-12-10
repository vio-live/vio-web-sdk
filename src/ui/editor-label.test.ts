import { describe, expect, it } from 'vitest'
import { CARD_LABEL_MAX_LENGTH, editorLabelOf, visibleText } from './editor-label.js'

/** «[Label] rest» in the editor's text: the label for the image, the rest for the description. */

describe('editorLabelOf', () => {
  it('a label alone: the label, no description', () => {
    expect(editorLabelOf('[Bestseller]')).toEqual({ badge: 'Bestseller', description: '' })
  })

  it('a label and a text: both, trimmed', () => {
    expect(editorLabelOf('[Bestseller]  Myk ull til hverdags ')).toEqual({ badge: 'Bestseller', description: 'Myk ull til hverdags' })
    expect(editorLabelOf('  [ Nyhet ]Lett jakke')).toEqual({ badge: 'Nyhet', description: 'Lett jakke' })
  })

  it('no brackets at the start: the text as it is', () => {
    expect(editorLabelOf('Myk ull')).toEqual({ badge: '', description: 'Myk ull' })
    expect(editorLabelOf('Myk ull [Bestseller]')).toEqual({ badge: '', description: 'Myk ull [Bestseller]' })
  })

  it(`up to ${CARD_LABEL_MAX_LENGTH} characters; a longer or empty label is no label`, () => {
    expect(CARD_LABEL_MAX_LENGTH).toBe(24)
    const max = 'Å'.repeat(24)
    expect(editorLabelOf(`[${max}] tekst`)).toEqual({ badge: max, description: 'tekst' })
    expect(editorLabelOf(`[${max}x] tekst`)).toEqual({ badge: '', description: `[${max}x] tekst` })
    expect(editorLabelOf('[ ] tekst')).toEqual({ badge: '', description: '[ ] tekst' })
    expect(editorLabelOf('[​] tekst')).toEqual({ badge: '', description: '[​] tekst' })
  })

  it('brackets inside the label or a line break in it: no label', () => {
    expect(editorLabelOf('[[x]] tekst').badge).toBe('')
    expect(editorLabelOf('[Ny\nhet] tekst').badge).toBe('')
  })
})

describe('visibleText', () => {
  it('nothing but invisible characters or spaces is nothing', () => {
    expect(visibleText('​')).toBe('')
    expect(visibleText(' ​⁠﻿ ')).toBe('')
    expect(visibleText('  Ull ')).toBe('Ull')
    expect(visibleText(undefined)).toBe('')
  })
})
