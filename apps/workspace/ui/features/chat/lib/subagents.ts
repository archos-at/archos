import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { steerNotesOf, type SteerNote } from './steer-notes'
import { allRows, workRounds, type WorkRow } from './work-list'

export type SubagentStatus = 'running' | 'ok' | 'error' | 'ended'

export interface Subagent {
  runId: string
  turnId: string
  name: string
  /** What it found, once it ended; in turns stored before, what it was asked. */
  said?: string
  brief?: string
  report?: string
  status: SubagentStatus
  steps: StoredThinkingStep[]
  children: Subagent[]
}

type Row = Pick<StoredThinkingStep, 'kind' | 'subagentRunId'> & Partial<Pick<StoredThinkingStep, 'id'>>

const SUBAGENT_ROW = 'subagent:'

const isSubagentRow = (step: Row): boolean =>
  step.kind === 'status' && step.id !== undefined && step.id.startsWith(SUBAGENT_ROW)

const statusOf = ({ detail, isComplete }: StoredThinkingStep): SubagentStatus => {
  if (detail?.status === 'ok' || detail?.status === 'error') return detail.status
  return isComplete ? 'ended' : 'running'
}

/** What the chat did itself: without its subagents and without what they did. */
export const ownSteps = <Step extends Row>(steps: readonly Step[]): Step[] =>
  steps.filter((step) => !step.subagentRunId && !isSubagentRow(step))

export const subagentsAtWork = (steps: readonly (Row & { isComplete: boolean })[]): boolean =>
  steps.some((step) => isSubagentRow(step) && !step.isComplete)

export function subagentsOf(steps: readonly StoredThinkingStep[]): Subagent[] {
  const agents = new Map<string, Subagent>()
  const roots: Subagent[] = []
  const rows = steps.filter(isSubagentRow)
  for (const step of rows) {
    const runId = step.id.slice(SUBAGENT_ROW.length)
    const { name, description } = step.detail ?? {}
    agents.set(runId, {
      runId,
      turnId: step.userMessageId,
      name: typeof name === 'string' ? name : 'subagent',
      ...(typeof description === 'string' ? { said: description } : {}),
      ...step.subagent,
      status: statusOf(step),
      steps: [],
      children: [],
    })
  }
  for (const step of rows) {
    const agent = agents.get(step.id.slice(SUBAGENT_ROW.length))!
    const parent = step.subagentRunId ? agents.get(step.subagentRunId) : undefined
    ;(parent?.children ?? roots).push(agent)
  }
  for (const step of steps) {
    if (step.subagentRunId && !isSubagentRow(step)) agents.get(step.subagentRunId)?.steps.push(step)
  }
  return roots
}

const withChildren = (agents: readonly Subagent[]): Subagent[] =>
  agents.flatMap((agent) => [agent, ...withChildren(agent.children)])

export const subagentRounds = (steps: readonly StoredThinkingStep[]) =>
  withChildren(subagentsOf(steps)).flatMap((agent) => workRounds(agent.steps))

/** All of a turn's subagents side by side, those a subagent started after the one that started them. */
export const allSubagents = withChildren

export const hasSession = ({ steps, brief, report }: Subagent): boolean => steps.length > 0 || Boolean(brief ?? report)

export const subagentWork = (agent: Subagent): WorkRow[] =>
  workRounds(agent.steps, agent.status === 'running').flatMap(allRows)

export type SessionEntry = { kind: 'work'; row: WorkRow } | { kind: 'note'; note: SteerNote }

/** What happened in a subagent's session, in order: its steps, and between them what the person wrote to it. */
export const sessionEntries = (agent: Subagent): SessionEntry[] => {
  const placeOf = (row: WorkRow): number =>
    agent.steps.findIndex((step) => step.id === row.id || (step.callId !== undefined && row.callIds.includes(step.callId)))
  const notes = steerNotesOf(agent.steps, agent.runId).map((note) => ({ at: agent.steps.findIndex((step) => step.id === note.id), entry: { kind: 'note' as const, note } }))
  const work = subagentWork(agent).map((row) => ({
    at: placeOf(row),
    entry: { kind: 'work' as const, row },
  }))
  return [...work, ...notes].sort((a, b) => a.at - b.at).map(({ entry }) => entry)
}
