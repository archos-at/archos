import { expect, it, vi } from 'vitest'
import { buildDecisionLogBlock } from './prompt-block'

/** `DECISION_LOG_MAX_CHARS` of the agent, which cuts what is longer. */
const ROOM = 2400
const LONG = 'Fassade '.repeat(40).trim()

vi.mock('@/lib/upload-screening/service', () => ({ maskChatText: async (_org: string, text: string) => ({ text }) }))
vi.mock('./repository', () => ({
  countDecisions: async () => ({ holds: 9999, unconfirmed: 9999, open: 9999, replaced: 9999, outdated: 9999 }),
  listDecisionFolders: async () => Array.from({ length: 40 }, (_, at) => ({ name: `${at} ${LONG}`, holds: 9999, unconfirmed: 9999, open: 9999, replaced: 9999, outdated: 9999 })),
}))
vi.mock('./shared-log', () => ({
  sharedDecisions: async (_org: string, _projects: string[], { standing, limit }: { standing: string; limit: number }) =>
    Array.from({ length: limit }, (_, at) => ({ number: at, standing, statement: LONG, folder: LONG, appliesTo: LONG, day: '2026-12-25' })),
}))

it('stays whole in the room the agent keeps for it, however much was decided', async () => {
  const block = (await buildDecisionLogBlock('project', 'office')) ?? ''
  expect(block.length).toBeGreaterThan(ROOM / 2)
  expect(block.length).toBeLessThanOrEqual(ROOM)
})
