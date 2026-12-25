/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { findBackendOperation } from '@/lib/agent-api/backend-operations'
import { findDoorOperation, findOperation } from '@/lib/agent-api/catalog'
import { annotationsOf } from '@/lib/agent-api/operation'
import exposure from '../../../../tests/fixtures/exposure.json'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import { getByPath } from '@/i18n/translate'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { liveLine } from './turn-events'
import { derivationOverview, openPoints } from './derivation-basis'
import { foldRows, operationStep, recoveredFailures, roundGist, type WorkRound, type WorkRow } from './work-list'
import { settledHead, workParts, workPartsText } from './work-sentence'
import { OPERATION_WORDING } from '@/shared/operation-wording'
import { workspaceReadName } from './workspace-operations'

const tDe = translatorFor(chatCopy, 'de')
const tEn = translatorFor(chatCopy, 'en')

const call = (target: string, status: StoredAction['status'] = 'ok'): StoredAction => ({
  verb: 'workspace',
  status,
  target,
})

const row = (action: StoredAction): WorkRow => ({ id: action.target ?? 'r', running: false, callIds: [], looks: [], action })

const round = (...actions: StoredAction[]): WorkRound => ({
  round: 1,
  rows: actions.map(row),
  more: [],
  strayLooks: [],
  running: false,
})

describe('the wording of a workspace operation', () => {
  test.each(Object.keys(OPERATION_WORDING))('%s is an operation of the catalog', (name) => {
    expect((findOperation(name) ?? findDoorOperation(name) ?? findBackendOperation(name))?.name).toBe(name)
  })

  test.each(['de', 'en'] as const)('%s has words for every operation it names', (locale) => {
    const chat = chatCopy.messages[locale]
    const missing = Object.entries(OPERATION_WORDING).filter(
      ([, { step, phrase }]) =>
        typeof getByPath(chat, `thinking.stepName.${step}`) !== 'string' ||
        typeof getByPath(chat, `thinking.work.operation.${phrase}.doing`) !== 'string' ||
        typeof getByPath(chat, `thinking.work.operation.${phrase}.done`) !== 'string' ||
        typeof getByPath(chat, `thinking.work.operation.${phrase}.name`) !== 'string'
    )
    expect(missing.map(([name]) => name)).toEqual([])
  })
})

