import {
  BUILDING_ID_IN_ANSWER_KEY,
  BUILDING_ID_PREFIX,
  buildingNumber,
  defaultBuildings,
  type BuildingInstance,
} from '@/lib/project-profile/intake-building-keys'
import { pruneStaleConditionalAnswers } from '@/lib/project-profile/intake-conditions'
import { answersFromProfile } from '@/lib/project-profile/intake-profile'
import type { ProjectIntakeDefinition } from '@/lib/project-profile/intake-types'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'

interface IntakeSheet {
  answers: Record<string, ProjectPrimitiveValue>
  buildings: BuildingInstance[]
}

interface RebasedSheet extends IntakeSheet {
  newIdOf: ReadonlyMap<string, string>
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

const buildingOf = (key: string): string | undefined => BUILDING_ID_IN_ANSWER_KEY.exec(key)?.[1]

const building = (sheet: IntakeSheet, id: string) => sheet.buildings.find((candidate) => candidate.id === id)

const answersOf = (sheet: IntakeSheet, id: string) =>
  Object.entries(sheet.answers)
    .filter(([key]) => buildingOf(key) === id)
    .sort(([a], [b]) => a.localeCompare(b))

const unchanged = (id: string, before: IntakeSheet, now: IntakeSheet): boolean =>
  building(before, id)?.name === building(now, id)?.name && same(answersOf(before, id), answersOf(now, id))

// Every client counts its buildings itself, so two people adding one each give both the same id.
function movedBuildings(typed: IntakeSheet, before: IntakeSheet, after: IntakeSheet): Map<string, string> {
  const everyBuilding = [typed, before, after].flatMap((sheet) => sheet.buildings)
  let last = Math.max(...everyBuilding.map(({ id }) => buildingNumber(id)))
  const moved = new Map<string, string>()
  for (const { id, name } of typed.buildings) {
    const stored = building(after, id)
    if (!stored || building(before, id)) continue
    const contradicts = answersOf(typed, id).some(
      ([key, value]) => key in after.answers && !same(value, after.answers[key])
    )
    if (stored.name !== name || contradicts) moved.set(id, `${BUILDING_ID_PREFIX}${++last}`)
  }
  return moved
}

function withMovedBuildings(sheet: IntakeSheet, moved: ReadonlyMap<string, string>): IntakeSheet {
  const idNow = (id: string) => moved.get(id) ?? id
  return {
    buildings: sheet.buildings.map(({ id, name }) => ({ id: idNow(id), name })),
    answers: Object.fromEntries(
      Object.entries(sheet.answers).map(([key, value]) => {
        const id = buildingOf(key)
        return [id ? key.replace(`@${id}`, `@${idNow(id)}`) : key, value]
      })
    ),
  }
}

// The stored brief wins wherever it changed, so a save never replaces an answer nobody saw. A building one side
// removed goes only when the other side left it as it was.
export function rebaseIntakeAnswers(
  typed: IntakeSheet,
  startedOn: ProjectProfile | null,
  stored: ProjectProfile | null,
  definition: ProjectIntakeDefinition
): RebasedSheet {
  const sheetOf = (profile: ProjectProfile | null): IntakeSheet => {
    if (!profile) return { answers: {}, buildings: defaultBuildings() }
    const sheet = answersFromProfile(profile, definition)
    return { ...sheet, answers: pruneStaleConditionalAnswers(sheet.answers, definition) }
  }
  const before = sheetOf(startedOn)
  const after = sheetOf(stored)
  const moved = movedBuildings(typed, before, after)
  const mine = withMovedBuildings(typed, moved)

  const goes = (id: string, keeper: IntakeSheet) => Boolean(building(before, id)) && unchanged(id, before, keeper)
  const merged = [
    ...after.buildings.flatMap((now) => {
      const own = building(mine, now.id)
      if (!own) return goes(now.id, after) ? [] : [now]
      return building(before, now.id)?.name === now.name ? [own] : [now]
    }),
    ...mine.buildings.filter(({ id }) => !building(after, id) && !goes(id, mine)),
  ]
  const buildings = merged.length > 0 ? merged : after.buildings

  const answers: Record<string, ProjectPrimitiveValue> = {}
  for (const key of new Set([before, mine, after].flatMap((sheet) => Object.keys(sheet.answers)))) {
    const id = buildingOf(key)
    if (id && !buildings.some((kept) => kept.id === id)) continue
    const onlyStored = id !== undefined && !building(mine, id)
    const onlyMine = id !== undefined && !building(after, id)
    const storedChanged = !same(before.answers[key], after.answers[key])
    const value = (onlyStored || (storedChanged && !onlyMine) ? after : mine).answers[key]
    if (value !== undefined) answers[key] = value
  }
  return { answers, buildings, newIdOf: moved }
}
