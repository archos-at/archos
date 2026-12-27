import { BUILDING_ID_IN_ANSWER_KEY } from '@/lib/project-profile/intake-building-keys'
import type { ProjectPrimitiveValue } from '@/lib/project-profile/types'

export function withoutBuildingAnswers(
  answers: Record<string, ProjectPrimitiveValue>,
  buildingId: string
): Record<string, ProjectPrimitiveValue> {
  const next: Record<string, ProjectPrimitiveValue> = {}
  for (const [key, value] of Object.entries(answers)) {
    if (BUILDING_ID_IN_ANSWER_KEY.exec(key)?.[1] !== buildingId) next[key] = value
  }
  return next
}
