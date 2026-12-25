import type { ContextUse, KnowledgeContext } from '@/lib/base-knowledge/context/wire'
import { selectRecord, type StoredRuleset } from '@/lib/base-knowledge/rulesets/select'
import type { Requirement, RequirementSubject } from '@/lib/base-knowledge/wire/requirement'
import { noRequirementBasis, ruleBasis, severalRequirementsBasis, unreadRequirementsBasis, type RuleBasis } from '@/lib/bim/rule-basis'

const SUBJECT_DE: Record<RequirementSubject, string> = {
  stair_flight: 'das Steigungsverhältnis von Treppen',
  habitable_room: 'die lichte Höhe von Aufenthaltsräumen',
}

export interface SiteRequirement {
  designation: string
  edition: string
  requirement: Requirement
}

export interface RequirementAtSite {
  site: SiteRequirement | null
  basis: RuleBasis
}

const bindingUses = (context: KnowledgeContext | null): ContextUse[] => context?.uses.filter((use) => use.role === 'binding') ?? []

export const bindingEditionIds = (context: KnowledgeContext | null): string[] => [
  ...new Set(bindingUses(context).flatMap((use) => use.editionId ?? [])),
]

function released(subject: RequirementSubject, context: KnowledgeContext, rulesets: readonly StoredRuleset[]): SiteRequirement[] {
  const found = new Map<string, SiteRequirement>()
  for (const use of bindingUses(context)) {
    const ofEdition = rulesets.flatMap((ruleset) => {
      const { basisEditionId, body } = ruleset.values
      return basisEditionId === use.editionId && body.kind === 'requirement' && body.payload.subject === subject ? [{ ruleset, requirement: body.payload }] : []
    })
    for (const chain of Object.values(context.chains)) {
      const selection = selectRecord(
        ofEdition.map(({ ruleset }) => ruleset),
        { purpose: 'requirement', chain, on: context.date, workId: use.workId ?? undefined },
      )
      const ids = selection.status === 'found' ? [selection.ruleset.id] : selection.status === 'ambiguous' ? selection.rulesetIds : []
      for (const { ruleset, requirement } of ofEdition) {
        if (ids.includes(ruleset.id)) found.set(ruleset.id, { designation: use.designation ?? use.title, edition: use.editionLabel ?? '', requirement })
      }
    }
  }
  return [...found.values()]
}

export interface ReleasedRequirements {
  rulesets: readonly StoredRuleset[]
  complete: boolean
}

export function requirementAtSite(subject: RequirementSubject, context: KnowledgeContext | null, { rulesets, complete }: ReleasedRequirements): RequirementAtSite {
  if (!complete) return { site: null, basis: unreadRequirementsBasis }
  const found = context ? released(subject, context, rulesets) : []
  if (found.length === 0) return { site: null, basis: noRequirementBasis(SUBJECT_DE[subject], context) }
  if (found.length > 1) {
    return { site: null, basis: severalRequirementsBasis(SUBJECT_DE[subject], found.map(({ designation, edition }) => `${designation}, ${edition}`)) }
  }
  return { site: found[0], basis: ruleBasis(found[0], context) }
}
