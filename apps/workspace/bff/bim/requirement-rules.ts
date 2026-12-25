import type { RequirementSubject } from '@/lib/base-knowledge/wire/requirement'
import type { SiteRequirement } from '@/lib/requirements/at-site'
import { judgeRequirement, measuredText, statementTexts, type Measured } from '@/lib/requirements/judge'
import type { BimRuleFacts, RuleDefinition } from './rule-types'
import type { BimElement } from './types'

/** What a model says of one element: its measures, only a value they cannot exceed, or neither. */
export type ElementReading =
  | { measured: Measured }
  | { atMost: Measured; missing: string; reading: string }
  | { missing: string; reading: string }

export interface RequirementRule {
  id: string
  subject: RequirementSubject
  titleDe: string
  ifcTypes: string[]
  scope?: (element: BimElement) => boolean
  read: (element: BimElement, facts: BimRuleFacts) => ElementReading
}

export function requirementRule(rule: RequirementRule, site: SiteRequirement | null): RuleDefinition {
  return {
    id: rule.id,
    designation: site?.designation ?? 'Baurecht am Standort',
    edition: site?.edition ?? '',
    clause: site?.requirement.clause ?? '',
    titleDe: rule.titleDe,
    thresholdDe: site ? statementTexts(site.requirement.statements) : 'keine freigegebene Anforderung',
    ifcTypes: rule.ifcTypes,
    scope: rule.scope,
    judge: (element, facts) => {
      const read = rule.read(element, facts)
      if ('measured' in read) {
        return site ? judgeRequirement(site.requirement, read.measured) : { status: 'undecidable', reading: measuredText(read.measured) }
      }
      const open = { status: 'undecidable' as const, reading: read.reading, missing: read.missing }
      if (!('atMost' in read) || !site || capsAnything(site)) return open
      const best = judgeRequirement(site.requirement, read.atMost)
      return best.status === 'fail' ? { status: 'fail', reading: `${best.reading} — ${read.reading}` } : open
    },
  }
}

const capsAnything = ({ requirement }: SiteRequirement): boolean =>
  requirement.statements.some(({ limits }) => limits.some((limit) => limit.max !== undefined || limit.target !== undefined))
