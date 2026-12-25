/** @vitest-environment node */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Holding } from './alongside'

vi.mock('@/lib/agent-host-fetch', () => ({ agentHostFetch: vi.fn() }))
vi.mock('@/lib/internal-auth', () => ({ internalServiceHeaders: () => ({ 'x-internal-token': 'secret' }) }))
vi.mock('./repository', () => ({ listHolding: vi.fn() }))
vi.mock('./desk', () => ({
  deskOf: vi.fn(async () => ({ scope: { organizationId: 'org', projectId: 'p1' }, reader: { userId: 'nora', leads: true } })),
  everybodysDesk: (desk: object) => ({ ...desk, reader: { userId: null, leads: false } }),
}))

import { agentHostFetch } from '@/lib/agent-host-fetch'
import { deskOf } from './desk'
import { listHolding } from './repository'
import { suggestForDecision } from './suggestion'

const session = { userId: 'nora', organizationId: 'org' } as AuthorizedSession
const held = (number: number, statement: string, folder: string | null, appliesTo: string | null = null): Holding => ({ id: `d${number}`, number, statement, folder, appliesTo })
const HOLDING = [held(1, 'Heizung über Wärmepumpe', 'Haustechnik'), held(2, 'Geländer in Glas', null, 'Haus B'), held(3, 'Lüftung im Keller', 'Haustechnik')]
const answers = (body: unknown, status = 200) => vi.mocked(agentHostFetch).mockResolvedValue(Response.json(body, { status }))
const suggest = (statement = 'Wir gehen auf Fernwärme') => suggestForDecision(session, 'p1', { statement })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(listHolding).mockResolvedValue(HOLDING)
})

describe('a hint for a decision being typed', () => {
  it('asks about what everybody in the project reads, newest first, and only for whoever may record', async () => {
    answers({ folder: 'Haustechnik', conflicts: ['d1'] })
    expect(await suggest()).toEqual({ folder: 'Haustechnik', conflicts: ['d1'] })
    expect(deskOf).toHaveBeenCalledWith(session, 'p1', 'write')
    expect(listHolding).toHaveBeenCalledWith({ organizationId: 'org', projectId: 'p1' }, { userId: null, leads: false })
    const [, init] = vi.mocked(agentHostFetch).mock.calls[0]!
    expect(init?.headers).toMatchObject({ 'x-organization-id': 'org', 'x-internal-token': 'secret' })
    expect(JSON.parse(String(init?.body))).toEqual({
      statement: 'Wir gehen auf Fernwärme',
      folders: [{ name: 'Haustechnik', examples: ['Lüftung im Keller', 'Heizung über Wärmepumpe'] }],
      held: [{ id: 'd3', statement: 'Lüftung im Keller' }, { id: 'd2', statement: 'Haus B: Geländer in Glas' }, { id: 'd1', statement: 'Heizung über Wärmepumpe' }],
    })
  })

  it('cuts a long sentence without leaving half a character, which the other side would refuse', async () => {
    vi.mocked(listHolding).mockResolvedValue([held(1, `${'a'.repeat(119)}🏠${'b'.repeat(378)}🏠`, 'Haustechnik')])
    answers({ folder: null, conflicts: [] })
    await suggest(`${'c'.repeat(499)}🏠`)
    const { statement, folders, held: sent } = JSON.parse(String(vi.mocked(agentHostFetch).mock.calls[0]![1]?.body))
    for (const text of [statement, folders[0].examples[0], sent[0].statement]) expect(text.isWellFormed()).toBe(true)
  })

  it('passes on nothing it did not ask about', async () => {
    answers({ folder: 'Erfunden', conflicts: ['d9', 'd2'] })
    expect(await suggest()).toEqual({ folder: null, conflicts: ['d2'] })
  })

  it('is empty and refuses nobody where no model answers, and asks none where nothing holds yet', async () => {
    const nothing = { folder: null, conflicts: [] }
    answers({ detail: 'down' }, 503)
    expect(await suggest()).toEqual(nothing)
    vi.mocked(agentHostFetch).mockRejectedValue(new Error('unreachable'))
    expect(await suggest()).toEqual(nothing)
    answers({ wrong: true })
    expect(await suggest()).toEqual(nothing)
    vi.mocked(agentHostFetch).mockClear()
    vi.mocked(listHolding).mockResolvedValue([])
    expect(await suggest()).toEqual(nothing)
    expect(agentHostFetch).not.toHaveBeenCalled()
  })
})
