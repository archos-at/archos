import type { Locale } from '@/i18n/config'
import { normalizeProfilePatchOperation } from './legacy-names'
import type { ProjectPrimitiveValue, ProjectProfilePatchOperation } from './types'
import { flattenIntakeQuestions, isIntakeAnswerProvided } from './intake-conditions'
import { projectIntakeDefinitionV1 } from './intake-definition'
import { resolveWriteTarget } from './intake-profile'
import type { ProjectIntakeDefinition, ProjectIntakeQuestion } from './intake-types'
import { isProcedureDateValue, procedureDateOf, procedureDateQuestion } from './intake-stages/project-basis'

export function humanizeProfileKey(key: string): string {
  return key
    .split('@')[0]
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function labelForProfileKey(definition: ProjectIntakeDefinition, key: string): string {
  const procedureDate = procedureDateOf(key)
  if (procedureDate) {
    const question = procedureDateQuestion(procedureDate)
    return (definition.procedureDates?.find((worded) => worded.id === question.id) ?? question).label
  }
  const base = key.split('@')[0]
  for (const question of flattenIntakeQuestions(definition)) {
    const target = resolveWriteTarget(question.writesTo)
    if (target?.key === base) return question.label
  }
  return humanizeProfileKey(key)
}

export function validateProfilePatchVocabulary(patch: ProjectProfilePatchOperation[]): void {
  for (const operation of patch.map(normalizeProfilePatchOperation)) {
    if (operation.op === 'remove') continue
    const key = extractVocabKey(operation.path)
    if (!key) continue
    const procedureDate = procedureDateOf(key)
    if (procedureDate) {
      assertProcedureDate(procedureDate, unwrapPatchValue(operation.value))
      continue
    }
    const question = questionForKey(key)
    if (!question) continue
    assertVocabulary(question, unwrapPatchValue(operation.value))
  }
}

function extractVocabKey(path: string): string | null {
  const parts = path.split('/')
  const section = parts[1]
  if (section === 'facts' || section === 'assumptions' || section === 'goals') {
    if (parts.length === 3 && parts[2] && parts[2] !== '-') return decodeVocabSegment(parts[2])
    if (
      section !== 'goals' &&
      parts.length === 4 &&
      parts[3] === 'value' &&
      parts[2] &&
      parts[2] !== '-'
    ) {
      return decodeVocabSegment(parts[2])
    }
  }
  return null
}

function questionForKey(key: string): ProjectIntakeQuestion | undefined {
  const base = decodeVocabSegment(key).split('@')[0]
  return flattenIntakeQuestions(projectIntakeDefinitionV1).find(
    (question) => resolveWriteTarget(question.writesTo)?.key === base
  )
}

function assertProcedureDate(base: Parameters<typeof isProcedureDateValue>[0], value: unknown): void {
  if (isProcedureDateValue(base, value)) return
  const label = procedureDateQuestion(base).label
  throw new Error(`Invalid value for "${label}": ${JSON.stringify(value)} is not a calendar day (YYYY-MM-DD).`)
}

function unwrapPatchValue(value: unknown): unknown {
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && 'value' in value) {
    return (value as Record<string, unknown>).value
  }
  return value
}

function assertVocabulary(question: ProjectIntakeQuestion, value: unknown): void {
  const label = question.label
  const shown = JSON.stringify(value)
  switch (question.type) {
    case 'single_select': {
      if (
        typeof value !== 'string' ||
        !question.options?.some((option) => option.value === value)
      ) {
        throw new Error(`Invalid value for "${label}": ${shown} is not an allowed option.`)
      }
      return
    }
    case 'multi_select': {
      const allowed = new Set(question.options?.map((option) => option.value) ?? [])
      if (
        !Array.isArray(value) ||
        !value.every((item) => typeof item === 'string' && allowed.has(item))
      ) {
        throw new Error(
          `Invalid value for "${label}": ${shown} is not a subset of the allowed options.`
        )
      }
      return
    }
    case 'yes_no_open':
    case 'boolean': {
      if (typeof value !== 'boolean') {
        throw new Error(`Invalid value for "${label}": expected true or false, got ${shown}.`)
      }
      return
    }
    case 'number_tri':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error(`Invalid value for "${label}": expected a number, got ${shown}.`)
      }
      return
    }
    case 'text':
    case 'textarea': {
      if (typeof value !== 'string') {
        throw new Error(`Invalid value for "${label}": expected text, got ${shown}.`)
      }
      return
    }
    default:
      return
  }
}

function decodeVocabSegment(segment: string): string {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~')
}

export function formatIntakeAnswer(
  question: ProjectIntakeQuestion,
  answer: ProjectPrimitiveValue | undefined
): string {
  const locale = question.locale ?? 'de'
  if (
    question.type === 'boolean' ||
    (question.type === 'yes_no_open' && typeof answer === 'boolean')
  ) {
    return answer === undefined || answer === null ? '—' : YES_NO[locale][answer ? 'yes' : 'no']
  }
  if (!isIntakeAnswerProvided(answer)) return '—'

  const optionLabel = (value: string): string =>
    question.options?.find((option) => option.value === value)?.label ?? value

  if (question.type === 'multi_select' && Array.isArray(answer)) {
    return answer.map(optionLabel).join(', ')
  }
  if (
    (question.type === 'single_select' || question.type === 'yes_no_open') &&
    typeof answer === 'string'
  ) {
    return optionLabel(answer)
  }
  if (typeof answer === 'number') {
    const number = NUMBER[locale].format(answer)
    return question.unit ? `${number} ${question.unit}` : number
  }
  return String(answer)
}

const NUMBER: Readonly<Record<Locale, Intl.NumberFormat>> = {
  de: new Intl.NumberFormat('de-AT', { maximumFractionDigits: 2 }),
  en: new Intl.NumberFormat('en', { maximumFractionDigits: 2 }),
}

const YES_NO: Readonly<Record<Locale, { yes: string; no: string }>> = {
  de: { yes: 'Ja', no: 'Nein' },
  en: { yes: 'Yes', no: 'No' },
}
