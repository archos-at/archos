import type { Translator } from '@/i18n'
import type { ActionVerb, StoredAction } from '@/lib/conversations/message-provenance'
import { isOpenModelCall } from './open-model-words'
import { workParts } from './work-sentence'

export type StepKind = ActionVerb | 'openModel'

export type FailedSteps = readonly StoredAction[]

export const kindOfStep = (action: Pick<StoredAction, 'verb' | 'target'>): StepKind => (isOpenModelCall(action) ? 'openModel' : action.verb)

export const NO_FAILED_STEPS: FailedSteps = []

export const joinedSteps = (all: Iterable<FailedSteps | undefined>): FailedSteps => [...all].flatMap((one) => one ?? [])

export function countedByKind(failed: FailedSteps): Partial<Record<StepKind, number>> {
  const counted: Partial<Record<StepKind, number>> = {}
  for (const action of failed) counted[kindOfStep(action)] = (counted[kindOfStep(action)] ?? 0) + 1
  return counted
}

const kindsOf = (failed: FailedSteps): [StepKind, number][] =>
  (Object.entries(countedByKind(failed)) as [StepKind, number][]).sort(([, one], [, other]) => other - one)

/** A failed step in the words its row in the list has: what it did, then how it failed. */
export function failedSentence(t: Translator, action: StoredAction): string {
  const parts = workParts(t, action)
  return `${[parts.verb, parts.object].filter(Boolean).join(' ')} · ${parts.result ?? ''}`
}

export interface FailedWords {
  /** The one step by its own words, or every kind of step with its count: „8 Schritte fehlgeschlagen: 5 Modellabfragen, 3 Suchen“. */
  full: string
  /** What fits a narrow pill: the kind itself when there is one, else the steps. */
  short: string
}

export function failedWords(t: Translator, failed: FailedSteps): FailedWords {
  const kinds = kindsOf(failed)
  const named = kinds.map(([verb, count]) => t(`thinking.work.failedKind.${verb}`, { count })).join(', ')
  const only = t('thinking.work.failedOnly', { kinds: named })
  const [one] = failed
  if (failed.length === 1 && one) return { full: failedSentence(t, one), short: only }
  if (kinds.length === 1) return { full: only, short: only }
  return { full: t('thinking.work.failedSteps', { count: failed.length, kinds: named }), short: t('thinking.work.failedStepsShort', { count: failed.length }) }
}
