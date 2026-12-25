/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ran = vi.hoisted((): [name: string, input: unknown][] => [])

vi.mock('./dispatch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dispatch')>()
  return {
    ...actual,
    callOperation: vi.fn(async (op: Parameters<typeof actual.callOperation>[0], input: Parameters<typeof actual.callOperation>[1]) => {
      ran.push([op.name, actual.validateOperationInput(op, input)])
      return { status: 200, ok: true, body: { ran: op.name } }
    }),
  }
})
vi.mock('./backend-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./backend-operations')>()),
  callBackendOperation: vi.fn(async (name: string, input: unknown) => {
    ran.push([name, input])
    return { status: 200, ok: true, body: { result: 'read' } }
  }),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { callOperationTool } from './discovery'
import { printAnswer } from './print'
import { saidOnce } from './said-once'

const DOC = '11111111-1111-4111-8111-111111111111'
const PROJECT = '22222222-2222-4222-8222-222222222222'

const session = {
  userId: 'user_1',
  email: 'a@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'admin' as const,
  permissions: [],
  featureFlags: ['ifc-models'],
}
const ctx = { principal: { actor: 'external_agent', credential: 'person', session, clientId: 'c', scopes: [] } } as Parameters<typeof callOperationTool>[0]

beforeEach(() => {
  ran.length = 0
})

const call = (name: string, input: Record<string, unknown>) => callOperationTool(ctx, { name, input })

describe('a first guess that means one read is that read', () => {
  it.each<[string, string, Record<string, unknown>, string, unknown]>([
    ['a boolean where the query takes the word', 'document-list', { shelf: PROJECT, includeArchived: true }, 'document-list', { query: { includeArchived: 'true', projectId: PROJECT } }],
    ['documentId for passage-read’s document', 'passage-read', { projectId: PROJECT, documentId: DOC, page: 2 }, 'passage-read', { projectId: PROJECT, document: DOC, page: 2 }],
    ['id for passage-read’s document', 'passage-read', { projectId: PROJECT, id: DOC }, 'passage-read', { projectId: PROJECT, document: DOC }],
    ['id for document-look’s document', 'document-look', { id: DOC }, 'document-look', { document: DOC }],
    ['document for the id of a read', 'document-read', { how: 'text', document: DOC }, 'document-text-get', { params: { id: DOC } }],
    ['a shelf where the view takes projectId', 'document-list', { view: 'sheets', shelf: PROJECT }, 'project-sheet-list', { params: { id: PROJECT } }],
    ['the project’s issues under the view list', 'issue-get', { view: 'list', projectId: PROJECT }, 'project-annotation-list', { query: { projectId: PROJECT } }],
    ['ls for list', 'files-browse', { projectId: PROJECT, how: 'ls' }, 'files-browse', { projectId: PROJECT, how: 'list' }],
    ['held for quarantine', 'document-list', { view: 'held' }, 'quarantine-list', {}],
    ['office for the office shelf', 'folder-list', { view: 'folders', shelf: 'office' }, 'office-shelf-folder-list', {}],
    ['documentId for the id of a read', 'document-version-get', { view: 'list', documentId: DOC }, 'document-version-list', { params: { id: DOC } }],
    ['conversationId for id', 'conversation-get', { view: 'messages', conversationId: 's_66666666_6666_4666_8666_666666666666' }, 'conversation-message-list', { params: { id: 's_66666666_6666_4666_8666_666666666666' } }],
  ])('%s', async (_label, name, input, route, sent) => {
    const answer = await call(name, input)

    expect(answer.isError).toBeFalsy()
    expect(ran).toEqual([[route, sent]])
  })

  it.each<[string, string, Record<string, unknown>]>([
    ['a write, whatever it means', 'document-update', { act: 'rename', documentId: DOC, displayName: 'Notes' }],
    ['a second id beside the first', 'document-get', { id: DOC, documentId: PROJECT }],
    ['a file name where only an id is taken', 'document-get', { document: 'plan.pdf' }],
    ['a document where the operation is about a project', 'project-get', { view: 'row', document: DOC }],
    ['a field that would have to be dropped', 'document-list', { shelf: PROJECT, documentType: 'plan' }],
  ])('refuses %s', async (_label, name, input) => {
    expect((await call(name, input)).isError).toBe(true)
    expect(ran).toEqual([])
  })
})

const printed = (name: string, input: Record<string, unknown>, body: unknown): string =>
  printAnswer({ name } as Parameters<typeof printAnswer>[0], { call: { name, input } }, body)

describe('what an answer says first', () => {
  const model = (name: string, shelf: string) => ({ id: name, name: `${name}.ifc`, shelf })

  it('lists the office shelf’s models apart, as other buildings', () => {
    const text = printed('bim-model-list', {}, { models: [model('office-one', 'office')] })

    expect(text).toContain('This project has no model of its own.')
    expect(text).toContain('models of other buildings, not of this project (1)')
  })

  it('prints an element’s standard sets and only names the authoring software’s', () => {
    const element = { globalId: 'g', ifcType: 'IfcWall', storeyName: 'EG', properties: { Pset_WallCommon: { FireRating: 'REI90' }, Vendor: { hidden: 'zz' } } }
    const body = { op: 'element', summary: 'IfcWall.', element }

    expect(printed('bim-model-query', {}, body)).toContain('REI90')
    expect(printed('bim-model-query', {}, body)).not.toContain('zz')
    expect(printed('bim-model-query', {}, body)).toContain('Vendor')
    expect(printed('bim-model-query', { sets: ['Vendor'] }, body)).toContain('zz')
  })

  it('says that something moved', () => {
    const moves = [{ page: 1, shift_m: { x: 0.3, y: 0.4 }, shift_mm: { x: 3, y: 4 } }]
    const text = printed('document-revision-compare', {}, { summary: ['keine sichtbare Änderung'], moves })

    expect(text).toContain('Moved: 1 part (page 1 by 0.5 m)')
    expect(text).not.toContain('keine sichtbare Änderung')
  })

  it('prints a returned search once, keeping what cites each passage', () => {
    const answer = { result: '> Stair width 1.20 m', sources: [{ citation: 'OIB 4, p. 3', documentId: DOC, text: 'Stair width 1.20 m' }] }

    expect(saidOnce({ hit: answer })).toEqual({ hit: { result: answer.result, sources: [{ citation: 'OIB 4, p. 3', documentId: DOC }] } })
  })
})
