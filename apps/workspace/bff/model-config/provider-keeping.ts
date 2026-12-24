import type { Translator } from '@/i18n'
import { modelName } from './model-makers'
import type { ZdrCoverage } from './zdr-coverage'

export interface ZdrStanding {
  zdrOnly: boolean
  zdrApplicable: boolean | null
  zdrCoverage: ZdrCoverage | null
}

/** Whether the AI providers keep the office's questions: where the rule applies it holds on every request, and a model without such a provider is refused. */
export type ProviderKeeping =
  | { kind: 'met' }
  | { kind: 'refused'; count: number; models: readonly string[] | null }
  | { kind: 'models-unchecked' }
  | { kind: 'key-unchecked' }
  | { kind: 'allowed' }
  | { kind: 'unenforceable' }

export type ProviderKeepingKind = ProviderKeeping['kind']

export function providerKeeping({ zdrOnly, zdrApplicable, zdrCoverage }: ZdrStanding): ProviderKeeping {
  if (!zdrOnly) return { kind: 'allowed' }
  if (zdrApplicable === false) return { kind: 'unenforceable' }
  if (zdrApplicable === null) return { kind: 'key-unchecked' }
  if (!zdrCoverage || zdrCoverage.status === 'unknown') return { kind: 'models-unchecked' }
  const refused = [...new Set(zdrCoverage.blockedGroups.map(({ modelId }) => modelId))]
  if (refused.length > 0) return { kind: 'refused', count: refused.length, models: refused.map((modelId) => modelName(modelId)) }
  return zdrCoverage.unresolvedGroups.length > 0 ? { kind: 'models-unchecked' } : { kind: 'met' }
}

/** The same status for a reader who may not see which models the office uses: how many, but not their names. */
export const withoutModelNames = (keeping: ProviderKeeping): ProviderKeeping => (keeping.kind === 'refused' ? { ...keeping, models: null } : keeping)

const WORDS: Readonly<Record<Exclude<ProviderKeepingKind, 'refused'>, string>> = {
  met: 'models.keeping.met',
  'models-unchecked': 'models.keeping.modelsUnchecked',
  'key-unchecked': 'models.keeping.keyUnchecked',
  allowed: 'models.keeping.allowed',
  unenforceable: 'models.keeping.unenforceable',
}

/** The one line both the AI settings and the page about the CAD program say, with the translator of the organization's words. */
export function keepingStatus(keeping: ProviderKeeping, t: Translator, locale: string): string {
  if (keeping.kind !== 'refused') return t(WORDS[keeping.kind])
  if (!keeping.models) return t('models.keeping.refusedUnnamed', { count: keeping.count })
  return t('models.keeping.refused', { count: keeping.count, models: new Intl.ListFormat(locale, { type: 'conjunction' }).format(keeping.models) })
}

export const keepingTone = (keeping: ProviderKeeping): 'success' | 'warning' | 'destructive' =>
  keeping.kind === 'met' ? 'success' : keeping.kind === 'allowed' ? 'destructive' : 'warning'
