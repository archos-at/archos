// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { foldForScreening, screenUploadName } from './name-screen'
import {
  SUGGESTED_SCREENING_POLICY,
  normalizeTermList,
  resolveUploadScreeningPolicy,
  toFilesScreening,
  type UploadScreeningPolicy,
} from './policy'

const policy = (overrides: Partial<UploadScreeningPolicy> = {}): UploadScreeningPolicy => ({
  ...SUGGESTED_SCREENING_POLICY,
  ...overrides,
})

describe('screenUploadName', () => {
  it('blocks a German compound whose head is the term (Schlussrechnung)', () => {
    const verdict = screenUploadName(policy(), { filename: 'Schlussrechnung_2026-03.pdf' })
    expect(verdict.blocked).toBe(true)
    expect(verdict.matches).toEqual([{ term: 'Rechnung', segment: 'Schlussrechnung_2026-03.pdf', kind: 'file' }])
  })

  it('does not block a word that only contains the term inside a declared exception (Statische Berechnung)', () => {
    expect(screenUploadName(policy(), { filename: 'Statische Berechnung Dach.pdf' }).blocked).toBe(false)
  })

  it('still blocks when the term occurs again outside the exception', () => {
    const verdict = screenUploadName(policy(), { filename: 'Berechnung zur Rechnung.pdf' })
    expect(verdict.blocked).toBe(true)
  })

  it('folds case and umlauts in both directions', () => {
    const p = policy({ nameTerms: ['Gehälter'], nameExceptions: [] })
    expect(screenUploadName(p, { filename: 'GEHAELTER 2026.xlsx' }).blocked).toBe(true)
    expect(screenUploadName(policy({ nameTerms: ['Gehaelter'] }), { filename: 'Gehälter.xlsx' }).blocked).toBe(true)
  })

  it('treats a decomposed (macOS) name like its composed form', () => {
    const decomposed = 'Gehälter.xlsx'.normalize('NFD')
    expect(screenUploadName(policy({ nameTerms: ['Gehälter'] }), { filename: decomposed }).blocked).toBe(true)
  })

  it('blocks a file because of a folder on its origin path, and names the folder', () => {
    const verdict = screenUploadName(policy(), {
      filename: 'scan_0042.pdf',
      originPath: 'Projekt Wien/Personalunterlagen/scan_0042.pdf',
    })
    expect(verdict.matches).toEqual([{ term: 'Personal', segment: 'Personalunterlagen', kind: 'folder' }])
  })

  it('blocks a file filed into a project folder whose name matches', () => {
    const verdict = screenUploadName(policy(), { filename: 'a.pdf', folderPath: 'Verwaltung/Honorare' })
    expect(verdict.matches).toEqual([{ term: 'Honorar', segment: 'Honorare', kind: 'folder' }])
  })

  it('splits Windows-style origin paths too', () => {
    const verdict = screenUploadName(policy(), { filename: 'x.pdf', originPath: 'Akt\\Lohnzettel\\x.pdf' })
    expect(verdict.blocked).toBe(true)
  })

  it('lets everything through when screening is off or there are no name terms', () => {
    expect(screenUploadName(policy({ enabled: false }), { filename: 'Rechnung.pdf' }).blocked).toBe(false)
    expect(screenUploadName(policy({ nameTerms: [] }), { filename: 'Rechnung.pdf' }).blocked).toBe(false)
  })

  it('leaves an ordinary plan alone', () => {
    expect(
      screenUploadName(policy(), { filename: 'Grundriss EG.pdf', originPath: 'Einreichung/Pläne/Grundriss EG.pdf' })
        .blocked
    ).toBe(false)
  })

  it('lets the suggested exception through (Bauvertrag) but not a fee contract (Architektenvertrag)', () => {
    expect(screenUploadName(policy(), { filename: 'Bauvertrag Rohbau.pdf' }).blocked).toBe(false)
    expect(screenUploadName(policy(), { filename: 'Architektenvertrag.pdf' }).blocked).toBe(true)
  })

  it('reads past invisible characters in a name, a term and an exception', () => {
    const p = policy({ nameTerms: ['Lohn\u00ADzettel'], nameExceptions: [] })
    expect(screenUploadName(p, { filename: 'Lohn\u200Bzettel 2026.pdf' }).blocked).toBe(true)
    const excepted = policy({ nameTerms: ['Rechnung'], nameExceptions: ['Be\u200Brechnung'] })
    expect(screenUploadName(excepted, { filename: 'Statische Be\u2060rechnung.pdf' }).blocked).toBe(false)
  })

  it('matches a long term split once by a space, hyphen, underscore or full stop', () => {
    const p = policy({ nameTerms: ['Gehaltsabrechnung'], nameExceptions: [] })
    const names = ['Gehalts-Abrechnung_Mai.pdf', 'Gehalts_abrechnung.pdf', 'Gehalts abrechnung.pdf', 'Gehalts.Abrechnung.pdf']
    for (const filename of names) {
      expect(screenUploadName(p, { filename }).matches).toEqual([{ term: 'Gehaltsabrechnung', segment: filename, kind: 'file' }])
    }
  })

  it('does not join a short term, or a split that leaves a part under three characters', () => {
    expect(screenUploadName(policy({ nameTerms: ['Lohn'], nameExceptions: [] }), { filename: 'Lo-hn.pdf' }).blocked).toBe(false)
    const p = policy({ nameTerms: ['Gehaltsabrechnung'], nameExceptions: [] })
    expect(screenUploadName(p, { filename: 'Ge-haltsabrechnung.pdf' }).blocked).toBe(false)
    expect(screenUploadName(p, { filename: 'Gehalts-ab-rechnung.pdf' }).blocked).toBe(false)
  })
})

