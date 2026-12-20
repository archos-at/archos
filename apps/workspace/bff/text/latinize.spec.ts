/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { foldDiacritics, latinize, transliterateGerman } from './latinize'

describe('transliterateGerman', () => {
  it('spells the letters Unicode cannot decompose', () => {
    expect(transliterateGerman('Beispielstraße')).toBe('Beispielstrasse')
    expect(transliterateGerman('Grünanger Höfe')).toBe('Gruenanger Hoefe')
    expect(transliterateGerman('Außenwand')).toBe('Aussenwand')
  })

  it('keeps case, because a filename does', () => {
    expect(transliterateGerman('ÖBB Ärztezentrum')).toBe('OeBB Aerztezentrum')
    expect(transliterateGerman('Über')).toBe('Ueber')
  })

  it('matches a decomposed umlaut too', () => {
    expect(transliterateGerman('Grünanger'.normalize('NFD'))).toBe('Gruenanger')
  })
})

describe('foldDiacritics', () => {
  it('spells the Latin letters NFKD cannot decompose either', () => {
    expect(foldDiacritics('Øresund')).toBe('Oeresund')
    expect(foldDiacritics('Łódź')).toBe('Lodz')
    expect(foldDiacritics('Ærø')).toBe('Aeroe')
    expect(foldDiacritics('Đakovo')).toBe('Dakovo')
    expect(foldDiacritics('Œuvre')).toBe('Oeuvre')
  })
})

describe('latinize', () => {
  it('spells German and folds the rest, in that order', () => {
    expect(latinize('Beispielstraße 14')).toBe('Beispielstrasse 14')
    expect(latinize('Grünanger')).toBe('Gruenanger')
    expect(latinize('Rezidence Dvořák')).toBe('Rezidence Dvorak')
  })
})
