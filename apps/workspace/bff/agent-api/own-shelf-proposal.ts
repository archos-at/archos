import 'server-only'
import { ForbiddenError } from '@/lib/api/errors'
import { READ_REFUSALS, namesPersonalScope } from './conversation-audience'
import { type AgentOperation, servesOwnShelf } from './operation'
import { type OperationTarget, type TargetInput, placesOf } from './operation-targets'
import { admitPersonalShelfRead, type ShelfAdmittingParty } from './personal-shelf-read'

export type ProposingParty = ShelfAdmittingParty & { readonly projectId?: string | null }

async function namesOwnShelf(
  party: ProposingParty,
  op: Pick<AgentOperation, 'path'>,
  input: TargetInput,
  targets: readonly OperationTarget[],
): Promise<boolean> {
  if (namesPersonalScope(input) || servesOwnShelf(op)) return true
  const documents = targets.filter((target) => target.type === 'document')
  if (documents.length === 0) return false
  const places = await placesOf(party.session.organizationId, party.session.userId, documents)
  return places.some((place) => place?.document?.personal === true)
}

export async function ownShelfOfProposal(
  party: ProposingParty,
  op: Pick<AgentOperation, 'path'>,
  input: TargetInput,
  targets: readonly OperationTarget[],
): Promise<string | null> {
  if (!(await namesOwnShelf(party, op, input, targets))) return null
  if (party.projectId || !(await admitPersonalShelfRead(party))) throw new ForbiddenError(READ_REFUSALS.personalShelf)
  return party.session.userId
}
