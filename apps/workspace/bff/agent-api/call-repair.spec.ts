/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { backendCall } from './backend-input'
import { BACKEND_OPERATIONS } from './backend-operations'
import { corrected, repairedRouting } from './call-repair'
import { findDoorOperation } from './catalog'
import type { AgentPrincipal } from './principal'

const ID = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const OTHER = '7a1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'

const sent = (name: string, given: Record<string, unknown>) => corrected(findDoorOperation(name)!, given).input

describe('the corrected call never says something else than was asked', () => {
  it.each([
    ['task-change', 'undelete', 'delete'],
    ['inbox-change', 'unarchive', 'archive'],
    ['document-version-decide', 'unapprove', 'approve'],
    ['document-version-change', 'unpublish', 'publish'],
    ['base-knowledge-decide', 'unconfirm', 'confirm'],
  ])('%s: %s is not read as %s', (name, act, opposite) => {
    expect(repairedRouting(findDoorOperation(name)!, { act, id: ID }, { refusal: '', about: 'value' })?.act).not.toBe(opposite)
  })

  it('does not turn a plain delete into the permanent one', () => {
    expect(sent('document-update', { act: 'delete', id: ID })?.act).not.toBe('delete-permanently')
  })

  it('still reads a slip of the pen', () => {
    expect(sent('folder-change', { act: 'creates', shelf: ID, name: 'Pläne' })).toMatchObject({ act: 'create', name: 'Pläne' })
  })

  it.each(['sourceFolderId', 'fromFolderId'])('does not take %s for the destination', (field) => {
    const repaired = sent('file-run-start', { kind: 'move', shelf: ID, items: [{ kind: 'document', id: ID }], [field]: OTHER })
    expect(repaired?.folderId).not.toBe(OTHER)
  })

  it.each([
    ['conversation-list', 'excludeProjectId', 'projectId'],
    ['document-list', 'notFolderId', 'folderId'],
  ])('%s: %s is not read as %s', (name, field, meant) => {
    expect(sent(name, { shelf: ID, [field]: OTHER })?.[meant]).not.toBe(OTHER)
  })

  it('takes a bare id for the thing the operation is about', () => {
    expect(sent('norm-sort', { act: 'recognize', id: ID })?.documentIds).toEqual([ID])
    expect(sent('base-knowledge-decide', { act: 'confirm', id: ID })?.entryId).toBe(ID)
  })

  it('takes it for the document to look at, not for the project it lies in', () => {
    const look = BACKEND_OPERATIONS.find((op) => op.name === 'document-look')!
    expect(backendCall({ credential: 'person' } as AgentPrincipal, look, { id: ID, page: 2 })).toContain(`"input":{"page":2,"document":"${ID}"}`)
  })

  it.each([
    ['review-get', { view: 'queue' }],
    ['skill-get', { view: 'list' }],
    ['conversation-get', { view: 'list' }],
  ])('%s: a bare id is not the project a list is narrowed to', (name, chosen) => {
    expect(sent(name, { ...chosen, id: ID })?.projectId).toBeUndefined()
  })

  it.each([
    { shelf: 'office', projectId: ID },
    { scope: 'personal', projectId: ID },
  ])('names no shelf when the call named two: %j', (shelves) => {
    expect(sent('folder-change', { act: 'create', name: 'Pläne', ...shelves })).toBeNull()
  })

  it.each([{ limit: 3 }, { query: 'Wien' }, { label: 'Hauptstraße 1' }])('answers %j on a list that has no such field with no other list', (fields) => {
    expect(sent('project-list', fields)).toBeNull()
    expect(sent('project-list', { list: 'projects', ...fields })).toBeNull()
  })

  it('still names the list where the one asked for by default lacks the id it needs', () => {
    expect(sent('bim-model-get', { projectId: ID })).toEqual({ view: 'list', projectId: ID })
  })
})
