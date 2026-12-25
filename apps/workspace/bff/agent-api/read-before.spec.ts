/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./dispatch', () => ({ callOperation: vi.fn() }))
vi.mock('./policy', () => ({ canSee: () => true, callDecision: () => 'run' }))
vi.mock('./read-gate', () => ({ readGateFor: () => ({ beforeRead: async () => null, afterRead: async () => null }) }))

import { findOperation } from './catalog'
import type { CallDoor } from './call-door'
import { callOperation } from './dispatch'
import { valuesBefore } from './read-before'
import type { McpCallContext } from './telemetry'

const person = { credential: 'person', clientId: 'client_1', session: { organizationId: 'org_1', userId: 'user_1' } }
const caller = (door?: CallDoor) => ({ principal: person, ...(door ? { door } : {}) }) as unknown as McpCallContext

const rename = (ctx: McpCallContext) =>
  valuesBefore(ctx, findOperation('personal-shelf-folder-update')!, { params: { folderId: 'f-1' }, body: { name: 'Neu' } })

beforeEach(() => {
  vi.mocked(callOperation)
    .mockReset()
    .mockResolvedValue({ ok: true, status: 200, body: { folders: [{ id: 'f-0', name: 'Anderer' }, { id: 'f-1', name: 'Alt' }] } } as never)
})

describe('valuesBefore', () => {
  it('finds what a change on the person’s own shelf replaces, so that the answer can offer the way back', async () => {
    expect(await rename(caller())).toEqual({ id: 'f-1', name: 'Alt' })
  })

  it.each([
    [undefined, { door: 'mcp', sessionSource: 'mcp', ownShelfReadable: true }],
    ['a2a', { door: 'a2a', sessionSource: 'mcp', ownShelfReadable: false }],
  ] as const)('reads it through the door of the change itself (%s): what is shut to one is shut to the other', async (door, reach) => {
    await rename(caller(door))
    expect(vi.mocked(callOperation).mock.calls[0]?.[4]).toEqual(reach)
  })
})
