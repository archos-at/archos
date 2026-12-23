import 'server-only'

import { AsyncLocalStorage } from 'node:async_hooks'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { ContextKind } from '@/lib/conversation-context/types'
import type { TurnFocus } from '@/lib/conversation-context/wire'
import type { CallDoor, SessionSource } from './call-door'

export type ActingReader = 'agent' | 'person'

export interface ActingTurn {
  readonly conversationId: string
  readonly answerMessageId: string | null
  readonly focus: TurnFocus | null
  readonly kind: ContextKind | null
}

interface ActingCall {
  readonly session: AuthorizedSession
  readonly reader: ActingReader
  readonly proposalId?: string
  readonly decisionSource?: ActingDecisionSource
  readonly clientId?: string
  readonly door?: CallDoor
  readonly sessionSource?: SessionSource
  readonly ownShelfReadable?: boolean
  readonly ownShelfApplier?: string
  readonly turn?: ActingTurn
}

export type ActingDecisionSource = 'elicitation' | 'app' | 'app-unverified'

export interface ActingOrigin {
  readonly proposalId?: string
  readonly decisionSource?: ActingDecisionSource
  readonly clientId?: string
  readonly door?: CallDoor
  readonly sessionSource?: SessionSource
  readonly ownShelfReadable?: boolean
  readonly ownShelfApplier?: string
  readonly turn?: ActingTurn
}

const acting = new AsyncLocalStorage<ActingCall>()

export function runAsActingSession<T>(
  session: AuthorizedSession,
  fn: () => Promise<T>,
  reader: ActingReader = 'person',
  origin: ActingOrigin = {},
): Promise<T> {
  return acting.run(
    {
      session,
      reader,
      ...(origin.proposalId ? { proposalId: origin.proposalId } : {}),
      ...(origin.decisionSource ? { decisionSource: origin.decisionSource } : {}),
      ...(origin.clientId ? { clientId: origin.clientId } : {}),
      ...(origin.door ? { door: origin.door } : {}),
      ...(origin.sessionSource ? { sessionSource: origin.sessionSource } : {}),
      ...(origin.ownShelfReadable ? { ownShelfReadable: true } : {}),
      ...(origin.ownShelfApplier ? { ownShelfApplier: origin.ownShelfApplier } : {}),
      ...(origin.turn ? { turn: origin.turn } : {}),
    },
    fn,
  )
}

export function currentActingSession(): AuthorizedSession | undefined {
  return acting.getStore()?.session
}

export function actingReaderIsAgent(): boolean {
  return acting.getStore()?.reader === 'agent'
}

export function actingOwnShelfReadable(): boolean {
  return acting.getStore()?.ownShelfReadable === true
}

export function actingAppliesOwnShelfProposal(userId: string): boolean {
  const call = acting.getStore()
  return (
    call !== undefined &&
    call.reader === 'person' &&
    call.door === undefined &&
    call.proposalId !== undefined &&
    call.ownShelfApplier === userId &&
    call.session.userId === userId
  )
}

export function actingTurn(): ActingTurn | undefined {
  return acting.getStore()?.turn
}

export function actingProposalId(): string | undefined {
  return acting.getStore()?.proposalId
}

export function actingDecision(): { proposalId?: string; decisionSource?: ActingDecisionSource } | undefined {
  const call = acting.getStore()
  if (!call) return undefined
  return { proposalId: call.proposalId, decisionSource: call.decisionSource }
}

export function actingClientId(): string | undefined {
  return acting.getStore()?.clientId
}

export function actingDoor(): { door: CallDoor; sessionSource: SessionSource } | undefined {
  const call = acting.getStore()
  return call?.door && call.sessionSource ? { door: call.door, sessionSource: call.sessionSource } : undefined
}
