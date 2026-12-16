/**
 * @vitest-environment node
 */
import { describe, expect, test } from 'vitest'
import { findDoorOperation, findOperation } from '@/lib/agent-api/catalog'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import { getByPath } from '@/i18n/translate'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { liveLine } from './turn-events'
import { operationStep, type WorkRound, type WorkRow } from './work-list'
import { settledHead, workParts, workPartsText } from './work-sentence'
import { OPERATION_WORDING, workspaceReadName } from './workspace-operations'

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
    expect((findOperation(name) ?? findDoorOperation(name))?.name).toBe(name)
  })

  test.each(['de', 'en'] as const)('%s has words for every operation it names', (locale) => {
    const chat = chatCopy.messages[locale]
    const missing = Object.entries(OPERATION_WORDING).filter(
      ([, { step, phrase }]) =>
        typeof getByPath(chat, `thinking.stepName.${step}`) !== 'string' ||
        typeof getByPath(chat, `thinking.work.operation.${phrase}.doing`) !== 'string' ||
        typeof getByPath(chat, `thinking.work.operation.${phrase}.done`) !== 'string'
    )
    expect(missing.map(([name]) => name)).toEqual([])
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

  test('an operation the chat has no words for still reads as work in the workspace', () => {
    expect(workPartsText(workParts(tDe, call('project-member-list')))).toBe('Arbeitet im Arbeitsbereich')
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
    expect(settledHead(tDe, call('project-member-list'))).toBe('Im Arbeitsbereich gearbeitet')
  })

  test('a round of one kind of operation is named for it, a mixed round for the workspace', () => {
    expect(operationStep(round(call('annotation-list'), call('annotation-reply-create')))).toBe('annotations')
    expect(operationStep(round(call('task-delegate'), call('memory-note-create')))).toBeNull()
    expect(operationStep(round(call('project-member-list')))).toBeNull()
  })
})

describe('a workspace read named in a list', () => {
  test('says what it did, never the operation slug', () => {
    expect(workspaceReadName(tDe, 'task-list')).toBe('Aufgaben gelesen')
    expect(workspaceReadName(tEn, 'project-member-list')).toBe(tEn('thinking.node.workspaceRead'))
    expect(workspaceReadName(tDe, 'project-member-list')).not.toContain('project-member-list')
  })

  test('takes the catalog title when the read carries one', () => {
    expect(workspaceReadName(tDe, 'task-list', 'Aufgaben im Projekt')).toBe('Aufgaben im Projekt')
  })
})
