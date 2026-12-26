import { FEATURE_IDS, lineageOf, partsOf, type FeatureId } from './map'
import { useCasesOf } from './use-cases'

const RELATED_AT_MOST = 4

/** The features that share the most use cases with this one, nearest first; its parts and what it is a part of have links of their own. */
export function relatedTo(id: FeatureId, among: readonly FeatureId[] = FEATURE_IDS): FeatureId[] {
  const own = new Set(useCasesOf(id))
  const family = new Set([...lineageOf(id), ...lineageOf(id).flatMap(partsOf)])
  const at = FEATURE_IDS.indexOf(id)
  return among
    .filter((other) => !family.has(other) && lineageOf(other).length === 1)
    .map((other) => ({ other, shared: useCasesOf(other).filter((useCase) => own.has(useCase)).length }))
    .filter(({ shared }) => shared > 0)
    .sort((a, b) => b.shared - a.shared || Math.abs(FEATURE_IDS.indexOf(a.other) - at) - Math.abs(FEATURE_IDS.indexOf(b.other) - at))
    .slice(0, RELATED_AT_MOST)
    .map(({ other }) => other)
}
