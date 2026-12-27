import { areaOf, featureOf, FEATURE_IDS, parentOf, partsOf, type FeatureId } from '@/lib/features/map'
import { USE_CASES, type UseCaseId } from '@/lib/features/use-cases'
import { translatorFor } from '@/i18n/namespace'
import { featuresCopy } from '@/i18n/namespaces/features'

const t = translatorFor(featuresCopy, 'en')
const line = (id: FeatureId, depth: number): string => {
  const { flags } = featureOf(id)
  return `${'  '.repeat(depth)}${id}  ${t(`names.${id}`)}${flags ? `  [${flags.join(', ')}]` : ''}`
}
const tree = (id: FeatureId, depth: number): string[] => [line(id, depth), ...partsOf(id).flatMap((part) => tree(part, depth + 1))]

const useCases = (Object.keys(USE_CASES) as UseCaseId[]).map((id) =>
  [t(`useCases.${id}`), ...USE_CASES[id].map((feature) => line(feature, 1))].join('\n'),
)
const wholes = FEATURE_IDS.filter((id) => !parentOf(id))
const areas = [...new Set(wholes.map(areaOf))].map((area) =>
  [t(`areas.${area}`), ...wholes.filter((id) => areaOf(id) === area).flatMap((id) => tree(id, 1))].join('\n'),
)

console.log(['# Use cases', ...useCases, '# Features', ...areas].join('\n\n'))
