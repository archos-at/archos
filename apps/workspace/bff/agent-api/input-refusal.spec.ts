/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { nextStepAfter } from './after-refusal'
import { findDoorOperation, findOperation } from './catalog'
import { type OperationInput, OperationInputError, validateOperationInput } from './dispatch'
import { isPlainlyAName } from './id-sources'
import { inputRefusal, routingRefusal } from './input-refusal'
import type { AgentOperation, DoorOperation } from './operation'
import { routeCall } from './variants'

const ID = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'

function refusalOf(name: string, given: Record<string, unknown>): string {
  const op = findDoorOperation(name) as DoorOperation
  const routed = routeCall(op, given as OperationInput)
  if ('refusal' in routed) return routingRefusal(op, given, routed)
  try {
    validateOperationInput(routed.op, routed.input)
  } catch (error) {
    if (error instanceof OperationInputError) return inputRefusal(routed.op, error)
    throw error
  }
  throw new Error(`${name} took the call`)
}

const sentBy = (text: string): unknown => JSON.parse(/^Send: (?:read|change|delete)-operation (\{.*\})$/m.exec(text)?.[1] ?? 'null')

const projectSearch = (nameContains: string) => ({ name: 'project-list', input: { nameContains } })
const documentSearch = (query: string) => ({ name: 'workspace-search', input: { query } })

describe('a name where an id belongs', () => {
  it.each([
    ['a project', 'project-get', { projectId: 'Holzbau Wien' }],
    ['a project in a view', 'project-get', { view: 'overview', projectId: 'Holzbau Wien' }],
    ['a project of a list', 'task-get', { view: 'list', projectId: 'Holzbau Wien' }],
    ['a project of a write', 'task-change', { act: 'create', projectId: 'Holzbau Wien', name: 'Check', prompt: 'Check the plans.' }],
    ['a project as the shelf', 'folder-list', { view: 'folders', shelf: 'Holzbau Wien' }],
    ['one of several projects', 'workspace-search', { query: 'fire door', filters: { projectIds: [ID, 'Holzbau Wien'] } }],
  ])('%s comes back as a ready search for that name', (_label, name, given) => {
    expect(sentBy(refusalOf(name, given))).toEqual(projectSearch('Holzbau Wien'))
  })

  it('finds a document by its file name', () => {
    expect(sentBy(refusalOf('file-run-start', { kind: 'bin', documentIds: ['Lageplan.pdf'] }))).toEqual(documentSearch('Lageplan.pdf'))
  })

  it('finds a document the server did not find under a file name', () => {
    const text = nextStepAfter(findOperation('document-get') as AgentOperation, { params: { id: 'Lageplan.pdf' } }, 404)
    expect(sentBy(text)).toEqual(documentSearch('Lageplan.pdf'))
  })

  it.each([
    ['a cut id', 'project-get', { projectId: '6f1c2d3e-4a5b' }],
    ['a word of the door', 'project-get', { projectId: 'office_shelf' }],
    ['a shelf in other letters', 'folder-list', { view: 'folders', shelf: 'Personal' }],
    ['a name longer than the search takes', 'project-get', { projectId: 'Holzbau '.repeat(40) }],
  ])('%s is searched for nowhere', (_label, name, given) => {
    expect(refusalOf(name, given)).not.toContain('Send:')
  })

  it('leaves an id the server did not find as it is', () => {
    expect(nextStepAfter(findOperation('document-get') as AgentOperation, { params: { id: ID } }, 404)).not.toContain('Send:')
  })
})

describe('isPlainlyAName', () => {
  it.each(['Holzbau Wien', 'Kellermanngasse', 'haus josef', 'Müller-Hof', 'HdB-Hamm.jpg', 'Haus 12'])('%s is a name', (value) => {
    expect(isPlainlyAName(value)).toBe(true)
  })

  it.each([ID, '6f1c2d3e', 'proj_1', 'user_01ABC', 'current', 'null', '<project id>', '${projectId}', 'Office shelf', '', ' ', 12, null])('%j is not', (value) => {
    expect(isPlainlyAName(value)).toBe(false)
  })
})