describe('what a workspace call came to', () => {
  const remove = (fields: Partial<StoredAction>): StoredAction => ({ ...call('conversation-delete'), ...fields })

  test('a proposal is named as one and never as done', () => {
    const proposed = remove({ proposed: true })
    expect(settledHead(tDe, proposed)).toBe('Vorgeschlagen: Chat löschen')
    expect(workPartsText(workParts(tDe, proposed))).toBe('Chat löschen: vorgeschlagen')
    expect(settledHead(tDe, remove({}))).not.toContain('Vorgeschlagen')
  })

  test('a proposed and a finished call of one operation stay two rows', () => {
    expect(foldRows([row(remove({ proposed: true })), row(remove({}))])).toHaveLength(2)
  })

  test.each([
    ['unavailable', 'nicht vorhanden oder kein Zugriff'],
    ['busy', 'zu viele Abrufe auf einmal'],
    ['unclear', 'bitte prüfen'],
  ] as const)('a failed change says why: %s', (failure, words) => {
    expect(workParts(tDe, remove({ status: 'error', failure })).note).toContain(words)
  })

  test('a change whose answer was lost is not called failed', () => {
    expect(workParts(tDe, remove({ status: 'error', failure: 'unclear' })).result).toBe('ohne Rückmeldung')
  })

  test('a read whose answer was lost was only not reached', () => {
    const read: StoredAction = { ...call('project-list', 'error'), failure: 'unclear' }
    expect(workParts(tDe, read).note).toContain('nicht erreichbar')
  })

  test('nothing makes good a change whose answer was lost, and a proposal makes good no failure', () => {
    const recovered = (failure: StoredAction['failure'], proposed: boolean) =>
      recoveredFailures([
        { id: 'bad', isComplete: true, action: remove({ status: 'error', failure }) },
        { id: 'good', isComplete: true, action: remove(proposed ? { proposed } : {}) },
      ] as StoredThinkingStep[]).has('bad')
    expect(recovered('unclear', false)).toBe(false)
    expect(recovered('busy', true)).toBe(false)
    expect(recovered('busy', false)).toBe(true)
  })

  test.each([
    ['another search', { verb: 'search', shelf: 'project', query: 'Fluchtweg' }, { verb: 'search', shelf: 'project', query: 'Schallschutz' }],
    ['another page', { verb: 'read', target: 'Plan.pdf', pages: '5' }, { verb: 'read', target: 'Plan.pdf', pages: '2' }],
  ] as const)('%s that came back does not hide a failed call', (_name, failed, other) => {
    const ids = (second: object) =>
      [...recoveredFailures([
        { id: 'bad', isComplete: true, action: { ...failed, status: 'error', failure: 'busy' } },
        { id: 'next', isComplete: true, action: { ...second, status: 'ok' } },
      ] as StoredThinkingStep[])]
    expect(ids(other)).toEqual([])
    expect(ids(failed)).toEqual(['bad'])
  })

  test('a call that failed after an earlier one worked stays failed', () => {
    const steps = [
      { id: 'good', isComplete: true, action: remove({}) },
      { id: 'bad', isComplete: true, action: remove({ status: 'error', failure: 'busy' }) },
    ] as StoredThinkingStep[]
    expect(recoveredFailures(steps).size).toBe(0)
  })

  test('asking the person back is not research', () => {
    const asked = (tool: string) => derivationOverview([{ id: 't', kind: 'tool', tool, isComplete: true }] as StoredThinkingStep[], []).researched
    expect(asked('ask_user')).toBe(false)
    expect(asked('knowledge_search')).toBe(true)
  })

  test('a folded step tells failed calls from those without a result', () => {
    const gist = roundGist(
      round(remove({ status: 'error', failure: 'busy' }), remove({ status: 'error', failure: 'unclear' }), call('project-list', 'empty'))
    )
    expect(gist).toMatchObject({ calls: 3, failed: 1, misses: 2 })
  })

  test('a read says how much it found', () => {
    expect(workParts(tDe, { ...call('project-list'), counts: { items: 3 } }).result).toBe('3\u00A0Einträge')
  })
})

interface Exposed {
  readonly agent: unknown
  readonly agentWrites: unknown
  readonly routes?: readonly string[]
}

const callableRoutes = (): { route: string; agentWrites: unknown }[] =>
  Object.entries(exposure.operations as Readonly<Record<string, Exposed>>).flatMap(([key, { agent, agentWrites, routes }]) =>
    agent === true || agent === 'tool' ? (routes ?? [key]).map((route) => ({ route, agentWrites })) : []
  )

describe('every operation and variant an agent can call', () => {
  test('has words in the chat', () => {
    const routes = callableRoutes()
    expect(routes.length).toBeGreaterThan(300)
    expect(routes.filter(({ route }) => !OPERATION_WORDING[route]).map(({ route }) => route)).toEqual([])
  })

  test('shows the proposal card exactly when its write waits for the person', () => {
    const wrong = callableRoutes().flatMap(({ route, agentWrites }) => {
      const op = findOperation(route)
      const card = OPERATION_WORDING[route]?.card
      if (!op || card === undefined) return []
      const reads = annotationsOf(op).readOnlyHint
      const proposed = !reads && agentWrites !== 'direct'
      if (proposed && card !== 'operation_proposal') return [`${route} is proposed, shows ${card}`]
      if (reads && card === 'operation_proposal') return [`${route} reads, shows a proposal`]
      return []
    })
    expect(wrong).toEqual([])
  })

  test('is marked destructive exactly when the catalog says so', () => {
    const wrong = callableRoutes().filter(({ route }) => {
      const op = findOperation(route)
      return op && Boolean(OPERATION_WORDING[route]?.destructive) !== annotationsOf(op).destructiveHint
    })
    expect(wrong.map(({ route }) => route)).toEqual([])
  })
})

