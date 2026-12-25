import type { Locale } from '@/i18n'
import { flattenIntakeQuestions } from '@/lib/project-profile/intake-conditions'
import { intakeDefinitionIn } from '@/lib/project-profile/intake-words'
import type { ProjectIntakeQuestion } from '@/lib/project-profile/intake-types'
import { formatIntakeAnswer, labelForProfileKey } from '@/lib/project-profile/intake-vocabulary'
import type { ProjectPrimitiveValue } from '@/lib/project-profile/types'
import { OIB_EDITIONS } from '@/lib/project-experience/vocabulary'
import type { Need } from '@/lib/project-intake/types'

const WRITTEN_KEY = /^\/(?:facts|goals)\/([^/]+)/

const questionsByKey = new Map<Locale, Map<string, ProjectIntakeQuestion>>()

function questionFor(baseKey: string, locale: Locale): ProjectIntakeQuestion | undefined {
  let questions = questionsByKey.get(locale)
  if (!questions) {
    questions = new Map()
    for (const question of flattenIntakeQuestions(intakeDefinitionIn(locale))) {
      const written = WRITTEN_KEY.exec(question.writesTo ?? '')?.[1]
      if (written && !questions.has(written)) questions.set(written, question)
    }
    questionsByKey.set(locale, questions)
  }
  return questions.get(baseKey)
}

export const baseKeyOf = (key: string): string => key.split('@')[0]

export function questionForKey(key: string, locale: Locale): ProjectIntakeQuestion | undefined {
  if (baseKeyOf(key) === 'oib_edition') return oibEditionQuestion(key, locale)
  const question = questionFor(baseKeyOf(key), locale)
  if (!question) return undefined
  const type = question.type === 'number_tri' ? 'number' : question.type === 'yes_no_open' ? 'boolean' : question.type
  return {
    id: key,
    locale,
    label: question.label,
    type,
    ...(question.unit ? { unit: question.unit } : {}),
    ...(question.placeholder ? { placeholder: question.placeholder } : {}),
    ...(question.options ? { options: question.options } : {}),
  }
}

function oibEditionQuestion(key: string, locale: Locale): ProjectIntakeQuestion {
  return {
    id: key,
    label: labelForProfileKey(intakeDefinitionIn(locale), key),
    type: 'single_select',
    options: OIB_EDITIONS.map((year) => ({ value: year, label: year })),
  }
}

export function displayValue(key: string, value: ProjectPrimitiveValue, locale: Locale): string {
  const baseKey = baseKeyOf(key)
  if (baseKey === 'building_class') return `GK ${String(value)}`
  const question = questionFor(baseKey, locale)
  return question ? formatIntakeAnswer(question, value) : String(value)
}

export const keyLabel = (key: string, locale: Locale): string => labelForProfileKey(intakeDefinitionIn(locale), key)

export function buildingNumber(buildingId: string): string {
  return /\d+/.exec(buildingId)?.[0] ?? buildingId
}

export function questionOfNeed(need: Need): ProjectIntakeQuestion {
  const type = need.type === 'number_tri' ? 'number' : need.type === 'yes_no_open' ? 'boolean' : need.type
  return {
    id: need.key,
    label: need.label,
    type,
    ...(need.why ? { why: need.why } : {}),
    ...(need.unit ? { unit: need.unit } : {}),
    ...(need.options ? { options: need.options.map((option) => ({ value: option.token, label: option.label })) } : {}),
  }
}
