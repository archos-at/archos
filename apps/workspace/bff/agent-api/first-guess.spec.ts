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

import { z } from 'zod'
import { checkedInput } from './dispatch'
import { callOperationTool } from './discovery'
import { asChoice, asQueryText } from './input-coerce'
import type { AgentOperation } from './operation'
import { printAnswer } from './print'
import { saidOnce } from './said-once'

const CHAT = 's_66666666_6666_4666_8666_666666666666'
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

const textOf = (result: { content: readonly unknown[] }): string => (result.content[0] as { text: string }).text

const call = (name: string, input: Record<string, unknown>) => callOperationTool(ctx, { name, input })

describe('a first guess that means one read is that read', () => {
  it.each<[string, string, Record<string, unknown>, string, unknown]>([
    ['documentId for passage-read’s document', 'passage-read', { projectId: PROJECT, documentId: DOC, page: 2 }, 'passage-read', { projectId: PROJECT, document: DOC, page: 2 }],
    ['id for passage-read’s document', 'passage-read', { projectId: PROJECT, id: DOC }, 'passage-read', { projectId: PROJECT, document: DOC }],
    ['id for document-look’s document', 'document-look', { id: DOC }, 'document-look', { document: DOC }],
    ['document for the id of a read', 'document-read', { how: 'text', document: DOC }, 'document-text-get', { params: { id: DOC } }],
    ['a shelf where the view takes projectId', 'document-list', { view: 'sheets', shelf: PROJECT }, 'project-sheet-list', { params: { id: PROJECT } }],
    ['another spelling of the view', 'document-get', { view: 'Status', id: DOC }, 'document-status', { params: { id: DOC } }],
    ['documentId for the id of a read', 'document-version-get', { view: 'list', documentId: DOC }, 'document-version-list', { params: { id: DOC } }],
    ['conversationId for id', 'conversation-get', { view: 'messages', conversationId: CHAT }, 'conversation-message-list', { params: { id: CHAT } }],
  ])('%s', async (_label, name, input, route, sent) => {
    const answer = await call(name, input)

    expect(answer.isError).toBeFalsy()
    expect(ran).toEqual([[route, sent]])
    expect(textOf(answer).split('\n')[0]).toMatch(/^Ran: /)
  })

  it('writes a flag out on a read without calling that a correction', async () => {
    const answer = await call('document-list', { shelf: PROJECT, includeArchived: true })

    expect(textOf(answer)).not.toContain('Ran: ')
    expect(ran).toEqual([['document-list', { query: { includeArchived: 'true', projectId: PROJECT } }]])
  })

  it('hands the backend a word as it was written, ls being another word than list', async () => {
    await call('files-browse', { projectId: PROJECT, how: 'ls' })

    expect(ran).toEqual([['files-browse', { projectId: PROJECT, how: 'ls' }]])
  })

  it('repairs nothing for a script, whose value has no line to say so', async () => {
    const scripted = await callOperationTool({ ...ctx, codeRun: true }, { name: 'document-get', input: { documentId: DOC } })

    expect(scripted.isError).toBe(true)
    expect(ran).toEqual([])
  })

  it.each<[string, string, Record<string, unknown>]>([
    ['a write, whatever it means', 'document-update', { act: 'rename', documentId: DOC, displayName: 'Notes' }],
    ['a second id beside the first', 'document-get', { id: DOC, documentId: PROJECT }],
    ['a file name where only an id is taken', 'document-get', { document: 'plan.pdf' }],
    ['a document where the operation is about a project', 'project-get', { view: 'row', document: DOC }],
    ['a field that would have to be dropped', 'document-list', { shelf: PROJECT, documentType: 'plan' }],
    ['held for quarantine', 'document-list', { view: 'held' }],
    ['office for office_shelf', 'folder-list', { view: 'folders', shelf: 'office' }],
    ['another view for the written one, over votes', 'conversation-get', { view: 'one', conversationId: DOC }],
    ['a project id for a document id', 'issue-get', { view: 'one', projectId: PROJECT, annotationId: DOC }],
    ['a whole list for one version', 'document-version-get', { view: 'one', id: DOC }],
    ['a whole list for one proposal', 'proposal-get', { view: 'one', projectId: PROJECT }],
    ['the project’s issues for a document’s', 'issue-get', { view: 'list', projectId: PROJECT }],
    ['the other document for the document', 'passage-read', { projectId: PROJECT, compareDocumentId: DOC }],
    ['an issue for a document', 'document-get', { issueId: DOC }],
    ['two statuses read as one', 'issue-get', { view: 'project-list', projectId: PROJECT, status: 'open,resolved' }],
    ['a longer word read as a shorter', 'issue-get', { view: 'project-list', projectId: PROJECT, status: 'allOpen' }],
    ['a flag on a write', 'document-update', { act: 'rename', id: DOC, displayName: true }],
    ['a number on a write', 'document-update', { act: 'rename', id: DOC, displayName: 7 }],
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

  it('names the model an element was read from, and takes a list’s columns from every row', () => {
    const element = { globalId: 'g', ifcType: 'IfcWall' }
    const read = { id: 'model-7', filename: 'haus.ifc', schema: 'IFC4', elementCount: 40 }
    const text = printed('bim-model-query', {}, { op: 'element', summary: 'IfcWall.', element, model: read })

    for (const said of ['model-7', 'haus.ifc', 'IFC4', '40']) expect(text).toContain(said)
    const models = [model('first', 'office'), { ...model('second', 'office'), revision: 'late-column' }]
    expect(printed('bim-model-list', {}, { models })).toContain('late-column')
  })

  it('keeps the text of a passage the result does not quote', () => {
    const sources = [{ citation: 'a', text: 'Stair width\n1.20 m' }, { citation: 'b', text: 'Listed by place only', licensedText: 'Licensed words' }]
    const answer = { result: '[1] p. 3\n> Stair width\n> 1.20 m\n[2] p. 4', sources }

    expect(saidOnce(answer)).toEqual({ result: answer.result, sources: [{ citation: 'a' }, sources[1]] })
  })

  it('keeps a short passage that only happens to stand inside another', () => {
    const answer = { result: '> The clear width is at least 90 cm.', sources: [{ citation: 'a', text: 'The clear width is at least 90 cm.' }, { citation: 'b', text: '90 cm' }] }

    expect(saidOnce(answer)).toEqual({ result: answer.result, sources: [{ citation: 'a' }, answer.sources[1]] })
  })

  it('prints a returned search once, keeping what cites each passage', () => {
    const answer = { result: '> Stair width 1.20 m', sources: [{ citation: 'OIB 4, p. 3', documentId: DOC, text: 'Stair width 1.20 m' }] }

    expect(saidOnce({ hit: answer })).toEqual({ hit: { result: answer.result, sources: [{ citation: 'OIB 4, p. 3', documentId: DOC }] } })
  })
})

describe('a flag or a number where text is taken', () => {
  const query = z.object({ archived: z.enum(['true']).optional(), tags: z.array(z.string()).optional(), level: z.number().optional() })
  const body = z.object({ mode: z.enum(['1', '2']).optional(), name: z.string().optional(), nested: z.object({ on: z.enum(['true']) }).optional() })

  it('is written out in a query, and only where the number is not taken as it is', () => {
    expect(asQueryText(query, { archived: true, tags: [1, false], level: 2 })).toEqual({ archived: 'true', tags: ['1', 'false'], level: 2 })
  })

  it('is written out in a body only for a word of a closed set', () => {
    expect(asChoice(body, { mode: 2, name: 3, nested: { on: true } })).toEqual({ mode: '2', name: 3, nested: { on: 'true' } })
  })

  it('stays as it is on a write', () => {
    const write = { name: 'thing-change', method: 'POST', path: '/api/things', query, body } as unknown as AgentOperation

    expect(checkedInput(write, { query: { archived: true }, body: { mode: 2 } })).toEqual({ query: { archived: true }, body: { mode: 2 } })
    expect(checkedInput({ ...write, method: 'GET' }, { query: { archived: true } })).toEqual({ query: { archived: 'true' } })
  })
})