describe('screenUploadName on one policy, many names', () => {
  it('answers a repeated segment the same as the first time, with the kind it has now', () => {
    const p = policy()
    const first = screenUploadName(p, { filename: 'Rechnung.pdf' })
    const again = screenUploadName(p, { filename: 'Plan.pdf', folderPath: 'Rechnung.pdf' })
    expect(first.matches).toEqual([{ term: 'Rechnung', segment: 'Rechnung.pdf', kind: 'file' }])
    expect(again.matches).toEqual([{ term: 'Rechnung', segment: 'Rechnung.pdf', kind: 'folder' }])
  })

  it('still screens correctly after more names than it remembers', () => {
    const p = policy()
    for (let i = 0; i < 12_000; i++) screenUploadName(p, { filename: `Plan ${i}.pdf` })
    expect(screenUploadName(p, { filename: 'Schlussrechnung.pdf' }).blocked).toBe(true)
    expect(screenUploadName(p, { filename: 'Plan 3.pdf' }).blocked).toBe(false)
  })
})

describe('foldForScreening', () => {
  it('maps every umlaut and ß', () => {
    expect(foldForScreening('ÄÖÜäöüß')).toBe('aeoeueaeoeuess')
  })
})

describe('policy', () => {
  it('normalizes a term list: trims, collapses spaces, drops one-letter entries and case-duplicates', () => {
    expect(normalizeTermList(['  Rechnung ', 'rechnung', 'x', '', 'Honorar  note'])).toEqual([
      'Rechnung',
      'Honorar note',
    ])
  })

  it('falls back to the suggested policy for an absent or malformed stored value', () => {
    expect(resolveUploadScreeningPolicy(undefined)).toBe(SUGGESTED_SCREENING_POLICY)
    expect(resolveUploadScreeningPolicy({ enabled: 'yes' })).toBe(SUGGESTED_SCREENING_POLICY)
  })

  it('reads a stored policy, including one that switched screening off', () => {
    const stored = { enabled: false, nameTerms: [], nameExceptions: [], contentTerms: [], detectors: [] }
    expect(resolveUploadScreeningPolicy(stored)).toEqual(stored)
  })

  it('tells the file service the policy, or off, or the released bytes', () => {
    expect(toFilesScreening(policy(), { releasedSha256: null })).toEqual({
      check: 'policy',
      content_terms: SUGGESTED_SCREENING_POLICY.contentTerms,
      detectors: ['iban', 'at_svnr', 'credit_card', 'de_svnr', 'de_tax_id'],
    })
    expect(toFilesScreening(policy(), { releasedSha256: 'ab' })).toEqual({ check: 'released', sha256: 'ab' })
    expect(toFilesScreening(policy({ enabled: false }), { releasedSha256: null })).toEqual({ check: 'off' })
    expect(toFilesScreening(policy({ contentTerms: [], detectors: [] }), { releasedSha256: null })).toEqual({ check: 'off' })
  })

})
