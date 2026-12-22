// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  REVISION_MAX_REFS,
  REVISION_MAX_SUMMARY_LENGTH,
  parseRevisionLinkNames,
  referencedNames,
  resolveRevisionLinks,
  withComparedChange,
  type RevisionLinkNames,
  type RevisionLinks,
  type RevisionRef,
} from './revision-links'

const OWN = 'Grundriss EG_B.pdf'
const VISIBLE: Record<string, RevisionRef> = {
  'Grundriss EG_A.pdf': { id: 'doc-a', filename: 'Grundriss EG_A.pdf' },
  'Grundriss EG_C.pdf': { id: 'doc-c', filename: 'Grundriss EG_C.pdf' },
}
const lookup = (filename: string): RevisionRef | null => VISIBLE[filename] ?? null

const names = (overrides: Partial<RevisionLinkNames> = {}): RevisionLinkNames => ({
  supersededBy: null,
  supersedes: [],
  suggestion: null,
  change: null,
  ...overrides,
})

describe('parseRevisionLinkNames', () => {
  it('answers null when the backend said nothing usable', () => {
    expect(parseRevisionLinkNames({})).toBeNull()
    expect(
      parseRevisionLinkNames({ superseded_by: 42, supersedes: 'x', revision_suggestion: [], change_summary: '  ', change_basis: 'a' }),
    ).toBeNull()
  })

  it('drops junk field by field', () => {
    expect(
      parseRevisionLinkNames({
        superseded_by: 'Grundriss EG_C.pdf',
        supersedes: ['ok.pdf', 7, '', null, 'ok.pdf'],
        revision_suggestion: { of: 'a.pdf', confidence: 'high', basis: 'name' },
      }),
    ).toEqual({ supersededBy: 'Grundriss EG_C.pdf', supersedes: ['ok.pdf'], suggestion: null, newer: null, change: null })
  })

  it('clamps the confidence to 0..1', () => {
    const suggestion = (confidence: number) =>
      parseRevisionLinkNames({ revision_suggestion: { of: 'a.pdf', confidence, reason: 'x', basis: 'content' } })?.suggestion
    expect(suggestion(7)?.confidence).toBe(1)
    expect(suggestion(-3)?.confidence).toBe(0)
    expect(suggestion(Number.NaN)).toBeUndefined()
  })

  it('refuses a basis the UI does not know', () => {
    expect(
      parseRevisionLinkNames({ revision_suggestion: { of: 'a.pdf', confidence: 0.5, reason: 'x', basis: 'magic' } }),
    ).toBeNull()
  })

  it('bounds names, counts and text', () => {
    const parsed = parseRevisionLinkNames({
      superseded_by: 'x'.repeat(300),
      supersedes: Array.from({ length: 60 }, (_, i) => `f${i}.pdf`),
      change_summary: 'z'.repeat(REVISION_MAX_SUMMARY_LENGTH + 500),
    })
    expect(parsed?.supersededBy).toBeNull()
    expect(parsed?.supersedes).toHaveLength(REVISION_MAX_REFS)
    expect(parsed?.change?.text).toHaveLength(REVISION_MAX_SUMMARY_LENGTH)
  })
})

describe('referencedNames', () => {
  it('lists every other name once and never the document itself', () => {
    expect(
      referencedNames(
        names({
          supersededBy: 'Grundriss EG_C.pdf',
          supersedes: ['Grundriss EG_A.pdf', OWN],
          suggestion: { of: 'Grundriss EG_A.pdf', confidence: 0.5, reason: '', basis: 'name' },
          change: { text: 't', basis: OWN },
        }),
        OWN,
      ),
    ).toEqual(['Grundriss EG_C.pdf', 'Grundriss EG_A.pdf'])
  })
})

