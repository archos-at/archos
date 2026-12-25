import { describe, expect, it } from 'vitest'

import { projectIntakeDefinitionV1 as definition } from '@/lib/project-profile/intake-definition'
import type { BuildingInstance } from '@/lib/project-profile/intake-building-keys'
import { buildIntakeProfile } from '@/lib/project-profile/intake-profile'
import type { ProjectPrimitiveValue } from '@/lib/project-profile/types'

import { rebaseIntakeAnswers } from './rebase-intake-answers'

type Answers = Record<string, ProjectPrimitiveValue>

const FIRST = { id: 'bldg1', name: 'Bauwerk 1' }
const sheet = (answers: Answers, ...buildings: BuildingInstance[]) => ({ answers, buildings: [FIRST, ...buildings] })
const saved = ({ answers, buildings }: ReturnType<typeof sheet>) =>
  buildIntakeProfile(answers, definition, { buildings })
const rebase = (
  typed: ReturnType<typeof sheet>,
  before: ReturnType<typeof sheet>,
  after: ReturnType<typeof sheet>
) => rebaseIntakeAnswers(typed, saved(before), saved(after), definition)

const HOUSE = { id: 'bldg2', name: 'Haus B' }
const GARAGE = { id: 'bldg2', name: 'Garage' }

describe('rebaseIntakeAnswers', () => {
  it('keeps both buildings when two people each added one under the same id', () => {
    const rebased = rebase(
      sheet({ 'D0@bldg2': ['office'] }, HOUSE),
      sheet({}),
      sheet({ 'D0@bldg2': ['garage'] }, GARAGE)
    )
    expect(rebased.buildings).toEqual([FIRST, GARAGE, { id: 'bldg3', name: 'Haus B' }])
    expect(rebased.answers).toMatchObject({ 'D0@bldg2': ['garage'], 'D0@bldg3': ['office'] })
    expect([...rebased.newIdOf]).toEqual([['bldg2', 'bldg3']])
  })

  it('takes the building one has just saved oneself for the same building', () => {
    const mine = sheet({ 'D0@bldg2': ['office'] }, HOUSE)
    const rebased = rebase(mine, sheet({}), mine)
    expect(rebased.buildings).toEqual(mine.buildings)
    expect(rebased.newIdOf.size).toBe(0)
  })

  it('removes a building nobody else touched', () => {
    const before = sheet({ 'D0@bldg2': ['office'] }, HOUSE)
    const rebased = rebase(sheet({}), before, before)
    expect(rebased.buildings).toEqual([FIRST])
    expect(rebased.answers).not.toHaveProperty('D0@bldg2')
  })

  it('keeps a removed building somebody else changed meanwhile, with all its answers', () => {
    const before = sheet({ 'D0@bldg2': ['office'] }, HOUSE)
    const renamed = sheet(before.answers, { ...HOUSE, name: 'Haus C' })
    const rebased = rebase(sheet({}), before, renamed)
    expect(rebased.buildings).toEqual(renamed.buildings)
    expect(rebased.answers).toMatchObject({ 'D0@bldg2': ['office'] })
  })

  it('keeps a building somebody else removed when one has changed it oneself', () => {
    const before = sheet({ 'D0@bldg2': ['office'] }, HOUSE)
    const typed = sheet({ 'D0@bldg2': ['garage'] }, HOUSE)
    const rebased = rebase(typed, before, sheet({}))
    expect(rebased.buildings).toEqual(typed.buildings)
    expect(rebased.answers).toMatchObject({ 'D0@bldg2': ['garage'] })
  })
})
