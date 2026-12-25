// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ConfidenceCheck } from '@/lib/conversations/confidence-check'
import type { FailedSteps } from './failed-steps'
import {
  answerAsksBack,
  headerStatus,
  headerWarning,
  worstFinding,
  type HeaderStatusInput,
  type WorstFinding,
} from './derivation-header'

type Problem = 'unbacked' | 'contradicted'

const finding = (problem: Problem) => ({
  statement: 'Im Burgenland gilt die Ausgabe April 2019.',
  problem,
  reason: 'Keine Passage belegt das Datum.',
  source: problem === 'contradicted' ? '[1]' : 'none',
})

const judged = (level: 'low' | 'medium' | 'high', ...problems: Problem[]): ConfidenceCheck => ({
  status: 'judged',
  level,
  findings: problems.map(finding),
  sourcesChecked: 1,
})

const settled: HeaderStatusInput = {
  isThinking: false,
  isWaiting: false,
  isInterrupted: false,
  isRecoveryPending: false,
  isStopped: false,
  asksBack: false,
  worst: null,
}

const sinking: WorstFinding = { problem: 'contradicted', findings: [finding('contradicted'), finding('contradicted')], sinks: true }

describe('worstFinding', () => {
  it('names the contradictions, each with the source it was checked against', () => {
    expect(worstFinding(judged('low', 'unbacked', 'contradicted', 'unbacked'))).toEqual({
      problem: 'contradicted',
      findings: [finding('contradicted')],
      sinks: true,
    })
  })

  it('names no contradiction held against nothing a reader could open', () => {
    const check = judged('low', 'contradicted')
    expect(worstFinding({ ...check, findings: check.findings.map((one) => ({ ...one, source: 'none' })) })).toBeNull()
  })

  it('never names an unbacked statement in the header, whatever the level', () => {
    expect(worstFinding(judged('medium', 'unbacked', 'unbacked'))).toBeNull()
    expect(worstFinding(judged('low', 'unbacked'))).toBeNull()
  })

  it('names nothing for a check made under the old rule, which judged every sentence', () => {
    const old: ConfidenceCheck = {
      status: 'judged',
      level: 'low',
      findings: [finding('contradicted')],
    }
    expect(worstFinding(old)).toBeNull()
  })

  it('has nothing to name for a clean, unavailable or missing check', () => {
    expect(worstFinding(judged('high'))).toBeNull()
    expect(worstFinding({ status: 'unavailable', findings: [] })).toBeNull()
    expect(worstFinding(undefined)).toBeNull()
  })
})

describe('headerStatus', () => {
  it('is done for an answer the check found nothing in', () => {
    expect(headerStatus(settled)).toBe('done')
  })

  it('is flagged, not done, when any step of the turn failed; a question back still says so', () => {
    expect(headerStatus({ ...settled, someFailed: true })).toBe('flagged')
    expect(headerStatus({ ...settled, someFailed: true, asksBack: true })).toBe('askedBack')
  })

  it('is flagged, not done, when every step of the turn failed', () => {
    expect(headerStatus({ ...settled, nothingWorked: true })).toBe('flagged')
    expect(headerStatus({ ...settled, nothingWorked: true, asksBack: true })).toBe('flagged')
  })

  it('is askedBack for an answer that asks back', () => {
    expect(headerStatus({ ...settled, asksBack: true })).toBe('askedBack')
  })

  it('ranks a finding that sinks the answer above asking back', () => {
    expect(headerStatus({ ...settled, asksBack: true, worst: sinking })).toBe('flagged')
  })

  it('leaves the verdict out until the turn ended with an answer', () => {
    const verdict = { asksBack: true, worst: sinking }
    expect(headerStatus({ ...settled, ...verdict, isThinking: true })).toBe('live')
    expect(headerStatus({ ...settled, ...verdict, isWaiting: true })).toBe('waiting')
    expect(headerStatus({ ...settled, ...verdict, isInterrupted: true })).toBe('interrupted')
    expect(
      headerStatus({ ...settled, ...verdict, isInterrupted: true, isRecoveryPending: true })
    ).toBe('recovering')
    expect(headerStatus({ ...settled, ...verdict, isStopped: true })).toBe('stopped')
    expect(headerStatus({ ...settled, ...verdict, endedAs: 'failed' })).toBe('failed')
    expect(headerStatus({ ...settled, ...verdict, endedAs: 'handed_off' })).toBe('handedOff')
    expect(headerStatus({ ...settled, ...verdict, endedAs: 'refused' })).toBe('refused')
  })
})

describe('headerWarning', () => {
  const failedBy: FailedSteps = [{ verb: 'search', status: 'error' }]
  const calls = { failedBy, open: 2 }

  it('puts a contradiction above a failed call and an open point', () => {
    expect(headerWarning('flagged', sinking, calls)).toEqual({ kind: 'contradicted', count: 2 })
  })

  it('keeps a failed call above an open point when the check found nothing', () => {
    expect(headerWarning('done', null, calls)).toEqual({ kind: 'failed', count: 1, failed: failedBy })
    expect(headerWarning('done', null, { failedBy: [], open: 2 })).toEqual({ kind: 'open', count: 2 })
  })

  it('keeps a contradiction and a failed file beside a model change, and leaves out the calls', () => {
    expect(headerWarning('done', null, calls, true)).toBeNull()
    expect(headerWarning('flagged', sinking, calls, true)).toEqual({ kind: 'contradicted', count: 2 })
    expect(headerWarning('done', null, { ...calls, files: 1 }, true)).toEqual({ kind: 'files', count: 1 })
  })

  it('carries the finding on an answer that asked back', () => {
    expect(headerWarning('askedBack', sinking, calls)).toEqual({ kind: 'contradicted', count: 2 })
  })

  it('says nothing while the turn is not settled with an answer', () => {
    expect(headerWarning('live', sinking, calls)).toBeNull()
    expect(headerWarning('stopped', null, calls)).toBeNull()
  })
})

describe('answerAsksBack', () => {
  it('reads the last line of an uncited answer as a question back', () => {
    const text = 'Das hängt vom Landesrecht ab.\n\nIn welchem Land und Bundesland liegt das Bauvorhaben?'
    expect(answerAsksBack(text, 0)).toBe(true)
  })

  it('accepts a question inside emphasis or quotes', () => {
    expect(answerAsksBack('**Liegt das Grundstück in Graz?**', 0)).toBe(true)
  })

  it('is false for a cited answer under an assumption that invites a correction', () => {
    const text =
      'Ich gehe von Wien aus. Die Absturzsicherung muss mindestens 1,00 m hoch sein [1].\n\n' +
      'Liegt das Projekt in einem anderen Bundesland?\n\n## Quellen\n- [1] [KB] oib-rl_4.pdf, p.11'
    expect(answerAsksBack(text, 1)).toBe(false)
    expect(answerAsksBack(text, 0)).toBe(false)
  })

  it('is false for an answer that ends with a statement, or has a question mid-text', () => {
    expect(answerAsksBack('Gilt das auch hier? Ja, ab 12 m sind es 1,10 m.', 0)).toBe(false)
    expect(answerAsksBack(undefined, 0)).toBe(false)
    expect(answerAsksBack('', 0)).toBe(false)
  })
})
