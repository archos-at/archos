export interface AgentGroupRequirements {
  requiredParameters: string[]
  minContextLength: number
  reasoningOff?: boolean
  requiresImageInput?: boolean
  perJobEffort?: boolean
}

export interface AgentGroupDefinition {
  id: string
  label: string
  description: string
  configLlmRefs: string[]
  requirements: AgentGroupRequirements
}

export const AGENT_GROUPS: AgentGroupDefinition[] = [
  {
    id: 'agent',
    label: 'Agent',
    description:
      'The colleague itself: answers in chat with iterative tool calls over knowledge and web sources, and reads a project at intake.',
    configLlmRefs: ['research_llm'],
    requirements: { requiredParameters: ['tools'], minContextLength: 65536 },
  },
  {
    id: 'small',
    label: 'Small',
    description:
      'The helpers around each answer: law look-up planning, search reranking, the answer check, follow-up questions, quote repair, memory reflection and document summaries. Short structured outputs; each job keeps its own reasoning effort.',
    configLlmRefs: ['law_planner_llm', 'rerank_llm', 'card_llm', 'follow_ups_llm', 'summary_llm'],
    requirements: { requiredParameters: [], minContextLength: 32768, reasoningOff: true, perJobEffort: true },
  },
  {
    id: 'vision',
    label: 'Vision',
    description:
      'Reads images and drawings (plans, sections, elevations, perspectives): captions at ingestion, OCR, the look tool and revision compare. Must accept image input.',
    configLlmRefs: ['vlm'],
    requirements: { requiredParameters: [], minContextLength: 0, requiresImageInput: true },
  },
]

export const AGENT_GROUP_IDS = AGENT_GROUPS.map((group) => group.id)

export const EFFORT_GROUP_IDS = AGENT_GROUPS.filter((group) => !group.requirements.perJobEffort).map((group) => group.id)

export function isAgentGroupId(id: string): boolean {
  return AGENT_GROUP_IDS.includes(id)
}

export function getAgentGroup(id: string): AgentGroupDefinition | undefined {
  return AGENT_GROUPS.find((group) => group.id === id)
}

export const OPENROUTER_MODEL_ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.:-]{1,128}$/

export const MODEL_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}(\/[A-Za-z0-9_.:-]{1,128})?$/
