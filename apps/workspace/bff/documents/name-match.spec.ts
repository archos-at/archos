// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  documentNameKey,
  documentNameMatchKey,
  documentNameVariants,
  holdsDocumentName,
} from './name-match'

const COMPOSED = 'Pr\u00fcfbericht.pdf'
const DECOMPOSED = 'Pru\u0308fbericht.pdf'

describe('documentNameKey', () => {
  it('is the same key for the two Unicode spellings of one name', () => {
    expect(COMPOSED).not.toBe(DECOMPOSED)
    expect(documentNameKey(DECOMPOSED)).toBe(documentNameKey(COMPOSED))
  })

  it('drops the whitespace a file manager leaves and nobody can see', () => {
    expect(documentNameKey('  Plan.pdf ')).toBe('Plan.pdf')
  })

  it('keeps the case a person typed, because it is the spelling a document is stored under', () => {
    expect(documentNameKey('Plan.pdf')).toBe('Plan.pdf')
    expect(documentNameKey('plan.pdf')).toBe('plan.pdf')
  })
})

describe('documentNameMatchKey', () => {
  it('compares as the Finder does: one key for every case, Unicode form and stray whitespace of a name', () => {
    expect(documentNameMatchKey('Plan.pdf')).toBe(documentNameMatchKey('plan.PDF'))
    expect(documentNameMatchKey(` ${DECOMPOSED.toUpperCase()}`)).toBe(documentNameMatchKey(COMPOSED))
  })

  it('folds the case of letters beyond ASCII, which a database under the C locale does not', () => {
    expect(documentNameMatchKey('Übersicht.pdf')).toBe(documentNameMatchKey('übersicht.pdf'))
  })

  it('keeps different names apart', () => {
    expect(documentNameMatchKey('Plan 2.pdf')).not.toBe(documentNameMatchKey('Plan.pdf'))
  })
})

describe('holdsDocumentName', () => {
  it('is held under the name it was stored as and under the name it was renamed to', () => {
    const renamed = { filename: 'scan_0001.pdf', displayName: 'Lageplan.pdf' }
    expect(holdsDocumentName(renamed, 'SCAN_0001.pdf')).toBe(true)
    expect(holdsDocumentName(renamed, 'lageplan.pdf')).toBe(true)
    expect(holdsDocumentName(renamed, 'Plan.pdf')).toBe(false)
  })

  it('holds only its filename when nobody renamed it', () => {
    expect(holdsDocumentName({ filename: 'Plan.pdf', displayName: null }, 'plan.pdf')).toBe(true)
    expect(holdsDocumentName({ filename: 'Plan.pdf' }, '')).toBe(false)
  })
})

describe('documentNameVariants', () => {
  it('offers both spellings, so a row written before the key existed is still found', () => {
    expect(documentNameVariants(DECOMPOSED)).toEqual([COMPOSED, DECOMPOSED])
  })

  it('offers one candidate when the name has no second spelling', () => {
    expect(documentNameVariants('Plan.pdf')).toEqual(['Plan.pdf'])
  })
})
