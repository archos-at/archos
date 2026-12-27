import type { Feature } from '../feature'

export const AGENTS = {
  'agents.own_agents': {
    flags: ['agent-mcp'],
    opens: '/app/profile',
    uses: [
      { event: 'agent_operation_called', where: { door: ['mcp', 'a2a'] } }, 'agent_operation_missing',
      { event: 'answer_finished', where: { door: ['mcp', 'a2a'] } },
    ],
    proof: 'ui/features/agent-connect/components/connect-agent-card.spec.tsx',
  },
} as const satisfies Record<`agents.${string}`, Feature>
