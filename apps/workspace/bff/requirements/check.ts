import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { contextForPage } from '@/lib/base-knowledge/context/service'
import { REQUIREMENT_MEASURES } from '@/lib/base-knowledge/wire/requirement'
import { requirementAtSite, type RequirementAtSite } from './at-site'
import { judgeRequirement, measuredText, statementTexts } from './judge'
import { releasedRequirements } from './released'
import type { RequirementCheckBody, RequirementCheckView } from './wire'

function refuseForeignInput({ subject, items }: RequirementCheckBody, { site }: RequirementAtSite): void {
  const measures: readonly string[] = REQUIREMENT_MEASURES[subject]
  const foreign = items.flatMap((item) => Object.keys(item.values)).find((key) => !measures.includes(key))
  if (foreign) throw new UnprocessableError(`${foreign} is no measure of ${subject}; it takes ${measures.join(', ')}.`)
  if (!site) return
  const cases = site.requirement.statements.flatMap((statement) => statement.case ?? [])
  const unknown = items.find((item) => item.case !== undefined && !cases.includes(item.case))
  if (unknown) {
    throw new UnprocessableError(`The requirement has no case "${unknown.case}". ${cases.length > 0 ? `It has: ${cases.map((name) => `"${name}"`).join(', ')}.` : 'It tells no cases apart.'}`)
  }
}

export async function checkRequirement(session: AuthorizedSession, projectId: string, body: RequirementCheckBody): Promise<RequirementCheckView> {
  await requireProjectAccess(session, projectId, 'project:view')
  const context = await contextForPage(session.organizationId, projectId)
  const atSite = requirementAtSite(body.subject, context, await releasedRequirements(session.organizationId, context))
  refuseForeignInput(body, atSite)
  const { site, basis } = atSite
  const noVerdict = basis.kind === 'hint' ? basis.reason : null
  return {
    requirement: site && {
      source: [site.designation, site.edition].filter(Boolean).join(', '),
      clause: site.requirement.clause,
      statements: site.requirement.statements.map((statement) => ({
        case: statement.case ?? null,
        clause: statement.clause,
        quote: statement.quote,
        force: statement.force,
        limits: statementTexts([{ ...statement, case: undefined }]),
      })),
      exceptions: site.requirement.exceptions,
    },
    noVerdict,
    items: body.items.map(({ label, readFrom, values, case: only }) => ({
      label,
      readFrom,
      ...(site && !noVerdict ? judgeRequirement(site.requirement, values, only) : { status: 'undecidable' as const, reading: measuredText(values) }),
    })),
  }
}
