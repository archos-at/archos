import 'server-only'

import {
  type ConversationAudience,
  type ReadCarries,
  READ_REFUSALS,
  conversationAudienceOf,
  judgeTurnWithoutConversation,
  judgeWorkspaceRead,
  ownRestrictingFolders,
  recordWorkspaceHandOut,
  shelfUseSinceJudged,
} from './conversation-audience'
import type { AgentOperation } from './operation'
import type { TargetInput } from './operation-targets'
import type { AgentPrincipal } from './principal'
import { admitPersonalShelfForTurn } from '@/lib/documents/personal-shelf-door'
import { admitPersonalShelfRead } from './personal-shelf-read'

interface AudienceRead {
  readonly carries: ReadCarries
  readonly reason: string
  /** The read answers for every reader only when it is asked with these. */
  readonly only?: Readonly<Record<string, string>>
}

export const AUDIENCE_READS: Readonly<Record<string, AudienceRead>> = {
  'document-get': { carries: 'document', reason: 'the document as its listing row, which every reader of it sees' },
  'document-text-get': { carries: 'document', reason: 'the document’s own text, which every reader of it reads' },
  'annotation-list': { carries: 'document', reason: 'the document’s annotations and their threads, which every reader of it sees' },
  'project-get': { carries: 'projectFacts', reason: 'the project row, gated by project:view alone' },
  'project-profile-get': { carries: 'projectFacts', reason: 'the project’s profile, gated by project:view alone' },
  'project-decision-list': { carries: 'projectFacts', only: { forEverybody: 'true' }, reason: 'the decisions everybody in the project reads, without internal ones' },
}

const carriesOf = (name: string, { query = {} }: TargetInput): ReadCarries | undefined => {
  const read = AUDIENCE_READS[name]
  return Object.entries(read?.only ?? {}).every(([key, value]) => query[key] === value) ? read?.carries : undefined
}

export function sharedConversationReadRefusal(): string {
  return READ_REFUSALS.shared
}

export function backendReadShape(op: { readonly name: string; readonly domain: AgentOperation['domain'] }) {
  return { name: op.name, domain: op.domain, path: '/api/mcp' as const }
}

export interface ReadGate {
  beforeRead(
    op: {
      readonly name: string
      readonly domain: AgentOperation['domain']
      readonly path?: AgentOperation['path']
      readonly spansProjects?: AgentOperation['spansProjects']
      readonly selfJudged?: AgentOperation['selfJudged']
      readonly ownProjectOnly?: AgentOperation['ownProjectOnly']
    },
    input?: TargetInput,
  ): Promise<string | null>
  afterRead(
    op: {
      readonly path?: AgentOperation['path']
      readonly spansProjects?: AgentOperation['spansProjects']
      readonly selfJudged?: AgentOperation['selfJudged']
    },
    input?: TargetInput,
  ): Promise<string | null>
  mayHandOnLink(): Promise<boolean>
}

const gates = new WeakMap<AgentPrincipal, ReadGate>()

function buildGate(principal: AgentPrincipal): ReadGate {
  let audience: Promise<ConversationAudience | null> | undefined
  let ownFolders: Promise<string[]> | undefined
  const audienceOnce = () => (audience ??= conversationAudienceOf(principal))
  return {
    async beforeRead(op, input = {}) {
      if (op.selfJudged) return null
      const elsewhere = op.ownProjectOnly && principal.credential === 'turn' && input.params?.id !== principal.projectId ? READ_REFUSALS.officeServerElsewhere : null
      if (principal.credential === 'turn' && !principal.conversationId) {
        if (!op.path) return elsewhere
        const judged = await judgeTurnWithoutConversation(principal, { path: op.path, spansProjects: op.spansProjects }, input)
        if ('refusal' in judged) return judged.refusal
        if (elsewhere) return elsewhere
        if (judged.ownShelf) admitPersonalShelfForTurn(principal.session)
        return null
      }
      const now = await audienceOnce()
      if (!now) return elsewhere
      const shape = op.path ? { path: op.path, spansProjects: op.spansProjects } : null
      const judged = await judgeWorkspaceRead(principal, now, shape, input, carriesOf(op.name, input), () =>
        (ownFolders ??= ownRestrictingFolders(principal)),
      )
      if ('refusal' in judged) return judged.refusal
      if (elsewhere) return elsewhere
      if (judged.personalShelf && !(await admitPersonalShelfRead(principal))) return READ_REFUSALS.personalShelf
      return (await recordWorkspaceHandOut(principal, now, judged.handOut)) ? null : READ_REFUSALS.audienceChanged
    },
    async afterRead(op, input = {}) {
      if (op.selfJudged || !op.path || !(await audienceOnce())) return null
      const since = await shelfUseSinceJudged(principal, { path: op.path, spansProjects: op.spansProjects }, input)
      if (!since) return null
      if ('refusal' in since) return since.refusal
      return (await admitPersonalShelfRead(principal)) ? null : READ_REFUSALS.personalShelf
    },
    async mayHandOnLink() {
      const now = await audienceOnce()
      return !now || now.workspaceRead === 'all'
    },
  }
}

export function readGateFor(principal: AgentPrincipal): ReadGate {
  let gate = gates.get(principal)
  if (!gate) {
    gate = buildGate(principal)
    gates.set(principal, gate)
  }
  return gate
}
