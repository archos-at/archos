import { isDeepStrictEqual } from 'node:util'
import type { ProjectIntakeDefinition } from '@/lib/project-profile/intake-types'
import { validateProfilePatchVocabulary } from '@/lib/project-profile/intake-vocabulary'
import type { ProfileAlternative, ProfileEvidence } from '@/lib/project-profile/evidence-schema'
import { encodePointerSegment } from '@/lib/project-profile/json-pointer'
import type { ProjectAssumption, ProjectFact, ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'
import { isBuildingClassKey, isDerived, withDerivedClass } from './derivation-view'
import { reasonFromEvidence } from './evidence'
import { confirmedFact, profileKeyParts, suggestedAssumption, withoutAlternative } from './profile-edits'
import { withClassesDerived, type RecordContext } from './record'
import { setupUnpublished } from './setup-scope'
import type { DismissedValue, IntakeDecision, IntakeDecisionResult } from './types'

export const DECISION_REFUSALS = {
  nothingToConfirm: 'nothing-to-confirm',
  nothingToDismiss: 'nothing-to-dismiss',
  noSuchAlternative: 'no-such-alternative',
  vocabulary: 'vocabulary',
} as const

export interface ScoredDecision {
  key: string
  alternativeIndex: number | null
  decision: 'accepted' | 'dismissed'
}

export interface DecisionPlan {
  profile: ProjectProfile
  results: IntakeDecisionResult[]
  changedKeys: string[]
  dismissed: DismissedValue[]
  scored: ScoredDecision[]
}

interface Step {
  profile: ProjectProfile
  result: IntakeDecisionResult
  dismissed?: DismissedValue
  scored?: ScoredDecision
}

const refuse = (profile: ProjectProfile, key: string, reason: string): Step => ({
  profile,
  result: { key, ok: false, reason },
})

function fromReading(entry: { evidence?: ProfileEvidence[] }, assumption?: ProjectAssumption): boolean {
  if (assumption?.source === 'agent_suggested') return true
  return (entry.evidence ?? []).some((evidence) => evidence.kind === 'document' || evidence.kind === 'derivation')
}

function holderOf(profile: ProjectProfile, key: string): ProjectFact | ProjectAssumption | undefined {
  return profile.facts[key] ?? profile.assumptions[key]
}

function withFact(profile: ProjectProfile, key: string, fact: ProjectFact): ProjectProfile {
  return { ...profile, facts: { ...profile.facts, [key]: fact } }
}

interface Decider {
  userId: string
  now: string
}

export interface DecisionContext extends Decider, Pick<RecordContext, 'records' | 'lawWithheld'> {
  definition: ProjectIntakeDefinition
  dismissed?: readonly DismissedValue[]
}

const decidedBy = ({ userId, now }: Decider): ProfileEvidence => ({ kind: 'person', userId, at: now })

function confirmAlternative(profile: ProjectProfile, key: string, index: number, by: Decider): Step {
  const holder = holderOf(profile, key)
  const alternative = holder?.alternatives?.[index]
  if (!holder || !alternative) return refuse(profile, key, DECISION_REFUSALS.noSuchAlternative)
  const fact = confirmedFact(alternative.value, [decidedBy(by), ...alternative.evidence], by.now)
  return {
    profile: withFact(profile, key, fact),
    result: { key, ok: true },
    scored: { key, alternativeIndex: index, decision: 'accepted' },
  }
}

function withSuggestedClassDerived(profile: ProjectProfile, key: string, context: DecisionContext): ProjectProfile {
  const { buildingId } = profileKeyParts(key)
  const derived = isBuildingClassKey(key) && profile.assumptions[key]?.evidence?.some((evidence) => evidence.kind === 'derivation')
  if (!derived || !buildingId || context.lawWithheld || setupUnpublished(profile, context.records)) return profile
  return withDerivedClass(profile, context.definition, buildingId, context.now, context).profile
}

function confirm(stored: ProjectProfile, key: string, by: DecisionContext): Step {
  const profile = key in stored.facts ? stored : withSuggestedClassDerived(stored, key, by)
  const fact = profile.facts[key]
  if (fact) {
    const settled: ProjectFact = { ...fact }
    delete settled.alternatives
    const overruled = fact.alternatives?.find(isDerived)
    return {
      profile: withFact(profile, key, settled),
      result: { key, ok: true },
      ...(overruled ? { dismissed: { key, value: overruled.value } } : {}),
    }
  }
  const assumption = profile.assumptions[key]
  if (!assumption) return refuse(profile, key, DECISION_REFUSALS.nothingToConfirm)
  const next = withFact(profile, key, confirmedFact(assumption.value, [decidedBy(by), ...(assumption.evidence ?? [])], by.now))
  return {
    profile: next,
    result: { key, ok: true },
    ...(fromReading(assumption, assumption) ? { scored: { key, alternativeIndex: null, decision: 'accepted' } } : {}),
  }
}

function replaceHolder(profile: ProjectProfile, key: string, alternatives: ProfileAlternative[]): ProjectProfile {
  const fact = profile.facts[key]
  if (fact) return withFact(profile, key, { ...fact, alternatives })
  const assumption = profile.assumptions[key]
  return { ...profile, assumptions: { ...profile.assumptions, [key]: { ...assumption, alternatives } } }
}

function dismissAlternative(profile: ProjectProfile, key: string, index: number): Step {
  const holder = holderOf(profile, key)
  const alternative = holder?.alternatives?.[index]
  if (!holder || !alternative) return refuse(profile, key, DECISION_REFUSALS.noSuchAlternative)
  return {
    profile: replaceHolder(profile, key, withoutAlternative(holder.alternatives, index)),
    result: { key, ok: true },
    dismissed: { key, value: alternative.value },
    scored: { key, alternativeIndex: index, decision: 'dismissed' },
  }
}

function successorOf(assumption: ProjectAssumption, now: string): ProjectAssumption | null {
  const [next, ...rest] = assumption.alternatives ?? []
  if (!next) return null
  const document = next.evidence.find((evidence) => evidence.kind === 'document')
  const reason = document ? reasonFromEvidence(document) : assumption.reason
  return {
    ...suggestedAssumption(next.value, reason, next.evidence, now),
    ...(rest.length > 0 ? { alternatives: rest } : {}),
  }
}

function dismiss(profile: ProjectProfile, key: string, now: string): Step {
  const assumption = profile.assumptions[key]
  if (!assumption || key in profile.facts) return refuse(profile, key, DECISION_REFUSALS.nothingToDismiss)
  const assumptions = { ...profile.assumptions }
  const successor = successorOf(assumption, now)
  if (successor) assumptions[key] = successor
  else delete assumptions[key]
  return {
    profile: { ...profile, assumptions },
    result: { key, ok: true },
    dismissed: { key, value: assumption.value },
    ...(fromReading(assumption, assumption) ? { scored: { key, alternativeIndex: null, decision: 'dismissed' } } : {}),
  }
}

function answer(profile: ProjectProfile, key: string, value: ProjectPrimitiveValue, by: Decider): Step {
  try {
    validateProfilePatchVocabulary([{ op: 'add', path: `/facts/${encodePointerSegment(key)}`, value }])
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 300) : DECISION_REFUSALS.vocabulary
    return refuse(profile, key, reason)
  }
  const fact = confirmedFact(value, [decidedBy(by)], by.now)
  return { profile: withFact(profile, key, fact), result: { key, ok: true } }
}

