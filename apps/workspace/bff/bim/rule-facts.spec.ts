/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { zoneUses } from '@/lib/project-intake/fact-names'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { BIM_MAIN_USE } from './query-schema'
import { BIM_MAIN_USE_OF_USE, bimRuleFacts } from './rule-facts'

const fact = (value: unknown) => ({ value })

describe('the facts the model rules take from the profile', () => {
  it('give each use the intake asks about a main use of the rules, or none', () => {
    const uses = zoneUses(projectIntakeDefinitionV1).map((option) => option.value)
    expect(Object.keys(BIM_MAIN_USE_OF_USE).sort()).toEqual([...uses].sort())
    for (const main of Object.values(BIM_MAIN_USE_OF_USE)) if (main !== null) expect(BIM_MAIN_USE).toContain(main)
  })

  it('read the class and the uses of a building, as the intake writes them', () => {
    expect(bimRuleFacts({ 'building_class@bldg1': fact(4), 'uses@bldg1': fact(['residential']) })).toEqual({
      buildingClass: 4,
      mainUse: 'residential',
    })
    expect(bimRuleFacts({ 'uses@bldg1': fact(['production']) }).mainUse).toBe('manufacturing')
  })

  it('read nothing from a name the intake does not write', () => {
    expect(bimRuleFacts({ building_class: fact(4), main_use: fact('residential'), uses: fact(['residential']) })).toEqual({
      buildingClass: null,
      mainUse: null,
    })
  })

  it('take the main use of a building with several uses from the largest zone, and none while an area is open or two are equal', () => {
    const mixed = { 'uses@bldg1': fact(['residential', 'retail']), 'zone_area@bldg1@residential': fact(900) }
    expect(bimRuleFacts(mixed).mainUse).toBeNull()
    expect(bimRuleFacts({ ...mixed, 'zone_area@bldg1@retail': fact(200) }).mainUse).toBe('residential')
    expect(bimRuleFacts({ ...mixed, 'zone_area@bldg1@retail': fact(900) }).mainUse).toBeNull()
  })

  it('give no main use the rules know nothing of, rather than skip a rule for it', () => {
    expect(bimRuleFacts({ 'uses@bldg1': fact(['education']) }).mainUse).toBeNull()
  })

  it('take a value only when every building that states it agrees, since the model does not say which building it shows', () => {
    expect(bimRuleFacts({ 'building_class@bldg1': fact(4), 'building_class@bldg2': fact(4) }).buildingClass).toBe(4)
    expect(bimRuleFacts({ 'building_class@bldg1': fact(4), 'building_class@bldg2': fact(2) }).buildingClass).toBeNull()
    expect(bimRuleFacts({ 'uses@bldg1': fact(['office']), 'uses@bldg2': fact(['residential']) }).mainUse).toBeNull()
    expect(bimRuleFacts({ 'building_class@bldg1': fact(9) }).buildingClass).toBeNull()
  })
})
