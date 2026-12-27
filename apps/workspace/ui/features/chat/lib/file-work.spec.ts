// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
/**
 * @vitest-environment node
 */

import { describe, expect, test } from 'vitest'
import type { StepDetailValue, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { storedSteps } from '@/test-utils/wire-v2-steps'
import { fileRuns, fileWork, resultText } from './file-work'

let clock = 0

const run = (
  id: string,
  detail: Record<string, StepDetailValue>,
  { complete = true, key = 'status.action.fileMake', values = {} as Record<string, string> } = {}
): StoredThinkingStep => ({
  id: `status:file-run:${id}`,
  userMessageId: 'u1',
  timestamp: new Date(Date.UTC(2026, 10, 18, 9, 0, clock++)).toISOString(),
  isComplete: complete,
  kind: 'status',
  slot: `file-run:${id}`,
  turnEvent: { key, values },
  detail,
})

const skill = (name: string): StoredThinkingStep => ({
  id: `skill:${name}`,
  userMessageId: 'u1',
  timestamp: new Date(Date.UTC(2026, 10, 18, 9, 0, clock++)).toISOString(),
  isComplete: true,
  kind: 'skill',
  skill: name,
  detail: { phase: 'loaded', hidden: false },
})

const making = { writes: ['Raumbuch.xlsx'], attempt: 1 }

describe('fileWork', () => {
  test('a file the run wrote but that was not kept is a failure with its reason, never „Erstellt“', () => {
    const [work] = fileWork(
      [run('a', { ...making, status: 'ok', made: [], failed: ['Raumbuch.xlsx'], failed_reasons: ['too_large'] })],
      false
    )
    expect(work).toMatchObject({ file: 'Raumbuch.xlsx', outcome: 'failed', failedKind: 'make', failedReason: 'too_large' })
    expect(work.phases.map((phase) => [phase.kind, phase.state])).toEqual([['make', 'failed']])
  })

  test('the final row names the files the run kept and the ones it did not', () => {
    const works = fileWork(
      [
        run('a', {
          writes: ['….xlsx'],
          status: 'ok',
          made: ['Raumbuch.xlsx'],
          failed: ['Plan.pdf'],
          failed_reasons: ['not_written'],
        }),
      ],
      false
    )
    expect(works.map((work) => [work.file, work.outcome, work.failedReason])).toEqual([
      ['Raumbuch.xlsx', 'made', undefined],
      ['Plan.pdf', 'failed', 'not_written'],
    ])
  })

  test('a file made on the first try is one row: prepared, made', () => {
    const [work] = fileWork(
      [skill('xlsx'), run('a', { ...making, status: 'ok', made: ['Raumbuch.xlsx'], elapsed_ms: 900 })],
      false
    )
    expect(work).toMatchObject({ file: 'Raumbuch.xlsx', format: 'excel', outcome: 'made', steps: 2 })
    expect(work.phases.map((phase) => [phase.kind, phase.state])).toEqual([
      ['prepare', 'done'],
      ['make', 'done'],
    ])
  })

  test('only the guide for its own format counts as preparing a file', () => {
    const steps = [
      skill('xlsx'),
      run('a', { writes: ['Bericht.docx'], status: 'ok', made: ['Bericht.docx'] }),
      skill('making-files'),
      run('b', { writes: ['Plan.pdf'], status: 'ok', made: ['Plan.pdf'] }),
    ]
    expect(fileWork(steps, false).map((work) => work.phases[0].kind)).toEqual(['make', 'prepare'])
  })

  test('an answer stored under the guide’s old name still shows its preparation', () => {
    const [work] = fileWork([skill('execute'), run('a', { writes: ['Plan.pdf'], status: 'ok', made: ['Plan.pdf'] })], false)
    expect(work.phases[0].kind).toBe('prepare')
  })

  test('a failed attempt the agent retried is the same phase, never an error', () => {
    const steps = [
      run('a', { ...making, status: 'error' }),
      run('b', { ...making, attempt: 2, status: 'ok', made: ['Raumbuch.xlsx'] }),
    ]
    const [work] = fileWork(steps, false)
    expect(work.outcome).toBe('made')
    expect(work.phases).toEqual([{ kind: 'make', state: 'done', attempts: 2 }])
    expect(work.steps).toBe(1)
  })

  test('while the turn runs, a failed attempt still reads as working on it', () => {
    const steps = [run('a', { ...making, status: 'error' })]
    expect(fileWork(steps, true)[0]).toMatchObject({ outcome: 'running', attempts: 1 })
    const retrying = [...steps, run('b', { ...making, attempt: 2 }, { complete: false })]
    expect(fileWork(retrying, true)[0]).toMatchObject({ outcome: 'running', attempts: 2 })
  })

  test('the last attempt failing when the answer settles is a failure of that phase', () => {
    const steps = [run('a', { ...making, status: 'error' }), run('b', { ...making, status: 'timeout' })]
    expect(fileWork(steps, false)[0]).toMatchObject({ outcome: 'failed', failedKind: 'make' })
  })

  test('a run that never finished is a failure once the turn is over', () => {
    expect(fileWork([run('a', making, { complete: false })], false)[0].outcome).toBe('failed')
  })

  test('an existing file rewritten is an edit, a read back is a check', () => {
    const steps = [
      run('a', { writes: ['Raumbuch.xlsx'], editing: ['Raumbuch.xlsx'], status: 'ok', changed: ['Raumbuch.xlsx'] }),
      run('b', { reads: ['Raumbuch.xlsx'], status: 'ok', result: '12' }),
    ]
    const [work] = fileWork(steps, false)
    expect(work.outcome).toBe('edited')
    expect(work.phases.map((phase) => phase.kind)).toEqual(['edit', 'check'])
  })

  test('a run with no file is a calculation with its result and inputs', () => {
    const [work] = fileWork(
      [
        run('a', {
          status: 'ok',
          result: '{"summe": 92.87}',
          documents: ['Raumliste.xlsx', 'Plan.pdf'],
          document_ids: ['doc-1', ''],
        }),
      ],
      false
    )
    expect(work).toMatchObject({ outcome: 'calculated', result: '{"summe": 92.87}' })
    expect(work.file).toBeUndefined()
    expect(work.documents).toEqual([{ name: 'Raumliste.xlsx', documentId: 'doc-1' }, { name: 'Plan.pdf' }])
  })

  test('a result cut short is left out, not replaced by an earlier one', () => {
    const steps = [run('a', { status: 'ok', result: '12' }), run('b', { status: 'ok', result: '15 Zeilen und …' })]
    const [work] = fileWork(steps, false)
    expect(work.outcome).toBe('calculated')
    expect(work.result).toBeUndefined()
  })

  test('several files in one turn are one row each, in the order they appeared', () => {
    const steps = [
      run('a', { writes: ['a.docx', 'b.pdf'], status: 'ok', made: ['a.docx', 'b.pdf'] }),
      run('c', { status: 'ok', result: '3' }),
      run('d', { writes: ['Raumbuch.xlsx'], status: 'ok', made: ['Raumbuch.xlsx'] }),
    ]
    expect(fileWork(steps, false).map((work) => [work.file ?? 'calc', work.outcome])).toEqual([
      ['a.docx', 'made'],
      ['b.pdf', 'made'],
      ['calc', 'calculated'],
      ['Raumbuch.xlsx', 'made'],
    ])
  })

  test('a helper run between the files is no row of its own', () => {
    const made = run('b', { ...making, status: 'ok', made: ['Raumbuch.xlsx'] })
    const files = (steps: StoredThinkingStep[], live = false) => fileWork(steps, live).map((work) => work.file)
    expect(files([run('a', { status: 'ok' }), made])).toEqual(['Raumbuch.xlsx'])
    expect(files([run('a', { status: 'ok', result: 'gelesen' }), made])).toEqual(['Raumbuch.xlsx'])
    expect(files([run('a', { status: 'error' }), made])).toEqual(['Raumbuch.xlsx'])
    expect(files([made, run('c', {}, { complete: false })], true)).toEqual(['Raumbuch.xlsx'])
  })

  test('a failed step nothing made good stays in sight', () => {
    const steps = [run('b', { ...making, status: 'ok', made: ['Raumbuch.xlsx'] }), run('c', { status: 'error' })]
    expect(fileWork(steps, false).map((work) => work.outcome)).toEqual(['made', 'failed'])
  })

  test('a cut-off text is no result', () => {
    expect(fileWork([run('a', { status: 'ok', result: '12 Zeilen und …' })], false)[0].result).toBeUndefined()
  })

  test('the stored turn reads the same as the live one', () => {
    const steps = storedSteps([
      {
        id: 'status:file-run:x',
        kind: 'status',
        slot: 'file-run:x',
        key: 'status.action.fileMake',
        values: { file: 'Raumbuch.xlsx', format: 'xlsx' },
        detail: { writes: ['Raumbuch.xlsx'], attempt: 1, status: 'ok', made: ['Raumbuch.xlsx'], elapsed_ms: 40 },
      },
    ])
    expect(fileRuns(steps)[0]).toMatchObject({ status: 'ok', made: ['Raumbuch.xlsx'], elapsedMs: 40 })
  })
})

describe('resultText', () => {
  test('numbers are written the office way', () => {
    expect(resultText('{"summe": 92.87}', 'de')).toBe('summe 92,87')
    expect(resultText('1234.5', 'de')).toBe('1.234,5')
    expect(resultText('1234.5', 'en')).toBe('1,234.5')
    expect(resultText('fertig', 'de')).toBe('fertig')
  })
})
