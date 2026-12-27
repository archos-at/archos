import { describe, expect, it } from 'vitest'
import { quoteFound } from './quote'

const WHOLE = 'Behandlung, Verwertung, Verteilung) bzw. der Lagerung von Produkten'

describe('a quote is found in a captured page', () => {
  it.each([
    ['as the page has it', WHOLE],
    ['hyphenated at a line end', 'Behandlung, Verwertung, Vertei-\nlung) bzw. der Lagerung von Produkten'],
    ['with a soft hyphen', 'Behandlung, Verwertung, Vertei\u00adlung) bzw. der Lagerung von Produkten'],
    ['with the mark the PDF reader puts for a line-end hyphen', 'Behandlung, Verwertung, Vertei\ufffelung) bzw. der Lagerung von Produkten'],
  ])('%s', (_how, page) => expect(quoteFound(WHOLE, page)).toBe(true))

  it('and not when a word differs', () => expect(quoteFound(WHOLE, 'Behandlung, Verwertung, Verarbeitung) bzw. der Lagerung von Produkten')).toBe(false))
})
