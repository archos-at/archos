/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const ran = vi.hoisted((): { name: string; input: unknown }[] => [])
const bodies = vi.hoisted((): Record<string, unknown> => ({}))

vi.mock('./dispatch', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./dispatch')>()
  return {
    ...actual,
    callOperation: vi.fn(async (op: Parameters<typeof actual.callOperation>[0], input: Parameters<typeof actual.callOperation>[1]) => {
      actual.validateOperationInput(op, input)
      ran.push({ name: op.name, input })
      return { status: 200, ok: true, body: bodies[op.name] ?? { id: 'x1' } }
    }),
  }
})
vi.mock('./backend-operations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./backend-operations')>()),
  callBackendOperation: vi.fn(async (name: string, args: Record<string, unknown>) => {
    ran.push({ name, input: args })
    return { status: 200, ok: true, body: { result: 'read' } }
  }),
}))
vi.mock('./telemetry', () => ({ recordOperationCalled: vi.fn(), recordOperationMissing: vi.fn() }))

import { encodeDocumentListCursor } from '@/lib/documents/list-cursor'
import { worksCall } from '@/lib/base-knowledge/time/service'
import { callOperationTool } from './discovery'
import { sendLine } from './input-refusal'
import { callText } from './print/call'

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

const textOf = (result: { content: readonly unknown[] }): string => (result.content[0] as { text: string }).text

const CURSOR = encodeDocumentListCursor({ createdAt: '2026-01-02T03:04:05.000000', id: '00000000-0000-4000-8000-000000000001' })
const PROJECT = '11111111-1111-4111-8111-111111111111'

const CALL_LINE = /^(More|Undo|Send): ((?:read|change|delete)-operation (\{.*\}))$/m

function printedCall(text: string, kind: string): { line: string; call: { name: string; input: Record<string, unknown> } } {
  const found = text.split('\n').map((line) => CALL_LINE.exec(line)).find((match) => match?.[1] === kind)
  if (!found) throw new Error(`no ${kind} line in:\n${text}`)
  return { line: found[2] as string, call: JSON.parse(found[3] as string) }
}

async function runsAsWritten(call: { name: string; input: Record<string, unknown> }) {
  ran.length = 0
  const result = await callOperationTool(ctx, call)
  expect(textOf(result)).not.toMatch(/^Not |^Failed /)
  expect(result.isError).toBeFalsy()
  expect(ran.length).toBeGreaterThan(0)
  return { text: textOf(result), sent: ran.at(-1)?.input }
}

const docs = (count: number, words = 'A plan of the ground floor with its doors and walls.') =>
  Array.from({ length: count }, (_, at) => ({ id: `doc-${at}`, displayName: `Plan ${at}.pdf`, summary: `${words} ${at}` }))

beforeEach(() => {
  ran.length = 0
  for (const key of Object.keys(bodies)) delete bodies[key]
})

