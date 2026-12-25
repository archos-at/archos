// @disk-inputs: ../../packages/agent/src/agent/turn/context_parts.py
import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const LONG = 'Fassade '.repeat(40).trim()

vi.mock('@/lib/upload-screening/service', () => ({ maskChatText: async (_org: string, text: string) => ({ text }) }))
vi.mock('./repository', () => ({
  countDecisions: async () => ({ holds: 9999, unconfirmed: 9999, open: 9999, replaced: 9999 }),
  listDecisionFolders: async () => Array.from({ length: 40 }, (_, at) => ({ name: `${at} ${LONG}`, holds: 9999, unconfirmed: 9999, open: 9999, replaced: 9999 })),
}))
vi.mock('./shared-log', () => ({
  sharedDecisions: async (_org: string, _projects: string[], { standing, limit }: { standing: string; limit: number }) =>
    Array.from({ length: limit }, (_, at) => ({ number: at, standing, statement: LONG, folder: LONG, appliesTo: LONG, day: '2026-12-25' })),
}))

it('stays whole in the room the agent keeps for it, however much was decided', async () => {
  const { buildDecisionLogBlock } = await import('./prompt-block')
  const kept = readFileSync(join(__dirname, '../../../../packages/agent/src/agent/turn/context_parts.py'), 'utf8')
  const room = Number(/^DECISION_LOG_MAX_CHARS = (\d+)$/m.exec(kept)?.[1])
  const block = await buildDecisionLogBlock('project', 'office')
  expect(block.length).toBeGreaterThan(room / 2)
  expect(block.length).toBeLessThanOrEqual(room)
})