describe('a workspace step says what it does', () => {
  test('a memory note reads as a note, a task as a task', () => {
    expect(workPartsText(workParts(tDe, call('memory-note-create')))).toBe('Speichert eine Notiz')
    expect(workPartsText(workParts(tDe, call('task-delegate')))).toBe('Legt eine Aufgabe an')
    expect(workPartsText(workParts(tEn, call('annotation-list')))).toBe('Reads the annotations')
    expect(workPartsText(workParts(tEn, call('issue-get')))).toBe('Reads the annotations')
    expect(workPartsText(workParts(tDe, call('memory-get')))).toBe('Liest die Notizen')
    expect(workPartsText(workParts(tEn, call('issue-import')))).toBe('Sets annotations')
    expect(workPartsText(workParts(tDe, call('bim-model-query')))).toBe('Fragt das Gebäudemodell ab')
  })

  test('a read names what it reads, a write what it changes', () => {
    expect(workPartsText(workParts(tDe, call('project-member-list')))).toBe('Liest die Projektmitglieder')
    expect(workPartsText(workParts(tEn, call('document-rename')))).toBe('Renames a document')
    expect(workPartsText(workParts(tDe, call('office-shelf-folder-create')))).toBe('Legt einen Ordner an')
  })

  test('a route the chat has no words for still reads as work in the workspace', () => {
    expect(workPartsText(workParts(tDe, call('no-such-route')))).toBe('Arbeitet im Arbeitsbereich')
  })

  test('the live line names the operation running now', () => {
    const running: StoredThinkingStep = {
      id: 'action:a1',
      userMessageId: 'u1',
      timestamp: '',
      isComplete: false,
      kind: 'action',
      action: call('task-delegate', 'running'),
    }
    expect(liveLine([running], tDe, '')).toBe('Legt eine Aufgabe an …')
  })

  test('a turn of one workspace step ends on what it did', () => {
    expect(settledHead(tDe, call('memory-note-create'))).toBe('Notiz gespeichert')
    expect(settledHead(tDe, call('project-member-list'))).toBe('Projektmitglieder gelesen')
    expect(settledHead(tDe, call('no-such-route'))).toBe('Im Arbeitsbereich gearbeitet')
  })

  test('different calls stay their own rows, the same call folds', () => {
    const rows = (...targets: string[]) => foldRows(targets.map((target, index) => ({ ...row(call(target)), id: `r${index}` })))
    expect(rows('document-rename', 'project-member-list', 'inbound-mail-list', 'document-revision-list')).toHaveLength(4)
    const folded = rows('task-list', 'task-get', 'task-run-get', 'project-task-run-list')
    expect(folded).toHaveLength(1)
    expect(folded[0]?.fold?.count).toBe(4)
    expect(operationStep(round(call('document-rename'), call('project-member-list')))).toBeNull()
  })

  test('a round of one kind of operation is named for it, a mixed round for the workspace', () => {
    expect(operationStep(round(call('annotation-list'), call('annotation-reply-create')))).toBe('annotations')
    expect(operationStep(round(call('task-delegate'), call('memory-note-create')))).toBeNull()
    expect(operationStep(round(call('project-member-list')))).toBe('people')
    expect(operationStep(round(call('no-such-route')))).toBeNull()
  })
})

