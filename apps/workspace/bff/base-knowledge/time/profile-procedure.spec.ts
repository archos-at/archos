/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { PROCEDURE_IDS } from '@/lib/project-profile/intake-stages/project-basis'
import { PROFILE_PROCEDURE_IDS, procedureFromProfile, profileHasProcedure } from './profile-procedure'

const fact = (value: unknown) => ({ value })

describe('procedureFromProfile', () => {
  it('reads the procedure’s scoped facts (positive control)', () => {
    const facts = {
      'filed_on@p1': fact('2023-06-01'),
      'decided_on@p1': fact('pending'),
      'filed_on@p2': fact('2020-01-01'),
    }
    expect(procedureFromProfile(facts, 'p1')).toEqual({
      procedureType: null,
      filedOn: '2023-06-01',
      decidedOn: 'pending',
      worksStartedOn: null,
    })
  })

  it('reads no procedure type, because the intake asks for none and nothing else writes one', () => {
    expect(procedureFromProfile({ 'procedure_type@p1': fact('building_permit'), 'filed_on@p1': fact('2023-06-01') }, 'p1').procedureType).toBeNull()
  })

  it('reads a malformed value as unknown, never as a date', () => {
    const facts = { 'filed_on@p1': fact('01.06.2023'), 'decided_on@p1': fact(true) }
    expect(procedureFromProfile(facts, 'p1')).toMatchObject({ filedOn: null, decidedOn: null })
  })

  it('a date off the calendar is unknown for that fact alone, never for the whole procedure', () => {
    const facts = { 'filed_on@p1': fact('2023-06-01'), 'works_started_on@p1': fact('2023-02-30'), 'decided_on@p1': fact('2024-02-29') }
    expect(procedureFromProfile(facts, 'p1')).toMatchObject({ filedOn: '2023-06-01', decidedOn: '2024-02-29', worksStartedOn: null })
  })

  it('knows whether the profile names the procedure', () => {
    expect(profileHasProcedure({ 'filed_on@p1': fact('2023-06-01') }, 'p1')).toBe(true)
    expect(profileHasProcedure({ 'filed_on@p1': fact('2023-06-01') }, 'p2')).toBe(false)
  })

  it('names only a procedure the intake asks about, whatever an old profile holds', () => {
    expect(profileHasProcedure({ 'filed_on@p2': fact('2020-01-01') }, 'p2')).toBe(false)
  })
})

describe('the procedures setup asks about', () => {
  it('are the procedures the profile is read for, so a date setup records is a date the law is read on', () => {
    expect([...PROCEDURE_IDS]).toEqual([...PROFILE_PROCEDURE_IDS])
  })
})
