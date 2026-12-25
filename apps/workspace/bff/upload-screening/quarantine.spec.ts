// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import {
  describeQuarantineReason,
  findingsOf,
  firstFinding,
  heldSentenceKey,
  quarantineNoticePayload,
  quarantineVerdictOf,
  auditedQuarantineReasons,
  AUDITED_REASONS_CUT_MARK,
  AUDITED_REASONS_MAX_CHARS,
} from './quarantine'

const t = translatorFor(filesCopy, 'de')

const stored = {
  reasons: [
    { kind: 'term', term: 'Lohnzettel', count: 2, pages: [1, 3] },
    { kind: 'iban', count: 1, pages: [2], sample: 'AT61 •••• •••• •••• 1234' },
  ],
  checked: 'partial',
}

describe('the typed verdict (ADR-0113)', () => {
  it('is read as the file service told it', () => {
    expect(quarantineVerdictOf({ quarantine: stored })).toEqual(stored)
  })

  it('answers null for a row without one, and for a malformed one', () => {
    expect(quarantineVerdictOf({ quarantine: null })).toBeNull()
    expect(quarantineVerdictOf({})).toBeNull()
    expect(quarantineVerdictOf({ quarantine: { reasons: 'none' } })).toBeNull()
    expect(quarantineVerdictOf({ quarantine: { reasons: [{ count: 1 }] } })).toBeNull() // a reason with no kind is damage, not a new rule
  })

  it('records a kind this build does not know by its name in the audit trail', () => {
    expect(auditedQuarantineReasons({ reasons: [{ kind: 'passport' }] })).toBe('passport')
  })

  it('says when the audited reasons were cut', () => {
    const many = { reasons: Array.from({ length: 10 }, (_, n) => ({ kind: 'term' as const, term: `${n}`.padEnd(40, 'x') })) }
    const audited = auditedQuarantineReasons(many)
    expect(audited).toHaveLength(AUDITED_REASONS_MAX_CHARS)
    expect(audited.endsWith(AUDITED_REASONS_CUT_MARK)).toBe(true)
    expect(auditedQuarantineReasons({ reasons: [{ kind: 'iban' }] })).toBe('iban')
  })
})

describe('a verdict this build only half knows', () => {
  it('keeps the reasons it can read when one has a kind it does not know', () => {
    const verdict = quarantineVerdictOf({
      quarantine: {
        reasons: [
          { kind: 'passport', count: 1, pages: [4] },
          { kind: 'term', term: 'Lohnzettel', count: 1, pages: [2] },
        ],
      },
    })
    expect(verdict?.reasons.map((reason) => reason.kind)).toEqual(['other', 'term'])
    const [unknown] = verdict?.reasons ?? []
    expect(describeQuarantineReason(unknown, t)).toBe('Eine Regel, die hier nicht näher beschrieben ist · Seite 4')
  })
})

describe('describing a reason', () => {
  it('says plainly when a finding has no page to open', () => {
    expect(describeQuarantineReason({ kind: 'term', term: 'Lohnzettel', count: 1, pages: [] }, t)).toBe(
      '„Lohnzettel“ im Text · ohne Seitenangabe'
    )
  })

  it('says the term and the pages', () => {
    const verdict = quarantineVerdictOf({ quarantine: stored })
    expect(verdict && describeQuarantineReason(verdict.reasons[0], t)).toBe('„Lohnzettel“ im Text · Seiten 1, 3')
  })

  it('shows a detector hit only by its masked sample', () => {
    const verdict = quarantineVerdictOf({ quarantine: stored })
    expect(verdict && describeQuarantineReason(verdict.reasons[1], t)).toBe('IBAN AT61 •••• •••• •••• 1234 · Seite 2')
  })

  it('says there are more pages when the job listed only some', () => {
    const cut = quarantineVerdictOf({
      quarantine: { reasons: [{ kind: 'term', term: 'Lohnzettel', count: 80, pages: [1, 3], pages_truncated: true }] },
    })
    expect(cut && describeQuarantineReason(cut.reasons[0], t)).toBe('„Lohnzettel“ im Text · Seiten 1, 3, …')
  })
})

describe('where a finding is', () => {
  it('opens a term on each of its pages, with the term marked', () => {
    const verdict = quarantineVerdictOf({ quarantine: stored })
    expect(verdict && findingsOf(verdict.reasons[0])).toEqual([
      { page: 1, highlight: 'Lohnzettel' },
      { page: 3, highlight: 'Lohnzettel' },
    ])
  })

  it('opens a detector hit at its page and marks nothing, because its value is never stored', () => {
    const verdict = quarantineVerdictOf({ quarantine: stored })
    expect(verdict && findingsOf(verdict.reasons[1])).toEqual([{ page: 2, highlight: null }])
  })

  it('opens a held document at its first finding, and nowhere when no reason has a page', () => {
    expect(firstFinding(quarantineVerdictOf({ quarantine: stored }))).toEqual({ page: 1, highlight: 'Lohnzettel' })
    expect(firstFinding({ reasons: [{ kind: 'term', term: 'Lohn' }] })).toBeNull()
    expect(firstFinding(null)).toBeNull()
  })
})

describe('heldSentenceKey', () => {
  const reason = { kind: 'term' as const, term: 'Lohnzettel', count: 1, pages: [1] }

  it('claims no model saw the file only when no model did', () => {
    expect(heldSentenceKey({ reasons: [reason] })).toBe('ingestFailure.quarantined')
    expect(heldSentenceKey({ reasons: [reason], checked: 'partial', after_transcription: true })).toBe(
      'ingestFailure.quarantinedAfterTranscription'
    )
  })

  it('claims nothing about the content when there is nothing to list', () => {
    expect(heldSentenceKey(null)).toBe('ingestFailure.quarantinedUnreadable')
    expect(heldSentenceKey({ reasons: [] })).toBe('ingestFailure.quarantinedUnreadable')
    expect(heldSentenceKey({ reasons: [], omitted: 2 })).toBe('ingestFailure.quarantined')
  })
})

describe('quarantineNoticePayload', () => {
  it('names the file and its kind of reason, never the value', () => {
    const payload = quarantineNoticePayload({
      filename: 'Lohnzettel.pdf',
      quarantine: { reasons: [{ kind: 'iban', count: 1, sample: 'AT61 •••• •••• •••• 3201' }] },
    })
    expect(payload).toEqual({ subject: 'Lohnzettel.pdf', variant: 'iban' })
  })

  it('writes the variant even when the verdict names none, so a collapsed row keeps no earlier file’s reason', () => {
    expect(quarantineNoticePayload({ filename: 'Altbestand.docx', quarantine: null })).toEqual({
      subject: 'Altbestand.docx',
      variant: null,
    })
    expect(
      quarantineNoticePayload({ filename: 'Neu.pdf', quarantine: { reasons: [{ kind: 'passport', count: 1 }] } })
    ).toEqual({ subject: 'Neu.pdf', variant: null })
  })
})
