import 'server-only'
import { officeDay } from '@/lib/format'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getProjectProfile } from '@/lib/project-profile/profile-service'
import { procedureSchema, type AsOfQuery, type Procedure } from '@/lib/base-knowledge/wire/time'
import { readRulesetsInForce } from '../store/rulesets'
import { loadEditionBindings } from '../chain/load'
import { countryOf } from '../chain/territory-chain'
import type { BindingLaw } from '../context/resolve'
import { editionBoundOn, lawsBinding } from './bound-edition'
import { editionAsOf, editionForProcedure, type AsOfAnswer } from './as-of'
import { procedureFromProfile, profileHasProcedure } from './profile-procedure'
import { callText } from '@/lib/agent-api/call-text'
import { closestIds } from './closest-ids'
import { readTerritoryChain, readTerritoryZones, readWorkInTime } from './repository'
import { readableWorkIds } from './works'

export type AsOfResponse = {
  workId: string
  territoryChain: string[]
  asOf: string | null
  procedure: Procedure | null
  answer: (AsOfAnswer & { boundBy?: BindingLaw[] }) | { status: 'undetermined'; reason: 'records_unreadable'; recordIds: string[] }
}

async function procedureOf(
  session: AuthorizedSession,
  query: AsOfQuery
): Promise<Procedure | null> {
  if (query.asOf !== undefined) return null
  if (query.projectId !== undefined && query.procedureId !== undefined) {
    const state = await getProjectProfile(session, query.projectId)
    const facts = state.profile.facts
    if (!profileHasProcedure(facts, query.procedureId))
      throw new NotFoundError(
        `The project's profile names no procedure ${query.procedureId}; record its dates first (filed_on@${query.procedureId}).`
      )
    return procedureFromProfile(facts, query.procedureId)
  }
  return procedureSchema.parse({
    procedureType: query.procedureType ?? null,
    filedOn: query.filedOn ?? null,
    decidedOn: query.decidedOn ?? null,
    worksStartedOn: query.worksStartedOn ?? null,
  })
}

export function worksCall(territoryId: string): string {
  return callText({ name: 'knowledge-get', input: { view: 'works', territoryId } })
}

async function unknownWork(organizationId: string, query: AsOfQuery): Promise<string> {
  const closest = closestIds(query.workId, await readableWorkIds(organizationId))
  const nearest = closest.length > 0 ? ` Closest: ${closest.join(', ')}.` : ''
  return `No work ${query.workId} that this office reads.${nearest} The works it reads: ${worksCall(query.territoryId)}`
}

export async function editionAsOfForSession(
  session: AuthorizedSession,
  query: AsOfQuery,
  now: Date = new Date()
): Promise<AsOfResponse> {
  const organizationId = session.organizationId
  const procedure = await procedureOf(session, query)
  const [read, chain] = await Promise.all([
    readWorkInTime(organizationId, query.workId),
    readTerritoryChain(organizationId, query.territoryId, query.asOf ?? officeDay(now)),
  ])
  if (!read) throw new NotFoundError(await unknownWork(organizationId, query))
  const base = { workId: query.workId, territoryChain: chain, asOf: query.asOf ?? null, procedure }
  if (read.truncated || read.unreadable.length > 0)
    return {
      ...base,
      answer: { status: 'undetermined', reason: 'records_unreadable', recordIds: read.unreadable },
    }
  const country = countryOf(query.territoryId)
  const held = country ? await loadEditionBindings(organizationId, [country]) : null
  if (procedure === null) {
    const day = query.asOf as string
    const bound = held ? editionBoundOn(held, query.workId, chain, day) : null
    if (bound) return { ...base, answer: bound.status === 'determined' ? { ...bound, referenceDate: null, transitions: [] } : bound }
    return { ...base, answer: editionAsOf(read.work, day) }
  }
  const rules = await readRulesetsInForce(organizationId, {
    purpose: 'reference_date',
    territoryIds: chain,
  })
  if (rules.truncated || rules.unreadable.length > 0)
    return {
      ...base,
      answer: { status: 'undetermined', reason: 'records_unreadable', recordIds: rules.unreadable },
    }
  const answer = editionForProcedure({
    work: read.work,
    rulesets: rules.rulesets,
    chain,
    zones: await readTerritoryZones(organizationId, chain),
    procedure,
    now,
  })
  if (answer.status !== 'determined' || !held) return { ...base, answer }
  return { ...base, answer: { ...answer, boundBy: lawsBinding(held, answer.edition.id, chain) } }
}
