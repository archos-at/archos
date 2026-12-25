/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { checkedNothing, checksCitationsOnly, findingKind, isDoubt, sanitizeConfidenceCheck } from './confidence-check'

describe('sanitizeConfidenceCheck', () => {
  test('keeps a judged check and bounds its findings', () => {
    const findings = Array.from({ length: 12 }, (_, i) => ({
      statement: `s${i}`,
      problem: 'unbacked',
      reason: 'r',
      source: 'none',
    }))
    const check = sanitizeConfidenceCheck({ status: 'judged', level: 'medium', findings })
    expect(check?.level).toBe('medium')
    expect(check?.findings).toHaveLength(8)
  })

  test('keeps the cited sources checked, from either spelling', () => {
    const wire = { status: 'judged', level: 'high', findings: [], sources_checked: 4 }
    const check = sanitizeConfidenceCheck(wire)
    expect(check).toEqual({
      status: 'judged',
      level: 'high',
      findings: [],
      sourcesChecked: 4,
    })
    expect(checksCitationsOnly(check)).toBe(true)
    expect(
      sanitizeConfidenceCheck({ ...wire, sources_checked: undefined, sourcesChecked: 1 })
        ?.sourcesChecked
    ).toBe(1)
  })

  test('a check without the sources it checked was made under the old rule', () => {
    expect(checksCitationsOnly(sanitizeConfidenceCheck({ status: 'judged', level: 'low' }))).toBe(
      false
    )
    expect(
      checksCitationsOnly(
        sanitizeConfidenceCheck({ status: 'judged', level: 'low', sources_checked: -1 })
      )
    ).toBe(false)
  })

  test('reads an unbacked finding without a source as law without a citation', () => {
    const base = { statement: 's', reason: '' }
    expect(findingKind({ ...base, problem: 'unbacked', source: 'none' })).toBe('lawUncited')
    expect(findingKind({ ...base, problem: 'unbacked', source: '[2] OIB' })).toBe('sourceSilent')
    expect(findingKind({ ...base, problem: 'contradicted', source: 'none' })).toBe('contradicted')
  })

  test('keeps a condition left out as a note and an absence nobody read up on as a doubt', () => {
    const wire = {
      status: 'judged',
      level: 'medium',
      sources_checked: 2,
      findings: [
        { statement: 'No further participants', problem: 'uncovered', reason: 'The sheet was not read.', source: 'none' },
        { statement: 'At most 40 m', problem: 'omitted', reason: 'Only on one level.', source: '[1] Guideline' },
      ],
    }
    const findings = sanitizeConfidenceCheck(wire)?.findings ?? []
    expect(findings.map(findingKind)).toEqual(['uncovered', 'omitted'])
    expect(findings.map(isDoubt)).toEqual([true, false])
  })

  test('a judged check without a level checked nothing, and says so', () => {
    const check = sanitizeConfidenceCheck({ status: 'judged', sources_checked: 0 })
    expect(check).toEqual({ status: 'judged', findings: [], sourcesChecked: 0 })
    expect(checkedNothing(check)).toBe(true)
    expect(checkedNothing(sanitizeConfidenceCheck(check))).toBe(true)
    expect(checkedNothing(sanitizeConfidenceCheck({ status: 'unavailable' }))).toBe(false)
  })

  test('a level stored for an answer nothing was checked in is dropped', () => {
    const stored = { status: 'judged', level: 'high', findings: [], sourcesChecked: 0 }
    expect(checkedNothing(sanitizeConfidenceCheck(stored))).toBe(true)
    expect(sanitizeConfidenceCheck({ ...stored, sourcesChecked: 1 })?.level).toBe('high')
    expect(sanitizeConfidenceCheck({ ...stored, sourcesChecked: undefined })?.level).toBe('high')
  })

  test('a level that rests on a finding stays, even of a kind this version does not know', () => {
    const law = { statement: 'A handrail is required', problem: 'unbacked', reason: '', source: 'none' }
    const stored = { status: 'judged', level: 'medium', sourcesChecked: 0 }
    expect(sanitizeConfidenceCheck({ ...stored, findings: [law] })?.level).toBe('medium')
    expect(sanitizeConfidenceCheck({ ...stored, findings: [{ ...law, problem: 'newer' }] })?.level).toBe('medium')
  })

  test('keeps a long finding reason whole up to its bound', () => {
    const reason = 'Fußnote 5 erlaubt R 60. '.repeat(35)
    const check = sanitizeConfidenceCheck({
      status: 'judged',
      level: 'low',
      findings: [{ statement: 'R 90 im 3. OG', problem: 'contradicted', reason, source: '[1]' }],
    })
    expect(check?.findings[0]?.reason).toBe(reason.trim())
    expect(
      sanitizeConfidenceCheck({
        status: 'judged',
        level: 'low',
        findings: [{ statement: 's', problem: 'contradicted', reason: 'r'.repeat(1_200), source: 'none' }],
      })?.findings[0]?.reason
    ).toHaveLength(1_000)
  })

  test('drops a finding of an unknown kind and reads a judged check with an unknown level as unavailable', () => {
    expect(
      sanitizeConfidenceCheck({
        status: 'judged',
        level: 'low',
        findings: [{ statement: 'x', problem: 'invented', reason: '', source: '' }],
      })?.findings
    ).toEqual([])
    for (const unknown of [{ level: 'certain' }, { level: 'certain', sources_checked: 0 }, {}])
      expect(sanitizeConfidenceCheck({ status: 'judged', ...unknown })).toEqual({
        status: 'unavailable',
        findings: [],
      })
  })

  test('keeps why an unavailable check gave no level, from the wire and from stored provenance', () => {
    const wire = {
      status: 'unavailable',
      unavailable_reason: {
        cause: 'unparseable',
        finish_reason: 'length',
        truncated: true,
        elapsed_ms: 9100,
        evidence_chars: 58000,
        answer_chars: 2400,
      },
    }
    const stored = {
      status: 'unavailable',
      findings: [],
      unavailableReason: {
        cause: 'unparseable',
        finishReason: 'length',
        truncated: true,
        elapsedMs: 9100,
        evidenceChars: 58000,
        answerChars: 2400,
      },
    }
    expect(sanitizeConfidenceCheck(wire)).toEqual(stored)
    expect(sanitizeConfidenceCheck(stored)).toEqual(stored)
    expect(
      sanitizeConfidenceCheck({ status: 'unavailable', unavailable_reason: { cause: 'error', error_type: 'x'.repeat(500) } })
        ?.unavailableReason?.errorType
    ).toHaveLength(100)
  })

  test('an unknown cause, or a reason on a judged check, is dropped', () => {
    expect(sanitizeConfidenceCheck({ status: 'unavailable', unavailable_reason: { cause: 'gremlins' } })).toEqual({
      status: 'unavailable',
      findings: [],
    })
    expect(
      sanitizeConfidenceCheck({ status: 'judged', level: 'high', unavailable_reason: { cause: 'timeout' } })
    ).toEqual({ status: 'judged', level: 'high', findings: [] })
  })

  test('anything else is no check', () => {
    expect(sanitizeConfidenceCheck(null)).toBeUndefined()
    expect(sanitizeConfidenceCheck({ status: 'maybe' })).toBeUndefined()
  })
})
