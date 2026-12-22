import type { CallToolResult } from '@modelcontextprotocol/client'
import { PROPOSAL_CARD_TOOLS_BY_ROLE } from './tool-names'
import { refusalOf, type ToolCaller } from '../host/call-tool'
import { ProposalRequestError } from '@/lib/proposals/client'
import { proposalListResponseSchema, proposalResponseSchema, type ApplyProposalRequest, type ProposalResponse } from '@/lib/proposals/types'
import type { ProposalTransport } from '@/features/cards/hooks/proposal-transport'

export function proposalOfResult(result: Partial<Pick<CallToolResult, 'structuredContent' | 'isError'>> | null | undefined): ProposalResponse | null {
  if (!result || result.isError) return null
  const parsed = proposalResponseSchema.safeParse(result.structuredContent)
  return parsed.success ? parsed.data : null
}

export function proposalsOfResult(result: Partial<Pick<CallToolResult, 'structuredContent' | 'isError'>> | null | undefined): ProposalResponse[] | null {
  const one = proposalOfResult(result)
  if (one) return [one]
  if (!result || result.isError) return null
  const parsed = proposalListResponseSchema.safeParse(result.structuredContent)
  return parsed.success ? parsed.data.proposals.map(({ proposal }) => ({ proposal })) : null
}

async function call(app: ToolCaller, name: string, args: Record<string, unknown>): Promise<ProposalResponse> {
  const result = await app.callServerTool({ name, arguments: args })
  if (result.isError) {
    const { status, code, message } = refusalOf(result)
    throw new ProposalRequestError(status, code, message)
  }
  const proposal = proposalOfResult(result)
  if (!proposal) throw new ProposalRequestError(502, 'UNREADABLE', `${name} answered without a proposal.`)
  return proposal
}

export function appProposalTransport(app: ToolCaller, initial: readonly ProposalResponse[]): ProposalTransport {
  const seeds = new Map(initial.map((response) => [response.proposal.id, response]))
  return {
    live: false,
    get: (id) => {
      const seed = seeds.get(id)
      if (seed) {
        seeds.delete(id)
        return Promise.resolve(seed)
      }
      return call(app, PROPOSAL_CARD_TOOLS_BY_ROLE.get, { params: { id } })
    },
    apply: (id, body?: ApplyProposalRequest) => {
      seeds.delete(id)
      return call(app, PROPOSAL_CARD_TOOLS_BY_ROLE.apply, { id, ...(body?.memoryScope ? { memoryScope: body.memoryScope } : {}) })
    },
    dismiss: (id) => {
      seeds.delete(id)
      return call(app, PROPOSAL_CARD_TOOLS_BY_ROLE.dismiss, { id })
    },
  }
}
