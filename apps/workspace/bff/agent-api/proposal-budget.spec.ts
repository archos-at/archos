/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { RUN_PROPOSAL_CAP } from '@/lib/agent-host-contract.generated'
import { RUN_ID_HEADER, returnProposal, runIdOf, takeProposal } from './proposal-budget'

const callOf = (run: string) => ({ left: RUN_PROPOSAL_CAP, run })

describe('the proposals one script run may file', () => {
  it('counts a run’s parallel calls together, whatever each was told it has left', async () => {
    const taken = await Promise.all(Array.from({ length: RUN_PROPOSAL_CAP + 5 }, () => takeProposal(callOf('org_1:user_1:parallel'))))
    expect(taken.filter(Boolean)).toHaveLength(RUN_PROPOSAL_CAP)
    expect(await takeProposal(callOf('org_1:user_1:another'))).toBe(true)
  })

  it('gives back what a proposal that was not filed had taken', async () => {
    for (let filed = 0; filed < RUN_PROPOSAL_CAP; filed += 1) await takeProposal(callOf('org_1:user_1:refused'))
    await returnProposal(callOf('org_1:user_1:refused'))
    expect(await takeProposal(callOf('org_1:user_1:refused'))).toBe(true)
    expect(await takeProposal(callOf('org_1:user_1:refused'))).toBe(false)
  })

  it('reads only a run id our agent mints', () => {
    const withId = (id: string) => new Request('https://app.test/mcp', { headers: { [RUN_ID_HEADER]: id } })
    expect(runIdOf(withId('0123456789abcdef0123456789abcdef'))).toBe('0123456789abcdef0123456789abcdef')
    expect(runIdOf(withId('org_2:user_2:x'))).toBeUndefined()
  })
})
