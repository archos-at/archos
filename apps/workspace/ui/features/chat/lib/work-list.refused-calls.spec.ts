// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import {
  sanitizeThinkingSteps,
  type StoredAction,
  type StoredThinkingStep,
} from '@/lib/conversations/message-provenance'
import {
  correctedCallScene,
  correctingLiveScene,
  foldScene,
  givenUpCallScene,
  repeatedScriptScene,
  retriedCallScene,
} from '@/test-utils/work-list-scenes'
import { call, retrievalOf } from '@/test-utils/work-list-scene-steps'
import { derivationOverview, openPoints } from './derivation-basis'
import { retrievalRounds } from './retrieval-rounds'
import { allRows, roundGist, withActionRounds, workRounds } from './work-list'
import { workParts } from './work-sentence'

const tDe = translatorFor(chatCopy, 'de')

const reloaded = (steps: readonly StoredThinkingStep[]): StoredThinkingStep[] =>
  sanitizeThinkingSteps(JSON.parse(JSON.stringify(steps)))!

const rowsOf = (steps: readonly StoredThinkingStep[], live = false) =>
  workRounds(steps, live).flatMap(allRows)

const idsOf = (steps: readonly StoredThinkingStep[], live = false) =>
  rowsOf(steps, live).map((row) => row.id)

const LOOKUP: StoredAction = { verb: 'law', status: 'ok', operation: 'law-lookup' }
const REFUSED: StoredAction = { ...LOOKUP, status: 'error', failure: 'misfit' }

const turn = (...calls: Array<{ round?: number; action: StoredAction }>): StoredThinkingStep[] =>
  calls.map(({ round, action }, index) => ({
    id: `c${index}`,
    userMessageId: 'msg-1',
    kind: 'action',
    isComplete: true,
    timestamp: new Date(Date.UTC(2026, 9, 22, 10, 0, index)).toISOString(),
    ...(round === undefined ? {} : { round }),
    action,
  }))

describe.each([
  ['as the turn left it', (steps: StoredThinkingStep[]) => steps],
  ['after a reload', reloaded],
])('a refused call the agent then sent in a form that fits, %s', (_name, seen) => {
  const steps = seen(foldScene(correctedCallScene()))

  test('leaves no row, no count, no open point and no warning', () => {
    expect(idsOf(steps)).toEqual(['call:r3', 'call:r4'])
    expect(workRounds(steps).map(roundGist)).toMatchObject([
      { calls: 2, misses: 0, failed: 0, marks: [{ verb: 'law' }, { verb: 'search' }] },
    ])
    expect(openPoints(tDe, workRounds(steps))).toEqual([])
    expect(derivationOverview(steps, [])).toMatchObject({ steps: 2, failed: 0, open: 0 })
  })

  test('a round of nothing but refused calls is no step of its own; the next one says what it was for', () => {
    const rounds = withActionRounds(retrievalRounds(steps), steps)
    expect(rounds.map(({ index, reason }) => [index, reason])).toEqual([
      [2, 'In der Bauordnung für Wien nachsehen, wie viele Stellplätze die Garage braucht.'],
    ])
  })

  test('a next round with a sentence of its own keeps it', () => {
    const spoken = seen(
      foldScene([...correctedCallScene(), retrievalOf(3000, 2, 'Mit der Paragrafenzahl nachsehen.')])
    )
    expect(withActionRounds(retrievalRounds(spoken), spoken).map((round) => round.reason)).toEqual([
      'Mit der Paragrafenzahl nachsehen.',
    ])
  })

  test('the calls of a script count as made good by a later run of it', () => {
    const script = seen(foldScene(repeatedScriptScene()))
    expect(idsOf(script)).toEqual(['call:s4', 'call:s5'])
    expect(derivationOverview(script, [])).toMatchObject({ steps: 2, failed: 0, open: 0 })
  })

  test('a call the agent gave up stays, in plain words', () => {
    const given = seen(foldScene(givenUpCallScene()))
    expect(derivationOverview(given, [])).toMatchObject({ steps: 4, failed: 3 })
    const parts = Object.fromEntries(rowsOf(given).map((row) => [row.id, workParts(tDe, row.action)]))
    expect(parts['call:r2']).toMatchObject({
      result: 'fehlgeschlagen',
      tone: 'error',
      note: 'das Ergebnis fehlt in der Antwort',
    })
    expect(parts['call:r5']).toMatchObject({ result: 'fehlgeschlagen', note: 'es wurde nichts geändert' })
    expect(openPoints(tDe, workRounds(given))).toEqual([
      'In der Antwort fehlt, was die Abfrage im RIS nach „Bauordnung für Wien“ ergeben hätte.',
      'In der Antwort fehlt, was die Abfrage im RIS nach „Garagengesetz“ ergeben hätte.',
      'Nicht ausgeführt: Chat löschen. Es wurde nichts geändert.',
    ])
  })
})

