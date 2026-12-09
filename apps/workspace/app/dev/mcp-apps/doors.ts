import type { CallToolResult } from '@modelcontextprotocol/client'
import type { AskView } from '@/lib/agent-asks/ask-wire'
import { PRODUCT_NAME } from '@/lib/brand'
import type { ProposedChangeView } from '@/lib/proposals/types'
import type { HostedCall } from './host-frame'

const pause = () => new Promise((settle) => setTimeout(settle, 500))

const proposalResult = (proposal: ProposedChangeView): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify({ proposal }) }],
  structuredContent: { proposal },
})

const unknownTool = (name: string): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: `Unknown tool ${name}` }],
  structuredContent: { status: 404 },
})

export function proposalCall(start: ProposedChangeView): HostedCall {
  let proposal = start
  return {
    input: { params: { id: start.id } },
    result: proposalResult(start),
    assistantLine: `${PRODUCT_NAME} has one open proposal for this project.`,
    title: 'proposal',
    door: async (name, args, log) => {
      log(`tools/call ${name} ${JSON.stringify(args ?? {})}`)
      await pause()
      if (name === 'proposal-get') return proposalResult(proposal)
      if (name !== 'proposal-card-apply' && name !== 'proposal-card-dismiss') return unknownTool(name)
      if (proposal.status !== 'proposed') {
        return { isError: true, content: [{ type: 'text', text: 'Already decided. (HTTP 409, CONFLICT)' }], structuredContent: { status: 409, code: 'CONFLICT' } }
      }
      const applied = name === 'proposal-card-apply'
      proposal = {
        ...proposal,
        status: applied ? 'applied' : 'dismissed',
        canDecide: false,
        decidedBy: 'user_dev',
        decidedByName: 'Anna Berger',
        decidedAt: new Date().toISOString(),
        results: applied ? [{ label: 'folder-rename', ok: true }] : null,
      } as ProposedChangeView
      return proposalResult(proposal)
    },
  }
}

const askResult = (ask: AskView): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(ask) }],
  structuredContent: { ...ask },
})

export function askCall(start: AskView, answered: AskView): HostedCall {
  return {
    input: { body: { question: start.question, projectId: start.projectId } },
    result: askResult(start),
    assistantLine: `I asked ${PRODUCT_NAME} in the project.`,
    title: 'answer',
    door: async (name, args, log) => {
      log(`tools/call ${name} ${JSON.stringify(args ?? {})}`)
      await pause()
      return name === 'agent-ask-get' ? askResult(answered) : unknownTool(name)
    },
  }
}
