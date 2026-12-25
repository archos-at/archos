import { TURN_DECISION_HEADER, TURN_DECISION_SIGNATURE_HEADER } from '@/lib/conversation-context/wire'
import { REQUEST_CONTEXT_HEADER_NAMES } from '@/lib/request-context'
import type { SignedTurn } from './principal'

export interface ForwardedTurn {
  readonly signed: SignedTurn
  readonly projectId: string | null
}

export function forwardedHeaders({ envelope, decision }: SignedTurn): Record<string, string> {
  return {
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT.toLowerCase()]: envelope.header,
    [REQUEST_CONTEXT_HEADER_NAMES.REQUEST_CONTEXT_SIG.toLowerCase()]: envelope.signature,
    ...(decision ? { [TURN_DECISION_HEADER]: decision.header, [TURN_DECISION_SIGNATURE_HEADER]: decision.signature } : {}),
  }
}
