import { BUILDING_ID_IN_ANSWER_KEY, defaultBuildings, type BuildingInstance } from '@/lib/project-profile/intake-building-keys'
import { answersFromProfile } from '@/lib/project-profile/intake-profile'
import type { ProjectIntakeDefinition } from '@/lib/project-profile/intake-types'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'

interface IntakeSheet {
  answers: Record<string, ProjectPrimitiveValue>
  buildings: BuildingInstance[]
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

// The stored brief wins wherever it changed, so a save never replaces an answer nobody saw.
export function rebaseIntakeAnswers(
  typed: IntakeSheet,
  startedOn: ProjectProfile | null,
  stored: ProjectProfile | null,
  definition: ProjectIntakeDefinition
): IntakeSheet {
  const sheetOf = (profile: ProjectProfile | null): IntakeSheet =>
    profile ? answersFromProfile(profile, definition) : { answers: {}, buildings: defaultBuildings() }
  const before = sheetOf(startedOn)
  const after = sheetOf(stored)

  const ids = (sheet: IntakeSheet) => new Set(sheet.buildings.map((building) => building.id))
  const beforeIds = ids(before)
  const typedIds = ids(typed)
  const afterIds = ids(after)
  const removedHere = (id: string) => beforeIds.has(id) && !typedIds.has(id)
  const buildings = [
    ...after.buildings.filter((building) => !removedHere(building.id)),
    ...typed.buildings.filter((building) => !afterIds.has(building.id) && !beforeIds.has(building.id)),
  ].map((building) => {
    const was = before.buildings.find((candidate) => candidate.id === building.id)
    const now = after.buildings.find((candidate) => candidate.id === building.id)
    const mine = typed.buildings.find((candidate) => candidate.id === building.id)
    return mine && now && was?.name === now.name ? mine : building
  })

  const kept = new Set(buildings.map((building) => building.id))
  const answers: Record<string, ProjectPrimitiveValue> = {}
  const keys = new Set([before, typed, after].flatMap((sheet) => Object.keys(sheet.answers)))
  for (const key of keys) {
    const buildingId = BUILDING_ID_IN_ANSWER_KEY.exec(key)?.[1]
    if (buildingId && !kept.has(buildingId)) continue
    const storedChanged = !same(before.answers[key], after.answers[key])
    const value = storedChanged ? after.answers[key] : typed.answers[key]
    if (value !== undefined) answers[key] = value
  }
  return { answers, buildings }
}