describe('a call the printer writes out runs as it stands', () => {
  it('runs the next-cursor call of a list', async () => {
    bodies['document-list'] = { documents: docs(2), nextCursor: CURSOR }
    const first = await runsAsWritten({ name: 'document-list', input: { view: 'documents', shelf: PROJECT } })
    const { call } = printedCall(first.text, 'More')
    expect(call).toEqual({ name: 'document-list', input: { view: 'documents', shelf: PROJECT, cursor: CURSOR } })
    const next = await runsAsWritten(call)
    expect(next.sent).toMatchObject({ query: { projectId: PROJECT, cursor: CURSOR } })
  })

  it('runs the next-page call and never hands answerPage to the operation', async () => {
    bodies['document-list'] = { documents: docs(400, 'x'.repeat(200)), nextCursor: null }
    const first = await runsAsWritten({ name: 'document-list', input: { view: 'documents', shelf: PROJECT } })
    const { call } = printedCall(first.text, 'More')
    expect(call.input).toEqual({ view: 'documents', shelf: PROJECT, answerPage: 2 })
    const second = await runsAsWritten(call)
    expect(second.text).toMatch(/^Page 2 of \d+ of this answer\.$/m)
    expect(JSON.stringify(second.sent)).not.toContain('answerPage')
  })

  it.each([
    ['document-list', { view: 'documents', shelf: PROJECT }],
    ['knowledge-search', { query: 'stair width', shelf: 'base' }],
  ])('takes answerPage beside the flat fields of %s and keeps it from the operation', async (name, input) => {
    const { sent } = await runsAsWritten({ name, input: { ...input, answerPage: 1 } })
    expect(JSON.stringify(sent)).not.toContain('answerPage')
  })

  it('runs the undo of a rename, read from the values before', async () => {
    bodies['document-get'] = { id: 'doc-1', displayName: 'Old.pdf' }
    bodies['document-rename'] = { id: 'doc-1', displayName: 'New.pdf' }
    const renamed = await runsAsWritten({ name: 'document-update', input: { act: 'rename', id: 'doc-1', displayName: 'New.pdf' } })
    const { call } = printedCall(renamed.text, 'Undo')
    expect(call).toEqual({ name: 'document-update', input: { act: 'rename', id: 'doc-1', displayName: 'Old.pdf' } })
    const undone = await runsAsWritten(call)
    expect(undone.sent).toMatchObject({ params: { id: 'doc-1' }, body: { displayName: 'Old.pdf' } })
  })

  it('runs the undo of a made folder', async () => {
    bodies['project-folder-create'] = { id: 'f1', name: 'Plans' }
    const made = await runsAsWritten({ name: 'folder-change', input: { act: 'create', shelf: PROJECT, name: 'Plans' } })
    const { call } = printedCall(made.text, 'Undo')
    expect(call).toEqual({ name: 'folder-change', input: { act: 'bin', shelf: PROJECT, folderId: 'f1' } })
    await runsAsWritten(call)
  })
})

describe('the refusals of knowledge-get edition-as-of', () => {
  const asked = { view: 'edition-as-of', workId: 'work:oib-rl-2', territoryId: 'AT-6' }

  it('name the field of a missing or second way of asking in the flat form', async () => {
    for (const [given, field] of [[{}, 'asOf'], [{ asOf: '2026-12-17', filedOn: '2026-01-01' }, 'filedOn']] as const) {
      const refused = await callOperationTool(ctx, { name: 'knowledge-get', input: { ...asked, ...given } })
      expect(refused.isError).toBe(true)
      expect(textOf(refused)).toMatch(new RegExp(`^Not run: .*"${field}"`))
      expect(textOf(refused)).not.toMatch(/query\.|"query"/)
      expect(ran).toEqual([])
    }
  })

  it('print the call that lists the works, which runs as written', async () => {
    const line = worksCall('AT-6')
    const call = JSON.parse(line.replace(/^(?:read|change|delete)-operation /, ''))
    expect(line).toBe(callText(call))
    const { sent } = await runsAsWritten(call)
    expect(sent).toMatchObject({ query: { territoryId: 'AT-6' } })
  })
})

describe('a call is spelled one way', () => {
  it('writes the refusal and the printer lines with the same function', async () => {
    bodies['document-list'] = { documents: docs(2), nextCursor: CURSOR }
    const listed = await runsAsWritten({ name: 'document-list', input: { view: 'documents', shelf: PROJECT } })
    const more = printedCall(listed.text, 'More')
    expect(more.line).toBe(callText(more.call))
    expect(sendLine(more.call.name, more.call.input)).toBe(`Send: ${more.line}`)
    const refused = await callOperationTool(ctx, { name: 'document-list', input: { view: 'documents', shelf: PROJECT, curser: CURSOR } })
    const send = printedCall(textOf(refused), 'Send')
    expect(send.line).toBe(more.line)
  })
})