describe('what makes a refused call good', () => {
  const kept = (...calls: Parameters<typeof turn>) => idsOf(turn(...calls)).includes('c0')

  test('the same operation in a later round, with or without a hit', () => {
    expect(kept({ round: 1, action: REFUSED }, { round: 2, action: LOOKUP })).toBe(false)
    expect(kept({ round: 1, action: REFUSED }, { round: 2, action: { ...LOOKUP, status: 'empty' } })).toBe(false)
    expect(kept({ action: REFUSED }, { action: LOOKUP })).toBe(false)
  })

  test('not another operation, not one that failed too, not one before it', () => {
    const search: StoredAction = { verb: 'search', status: 'ok', operation: 'knowledge-search' }
    expect(kept({ round: 1, action: REFUSED }, { round: 2, action: search })).toBe(true)
    expect(kept({ round: 1, action: REFUSED }, { round: 2, action: { ...REFUSED, failure: 'busy' } })).toBe(true)
    expect(idsOf(turn({ round: 1, action: LOOKUP }, { round: 2, action: REFUSED }))).toContain('c1')
  })

  test('not a call sent beside it, which knew nothing of the refusal', () => {
    expect(kept({ round: 1, action: REFUSED }, { round: 1, action: LOOKUP })).toBe(true)
  })

  const change = (operation: string, target: string, rest: Partial<StoredAction> = {}): StoredAction => ({
    verb: 'workspace',
    status: 'ok',
    operation,
    target,
    ...rest,
  })
  const refused = { status: 'error', failure: 'misfit' } as const

  test('a change is made good by the same change only, a proposal of it included', () => {
    const deleteChat = change('conversation-change', 'conversation-delete', refused)
    const renamed = change('conversation-change', 'conversation-update')
    const proposed = change('conversation-change', 'conversation-delete', { proposed: true })
    expect(kept({ round: 1, action: deleteChat }, { round: 2, action: renamed })).toBe(true)
    expect(kept({ round: 1, action: deleteChat }, { round: 2, action: proposed })).toBe(false)
  })

  test('the same change on the shelf it belongs on is the same change', () => {
    const onProject = change('folder-change', 'project-folder-create', refused)
    const onOffice = change('folder-change', 'office-shelf-folder-create')
    const binned = change('folder-change', 'office-shelf-folder-delete')
    expect(kept({ round: 1, action: onProject }, { round: 2, action: onOffice })).toBe(false)
    expect(kept({ round: 1, action: onProject }, { round: 2, action: binned })).toBe(true)
  })

  test('a call that named no variant is made good by the one it then named', () => {
    const unnamed = change('project-update', 'project-update', refused)
    expect(kept({ round: 1, action: unnamed }, { round: 2, action: change('project-update', 'project-rename') })).toBe(false)
  })

  test('a refusal stored without its operation is never matched by guess', () => {
    const bare: StoredAction = { verb: 'law', status: 'error', failure: 'misfit' }
    expect(kept({ round: 1, action: bare }, { round: 2, action: { verb: 'law', status: 'ok' } })).toBe(true)
  })

  test('a failure stored without a kind stays the failure it was', () => {
    const old: StoredAction = { verb: 'law', status: 'error', query: 'Garagengesetz' }
    const steps = reloaded(turn({ round: 1, action: old }, { round: 2, action: { verb: 'law', status: 'ok', query: 'Stellplätze' } }))
    expect(derivationOverview(steps, []).failed).toBe(1)
    expect(workParts(tDe, rowsOf(steps)[0].action).note).toBe('die Antwort stützt sich nicht darauf')
  })
})

describe('while the answer streams', () => {
  test('a call just refused still reads as at work', () => {
    const rows = rowsOf(foldScene(correctingLiveScene()), true)
    expect(rows.map((row) => row.running)).toEqual([true, true])
    expect(rows.map((row) => workParts(tDe, row.action, { running: row.running }).result)).toEqual(['läuft', 'läuft'])
  })

  test('once the next round calls, the refused call makes way for it, whatever comes of it', () => {
    const running = foldScene([
      ...correctingLiveScene(),
      retrievalOf(3000, 2),
      ...call('call:r3', 3100, 900, { round: 2, verb: 'law', query: 'Stellplätze' }).slice(0, 1),
    ])
    expect(idsOf(running, true)).toEqual(['call:r3'])
    expect(withActionRounds(retrievalRounds(running), running, true).map((round) => round.index)).toEqual([2])
    expect(rowsOf(foldScene(givenUpCallScene()), true).map((row) => row.id)).toEqual(['call:r4', 'call:r5'])
  })

  test('any other failure shows at once', () => {
    const [row] = rowsOf(turn({ round: 1, action: { ...REFUSED, failure: 'busy' } }), true)
    expect(row).toMatchObject({ running: false, action: { status: 'error' } })
  })
})

describe('a call that ran, failed and was repeated', () => {
  test('keeps its row, and the step’s summary counts no failure', () => {
    const [round] = workRounds(foldScene(retriedCallScene()))
    expect(allRows(round).map((row) => [row.action.status, row.recovered])).toContainEqual(['error', true])
    expect(roundGist(round)).toMatchObject({ failed: 0, misses: 0 })
  })
})
