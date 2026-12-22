import { describe, expect, it } from 'vitest'
import { flattenIntakeQuestions } from './intake-conditions'
import { projectIntakeDefinitionV1 } from './intake-definition'
import { PROCEDURE_DATE_QUESTIONS } from './intake-stages/project-basis'
import type { ProjectIntakeDefinition, ProjectIntakeQuestion } from './intake-types'
import { formatIntakeAnswer, labelForProfileKey } from './intake-vocabulary'
import { intakeDefinitionIn, questionIn } from './intake-words'
import { intakeQuestionWords } from '@/i18n/dictionaries/en/intake-questions'

const TEXTS = ['label', 'why', 'help', 'hint', 'group', 'placeholder'] as const

const questionsOf = (definition: ProjectIntakeDefinition): ProjectIntakeQuestion[] => [
  ...flattenIntakeQuestions(definition),
  ...(definition.locale === 'en' ? PROCEDURE_DATE_QUESTIONS.map((question) => questionIn('en', question)) : PROCEDURE_DATE_QUESTIONS),
]
const german = questionsOf(projectIntakeDefinitionV1)
const english = questionsOf(intakeDefinitionIn('en'))

describe('the setup questions in English', () => {
  it('covers every text and every option of every question, and nothing that is gone', () => {
    for (const question of german) {
      const words = intakeQuestionWords[question.id]
      expect(words, question.id).toBeDefined()
      for (const text of TEXTS) expect(Boolean(words![text]), `${question.id}.${text}`).toBe(Boolean(question[text]))
      expect(Object.keys(words!.options ?? {}).sort(), question.id).toEqual((question.options ?? []).map((option) => option.value).sort())
    }
    expect(Object.keys(intakeQuestionWords).sort()).toEqual(german.map((question) => question.id).sort())
  })

  it('names every stage', () => {
    const stages = intakeDefinitionIn('en').stages
    projectIntakeDefinitionV1.stages.forEach((stage, index) => expect(stages[index]!.title).not.toBe(stage.title))
  })

  it('changes words only: conditions, values and targets stay', () => {
    const rules = (question: ProjectIntakeQuestion) => ({
      ...question,
      locale: undefined,
      options: question.options?.map((option) => option.value),
      ...Object.fromEntries(TEXTS.map((text) => [text, undefined])),
    })
    expect(english.map(rules)).toEqual(german.map(rules))
  })

  it('leaves German readers the definition as it is', () => {
    expect(intakeDefinitionIn('de')).toBe(projectIntakeDefinitionV1)
  })

  it('writes answers and labels in the reader’s language', () => {
    const [uses, listed, area] = ['D0', 'CB3', 'B0_flaeche'].map((id) => english.find((question) => question.id === id)!)
    expect(formatIntakeAnswer(uses!, ['residential', 'office'])).toBe('Residential, Office / administration')
    expect(formatIntakeAnswer(listed!, true)).toBe('Yes')
    expect(formatIntakeAnswer(area!, 1234.5)).toBe('1,234.5 m²')
    expect(labelForProfileKey(intakeDefinitionIn('en'), 'filed_on@p1')).toBe('Submitted on')
    expect(labelForProfileKey(projectIntakeDefinitionV1, 'filed_on@p1')).toBe('Eingereicht am')
  })
})
