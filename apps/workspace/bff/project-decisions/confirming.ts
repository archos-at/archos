import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { userIdOf } from '@/lib/auth/me'
import { UnprocessableError } from '@/lib/api/errors'
import { opensEveryProject, PERMISSION_CHECKS_AT_ONCE, userHoldsProjectPermission } from '@/lib/authz/project-membership'
import { findProjectInOrg } from '@/lib/projects/repository'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { inPool } from '@/lib/utils/in-pool'
import type { DecisionChanges } from './repository'
import { DECISION_REFUSAL } from './vocabulary'

export interface NamedDecider {
  decidedByUserId?: string | null
  decidedByName?: string | null
}

export interface Standing {
  /** The person leads the project, so they speak for everybody without an account here. */
  readonly leads: boolean
  /** False for the agent, and for a sentence found somewhere rather than told. */
  readonly personSaysSo: boolean
}

type ConfirmingFacts = Required<Pick<DecisionChanges, 'decidedByUserId' | 'decidedByName' | 'askedUserId' | 'confirmedBy' | 'confirmedAt'>> & {
  status: 'confirmed' | 'unconfirmed'
}

async function projectLeadOf(organizationId: string, projectId: string): Promise<string | null> {
  const leads = (userId: string) => userHoldsProjectPermission({ organizationId }, projectId, userId, 'project:manage')
  const project = await findProjectInOrg(projectId, organizationId)
  if (project?.createdBy && (await leads(project.createdBy))) return project.createdBy
  const people = [...(await loadOrganizationDirectory(organizationId)).values()].sort((a, b) => a.name.localeCompare(b.name, 'de'))
  const answers = await inPool(people, PERMISSION_CHECKS_AT_ONCE, (person) => leads(person.userId))
  const leading = people.filter((_, index) => answers[index])
  const everywhere = await inPool(leading, PERMISSION_CHECKS_AT_ONCE, (person) => opensEveryProject(organizationId, person.userId))
  return (leading.find((_, index) => !everywhere[index]) ?? leading[0])?.userId ?? null
}

async function whoConfirms(session: AuthorizedSession, projectId: string, deciderId: string | null, leads: boolean): Promise<string> {
  if (deciderId === session.userId) return deciderId
  if (deciderId) {
    if (await userHoldsProjectPermission(session, projectId, deciderId, 'project:view')) return deciderId
    throw new UnprocessableError('That person does not open this project, so nobody could ask them. Name them with `decidedByName`.', {
      field: 'decidedByUserId',
      reason: DECISION_REFUSAL.deciderCannotAnswer,
    })
  }
  const lead = leads ? session.userId : await projectLeadOf(session.organizationId, projectId)
  if (lead) return lead
  throw new UnprocessableError('Nobody leads this project, so nobody can confirm it.', { reason: DECISION_REFUSAL.nobodyConfirms })
}

export async function confirmerOrLead({ organizationId }: AuthorizedSession, projectId: string, confirmedBy: string | null): Promise<string> {
  if (confirmedBy && (await userHoldsProjectPermission({ organizationId }, projectId, confirmedBy, 'project:view'))) return confirmedBy
  const lead = await projectLeadOf(organizationId, projectId)
  if (lead) return lead
  throw new UnprocessableError('Nobody leads this project, so nobody can say whether it is over.', { reason: DECISION_REFUSAL.nobodyConfirms })
}

/** A decision is confirmed at once only by the person who has to stand behind it. Everybody else asks that one person. */
export async function confirmingOf(session: AuthorizedSession, projectId: string, named: NamedDecider, { leads, personSaysSo }: Standing): Promise<ConfirmingFacts> {
  const decidedByUserId = named.decidedByUserId ? userIdOf(named.decidedByUserId, session) : null
  const askedUserId = await whoConfirms(session, projectId, decidedByUserId, leads)
  const decider = { decidedByUserId, decidedByName: named.decidedByName ?? null }
  return personSaysSo && askedUserId === session.userId
    ? { ...decider, status: 'confirmed', askedUserId, confirmedBy: session.userId, confirmedAt: new Date() }
    : { ...decider, status: 'unconfirmed', askedUserId, confirmedBy: null, confirmedAt: null }
}