describe('resolveRevisionLinks', () => {
  it('resolves every name the reader may open', () => {
    expect(
      resolveRevisionLinks(
        names({
          supersededBy: 'Grundriss EG_C.pdf',
          supersedes: ['Grundriss EG_A.pdf'],
          suggestion: { of: 'Grundriss EG_A.pdf', confidence: 0.7, reason: 'Index', basis: 'name' },
          change: { text: 'Wand entfällt.', basis: 'Grundriss EG_A.pdf' },
        }),
        OWN,
        lookup,
      ),
    ).toEqual({
      supersededBy: { id: 'doc-c', filename: 'Grundriss EG_C.pdf' },
      supersedes: [{ id: 'doc-a', filename: 'Grundriss EG_A.pdf' }],
      suggestion: { of: { id: 'doc-a', filename: 'Grundriss EG_A.pdf' }, confidence: 0.7, reason: 'Index', basis: 'name' },
      changeSummary: { text: 'Wand entfällt.', basis: { id: 'doc-a', filename: 'Grundriss EG_A.pdf' } },
    })
  })

  it('reads a basis equal to the own name, or none, as the previous Fassung', () => {
    expect(resolveRevisionLinks(names({ change: { text: 'Neu', basis: OWN } }), OWN, lookup)?.changeSummary).toEqual({
      text: 'Neu',
      basis: 'previous',
    })
    expect(resolveRevisionLinks(names({ change: { text: 'Neu', basis: null } }), OWN, lookup)?.changeSummary?.basis).toBe(
      'previous',
    )
  })

  it('treats a reference to the document itself as no link', () => {
    expect(resolveRevisionLinks(names({ supersededBy: OWN, supersedes: [OWN] }), OWN, lookup)).toBeNull()
  })

  it('answers null for no names and for names that resolve to nothing', () => {
    expect(resolveRevisionLinks(null, OWN, lookup)).toBeNull()
    expect(resolveRevisionLinks(names({ supersededBy: 'weg.pdf' }), OWN, lookup)).toBeNull()
  })

  describe('privacy: a document the reader may not see', () => {
    const HELD = 'Gehaltsliste intern.xlsx'

    it('never lets a held document name reach the facts', () => {
      const facts = resolveRevisionLinks(
        names({
          supersededBy: HELD,
          supersedes: [HELD, 'Grundriss EG_A.pdf'],
          suggestion: { of: HELD, confidence: 0.9, reason: `Ersetzt ${HELD}`, basis: 'name' },
          change: { text: `Gegenüber ${HELD}: Spalte C entfällt.`, basis: HELD },
        }),
        OWN,
        lookup,
      )
      expect(JSON.stringify(facts)).not.toContain(HELD)
      expect(JSON.stringify(facts)).not.toContain('Gehalt')
      expect(facts).toEqual({
        supersededBy: null,
        supersedes: [{ id: 'doc-a', filename: 'Grundriss EG_A.pdf' }],
        suggestion: null,
        changeSummary: null,
      })
    })

    it('answers null when nothing else is left', () => {
      expect(
        resolveRevisionLinks(
          names({ supersededBy: HELD, change: { text: `Gegenüber ${HELD}`, basis: HELD } }),
          OWN,
          lookup,
        ),
      ).toBeNull()
    })
  })
})

describe('withComparedChange', () => {
  const NO_CHANGE = 'Keine inhaltliche Änderung aus den Zusammenfassungen erkennbar.'
  const older = { id: 'doc-a', filename: 'Grundriss EG_A.pdf' }
  const links = (changeSummary: RevisionLinks['changeSummary']): RevisionLinks => ({ supersededBy: null, supersedes: [older], suggestion: null, changeSummary })

  it('says what the comparison found against the revision before, in place of what the summaries guessed', () => {
    const compared = { olderDocumentId: 'doc-b', differences: 2, lines: ['Küche: 3,00, war 4,00', 'Schlafen: 6,00, war 5,00'] }
    expect(withComparedChange(links({ text: NO_CHANGE, basis: 'previous' }), 'doc-b', compared)?.changeSummary).toEqual({
      text: '- Küche: 3,00, war 4,00\n- Schlafen: 6,00, war 5,00',
      basis: 'previous',
    })
  })

  it('names the older document the comparison laid it on, and keeps at most five lines', () => {
    const lines = ['1', '2', '3', '4', '5', '6']
    const summary = withComparedChange(links(null), 'doc-b', { olderDocumentId: 'doc-a', differences: 6, lines })?.changeSummary
    expect(summary).toEqual({ text: '- 1\n- 2\n- 3\n- 4\n- 5', basis: older })
  })

  it('drops the summaries’ verdict when the comparison counted changes it cannot word, so the two never disagree', () => {
    const compared = { olderDocumentId: 'doc-b', differences: 1, lines: [] }
    expect(withComparedChange(links({ text: NO_CHANGE, basis: 'previous' }), 'doc-b', compared)?.changeSummary).toBeNull()
  })

  it('leaves the summaries be when the comparison found nothing or has not run', () => {
    const kept = links({ text: NO_CHANGE, basis: 'previous' })
    expect(withComparedChange(kept, 'doc-b', { olderDocumentId: 'doc-b', differences: 0, lines: [] })).toBe(kept)
    expect(withComparedChange(kept, 'doc-b', null)).toBe(kept)
    expect(withComparedChange(null, 'doc-b', null)).toBeNull()
  })
})

describe('the newer state a listing names for an older document', () => {
  const newer = (raw: object) => parseRevisionLinkNames({ newer_suggestion: { by: 'C.pdf', basis: 'title_block', reason: 'x', ...raw } })?.newer

  it('is known by its id where it has one', () => {
    expect(newer({ by_id: 'doc-c' })).toEqual({ by: 'doc-c', basis: 'title_block', reason: 'x', doubts: [] })
  })

  it('keeps a doubt this build does not know as a doubt', () => {
    expect(newer({ doubts: ['title', 'something new'] })?.doubts).toEqual(['title', 'reading'])
  })

  it('is dropped without a known basis', () => {
    expect(newer({ basis: 'guess' })).toBeUndefined()
  })
})
