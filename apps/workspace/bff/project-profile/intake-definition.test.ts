/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { evaluateIntakeCondition, findIntakeQuestion, flattenIntakeQuestions } from './intake-conditions'
import { answersFromProfile, buildIntakeProfile } from './intake-profile'
import { definition } from './intake-definition.fixtures'
import type { Answers } from './intake-definition.fixtures'

describe('projectIntakeDefinitionV1 shape', () => {
  it('reveals the abbruch-only question F5 only when Abbruch is selected', () => {
    const f5 = findIntakeQuestion(definition, 'F5')!
    expect(evaluateIntakeCondition(f5, { A5: ['new_build'] })).toBe(false)
    expect(evaluateIntakeCondition(f5, { A5: ['new_build', 'demolition'] })).toBe(true)
  })
})

describe('where a value is found, and what it feeds', () => {
  const questions = flattenIntakeQuestions(definition)
  const byId = (id: string) => {
    const question = findIntakeQuestion(definition, id)
    if (!question) throw new Error(`no question ${id}`)
    return question
  }

  it('names the documents of every core question in modules A to F that writes a key', () => {
    const coreWriters = definition.stages
      .filter((stage) => 'ABCDEF'.includes(stage.id))
      .flatMap((stage) => stage.questions)
      .filter((question) => question.core && question.writesTo)
    expect(coreWriters.length).toBeGreaterThan(10)
    for (const question of coreWriters) {
      expect(question.foundIn?.length, question.id).toBeGreaterThan(0)
    }
  })

  it('marks exactly the inputs of the building class as feeding it', () => {
    const feeding = questions
      .filter((question) => question.feeds === 'building_class')
      .map((question) => question.id)
    expect(feeding.sort()).toEqual(['C1', 'C3', 'C5', 'C6', 'C7', 'C8', 'C9', 'C9_zugang', 'D0'])
  })

  it('asks about access on three sides only for a freistehendes building, after the Gebäudestellung', () => {
    const ids = definition.stages
      .find((stage) => stage.id === 'C')!
      .questions.map((question) => question.id)
    expect(ids.indexOf('C9_zugang')).toBe(ids.indexOf('C9') + 1)
    const question = byId('C9_zugang')
    expect(question).toMatchObject({
      type: 'yes_no_open',
      writesTo: '/facts/access_three_sides/value',
    })

    const asked = (stellung: string) =>
      evaluateIntakeCondition(question, { 'C1@bldg1': 'building', 'C9@bldg1': stellung }, 'bldg1')
    expect(asked('freestanding')).toBe(true)
    expect(asked('attached')).toBe(false)
    expect(
      evaluateIntakeCondition(question, { 'C1@bldg1': 'small', 'C9@bldg1': 'freestanding' }, 'bldg1')
    ).toBe(false)
  })

  it('stores the access answer as a boolean fact and reads it back', () => {
    const answers: Answers = {
      'C1@bldg1': 'building',
      'C9@bldg1': 'freestanding',
      'C9_zugang@bldg1': 'yes',
    }
    const profile = buildIntakeProfile(answers, definition, {
      buildings: [{ id: 'bldg1', name: 'Haus' }],
    })
    expect(profile.facts['access_three_sides@bldg1']?.value).toBe(true)
    expect(answersFromProfile(profile, definition).answers['C9_zugang@bldg1']).toBe('yes')
  })
})

describe('document role questions', () => {
  it('each name the role their field binds', () => {
    const questions = projectIntakeDefinitionV1.stages.flatMap((stage) => stage.questions)
    const roleQuestions = questions.filter((question) => question.type === 'document_role')
    expect(roleQuestions.length).toBeGreaterThan(0)
    expect(roleQuestions.filter((question) => !question.role)).toEqual([])
  })
})