describe('a step that used a connector', () => {
  const DRIVE = '3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f'
  const NOTION = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'
  const used = (connectorId: string, title: string, fields: Partial<StoredAction> = {}): StoredAction => ({
    ...call('connector-call'),
    connectorId,
    title,
    ...fields,
  })

  test('names the connector where it is one, and says the plain sentence where it is several', () => {
    const drive = used(DRIVE, 'Google Drive')
    expect(workPartsText(workParts(tDe, drive))).toBe('Verwendet Google Drive')
    expect(settledHead(tDe, drive)).toBe('Google Drive verwendet')
    expect(settledHead(tEn, { ...drive, target: 'connector-tool-find' })).toBe('Looked for a tool of Google Drive')
    expect(settledHead(tDe, { ...drive, proposed: true })).toBe('Vorgeschlagen: Google Drive verwenden')
    expect(workPartsText(workParts(tDe, call('connector-tool-find')))).toBe('Sucht ein Werkzeug in den Konnektoren')
  })

  test('names the tool it used there, running, done, proposed and failed', () => {
    const made = used(NOTION, 'Notion', { connectorTool: 'Create Notion pages' })
    expect(workPartsText(workParts(tDe, made))).toBe('Verwendet „Create Notion pages“ in Notion')
    expect(settledHead(tDe, made)).toBe('„Create Notion pages“ in Notion verwendet')
    expect(settledHead(tEn, { ...made, proposed: true })).toBe('Proposed: Use “Create Notion pages” in Notion')
    expect(openPoints(tDe, [round({ ...made, status: 'error', failure: 'unreachable' })])).toEqual([
      'Nicht beurteilbar, weil die Anfrage „Create Notion pages“ an Notion fehlgeschlagen ist.',
    ])
  })

  test('three tools of one connector stay three lines, and one is not made good by another', () => {
    const tools = ['Search Notion', 'Fetch Notion content', 'Create Notion pages'].map((connectorTool) => used(NOTION, 'Notion', { connectorTool }))
    expect(foldRows(tools.map((action, index) => ({ ...row(action), id: `r${index}` })))).toHaveLength(3)
    const steps = [
      { id: 'bad', isComplete: true, action: { ...tools[0], status: 'error', failure: 'busy' } },
      { id: 'good', isComplete: true, action: tools[1] },
    ] as StoredThinkingStep[]
    expect(recoveredFailures(steps).has('bad')).toBe(false)
  })

  test('folds with calls to the same connector only, and keeps its name', () => {
    const drives = Array.from({ length: 3 }, () => used(DRIVE, 'Google Drive'))
    const folded = foldRows([...drives, used(NOTION, 'Notion')].map((action, index) => ({ ...row(action), id: `r${index}` })))
    expect(folded).toHaveLength(2)
    const [first] = folded
    expect(workParts(tDe, first!.action, { fold: first!.fold }).object).toBe('Verwendet Google Drive')
  })

  test('is not made good by another connector', () => {
    const recovered = (connectorId: string) =>
      recoveredFailures([
        { id: 'bad', isComplete: true, action: used(DRIVE, 'Google Drive', { status: 'error', failure: 'busy' }) },
        { id: 'good', isComplete: true, action: used(connectorId, 'Service') },
      ] as StoredThinkingStep[]).has('bad')
    expect(recovered(DRIVE)).toBe(true)
    expect(recovered(NOTION)).toBe(false)
  })

  test('is one mark for each connector in the folded step', () => {
    const gist = roundGist(round(used(DRIVE, 'Google Drive'), used(DRIVE, 'Google Drive'), used(NOTION, 'Notion'), call('project-list')))
    expect(gist.marks.map(({ target, connectorId }) => connectorId ?? target)).toEqual([DRIVE, NOTION, 'project-list'])
  })

  test('that failed is named by its connector among the open points', () => {
    const failed = used(DRIVE, 'Google Drive', { status: 'error', failure: 'unreachable' })
    expect(openPoints(tDe, [round(failed)])).toEqual(['Nicht beurteilbar, weil die Anfrage an Google Drive fehlgeschlagen ist.'])
  })
})

describe('a workspace read named in a list', () => {
  test('says what it did, never the operation slug', () => {
    expect(workspaceReadName(tDe, 'task-list')).toBe('Aufgaben gelesen')
    expect(workspaceReadName(tEn, 'project-member-list')).toBe('Project members read')
    expect(workspaceReadName(tEn, 'no-such-route')).toBe(tEn('thinking.node.workspaceRead'))
  })

  test('takes the catalog title when the read carries one', () => {
    expect(workspaceReadName(tDe, 'task-list', 'Aufgaben im Projekt')).toBe('Aufgaben im Projekt')
  })
})