function unknown(profile: ProjectProfile, key: string): Step {
  if (profile.unknowns.includes(key)) return { profile, result: { key, ok: true } }
  return { profile: { ...profile, unknowns: [...profile.unknowns, key] }, result: { key, ok: true } }
}

function clear(profile: ProjectProfile, key: string): Step {
  const facts = { ...profile.facts }
  delete facts[key]
  return { profile: { ...profile, facts, unknowns: profile.unknowns.filter((entry) => entry !== key) }, result: { key, ok: true } }
}

function step(profile: ProjectProfile, decision: IntakeDecision, by: DecisionContext): Step {
  switch (decision.action) {
    case 'confirm':
      return decision.alternativeIndex === undefined
        ? confirm(profile, decision.key, by)
        : confirmAlternative(profile, decision.key, decision.alternativeIndex, by)
    case 'dismiss':
      return decision.alternativeIndex === undefined
        ? dismiss(profile, decision.key, by.now)
        : dismissAlternative(profile, decision.key, decision.alternativeIndex)
    case 'answer':
      return answer(profile, decision.key, decision.value, by)
    case 'unknown':
      return unknown(profile, decision.key)
    case 'clear':
      return clear(profile, decision.key)
  }
}

function movedKeys(before: ProjectProfile, after: ProjectProfile, keys: readonly string[]): Set<string> {
  const answered = (profile: ProjectProfile, key: string) => [holderOf(profile, key)?.value, profile.unknowns.includes(key)]
  return new Set(keys.filter((key) => !isDeepStrictEqual(answered(before, key), answered(after, key))))
}

export function planDecisions(
  profile: ProjectProfile,
  decisions: readonly IntakeDecision[],
  context: DecisionContext
): DecisionPlan {
  let current = profile
  const plan: Omit<DecisionPlan, 'profile'> = { results: [], changedKeys: [], dismissed: [], scored: [] }
  for (const decision of decisions) {
    const done = step(current, decision, context)
    current = done.profile
    plan.results.push(done.result)
    if (done.result.ok) plan.changedKeys.push(decision.key)
    if (done.dismissed) plan.dismissed.push(done.dismissed)
    if (done.scored) plan.scored.push(done.scored)
  }
  const moved = movedKeys(profile, current, decisions.map((decision) => decision.key))
  current = withClassesDerived(profile, current, context.definition, moved, {
    ...context,
    dismissed: [...(context.dismissed ?? []), ...plan.dismissed],
  })
  return { ...plan, profile: current, changedKeys: [...new Set([...plan.changedKeys, ...moved])] }
}
