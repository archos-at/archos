/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { findIntakeQuestion } from './intake-conditions'
import { formatIntakeAnswer, validateProfilePatchVocabulary } from './intake-vocabulary'
import type { ProjectProfilePatchOperation } from './types'
import { definition } from './intake-definition.fixtures'

describe('formatIntakeAnswer', () => {

  it('appends the unit for a number_tri answer', () => {
    const c4 = findIntakeQuestion(definition, 'C5')!
    expect(formatIntakeAnswer(c4, 9)).toBe('9 m')
  })
})

describe('validateProfilePatchVocabulary', () => {
  const validate = (op: ProjectProfilePatchOperation['op'], path: string, value?: unknown) =>
    validateProfilePatchVocabulary([{ op, path, value }])

  it('accepts an allowed single-select value', () => {
    expect(() => validate('add', '/facts/building_type', 'building')).not.toThrow()
  })

  it('rejects a single-select value outside the options', () => {
    expect(() => validate('add', '/facts/building_type', 'nope')).toThrow(/Bauwerkstyp/)
  })

  it('rejects a federal state outside the vocabulary', () => {
    expect(() => validate('add', '/facts/federal_state', 'bayern')).toThrow(/Bundesland/)
    expect(() => validate('add', '/facts/federal_state', 'vienna')).not.toThrow()
    expect(() => validate('add', '/facts/federal_state', 'outside_austria')).not.toThrow()
  })

  it('rejects a non-boolean for a yes_no_open fact', () => {
    expect(() => validate('add', '/facts/heritage_protection', 'yes')).toThrow(/Denkmalschutz/)
  })

  it('resolves a scoped key by its base', () => {
    expect(() => validate('add', '/facts/storeys_above_ground@bldg1', 3)).not.toThrow()
    expect(() => validate('add', '/facts/building_type@bldg1', 'nope')).toThrow(/Bauwerkstyp/)
  })

  it('takes a procedure date as a calendar day, or the word its event has, and nothing else (ADR-0171)', () => {
    expect(() => validate('add', '/facts/filed_on@p1', '2024-11-14')).not.toThrow()
    expect(() => validate('add', '/assumptions/filed_on@p1', { value: '2024-02-29' })).not.toThrow()
    expect(() => validate('add', '/facts/decided_on@p1', 'pending')).not.toThrow()
    expect(() => validate('add', '/facts/works_started_on@p1', 'not_started')).not.toThrow()
    expect(() => validate('add', '/facts/filed_on@p1', 'pending')).toThrow(/Eingereicht am/)
    expect(() => validate('add', '/facts/filed_on@p1', '14.11.2024')).toThrow(/calendar day/)
    expect(() => validate('add', '/facts/decided_on@p1', '2023-02-30')).toThrow(/Bescheid vom/)
  })

  it('lets unknown keys through — the model may record novel facts', () => {
    expect(() => validate('add', '/facts/some_novel_fact', 'anything')).not.toThrow()
  })

  it('validates a shaped { value } op the same as a bare value', () => {
    expect(() =>
      validate('add', '/facts/building_type', {
        value: 'nope',
        confidence: 'confirmed',
        source: 'user_confirmed',
        updatedAt: '2026-07-08T00:00:00.000Z',
      })
    ).toThrow(/Bauwerkstyp/)
  })

  it('validates the deep /facts/<key>/value path form', () => {
    expect(() => validate('add', '/facts/building_type/value', 'nope')).toThrow(/Bauwerkstyp/)
  })

  it('always passes remove operations', () => {
    expect(() => validate('remove', '/facts/building_type')).not.toThrow()
  })

  it('rejects a multi-select value outside the options', () => {
    expect(() => validate('add', '/facts/work_type', ['new_build', 'nope'])).toThrow(
      /Art des Vorhabens/
    )
  })
})
