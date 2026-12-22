import type { Locale } from '@/i18n/config'
import { intakeQuestionWords, intakeStageWords } from '@/i18n/dictionaries/en/intake-questions'
import { projectIntakeDefinitionV1 } from './intake-definition'
import { PROCEDURE_DATE_QUESTIONS } from './intake-stages/project-basis'
import type { ProjectIntakeDefinition, ProjectIntakeQuestion, ProjectIntakeStage } from './intake-types'

export function questionIn(locale: Locale, question: ProjectIntakeQuestion): ProjectIntakeQuestion {
  const words = locale === 'en' ? intakeQuestionWords[question.id] : undefined
  if (!words) return question
  const { options: optionWords, ...texts } = words
  return {
    ...question,
    ...texts,
    locale,
    ...(question.options
      ? { options: question.options.map((option) => ({ ...option, label: optionWords?.[option.value] ?? option.label })) }
      : {}),
  }
}

function stageIn(locale: Locale, stage: ProjectIntakeStage): ProjectIntakeStage {
  const ask = (questions: ProjectIntakeQuestion[]) => questions.map((question) => questionIn(locale, question))
  return {
    ...stage,
    ...(locale === 'en' ? intakeStageWords[stage.id] : undefined),
    questions: ask(stage.questions),
    ...(stage.zoneCommon ? { zoneCommon: ask(stage.zoneCommon) } : {}),
    ...(stage.zoneDefinitions
      ? {
          zoneDefinitions: Object.fromEntries(
            Object.entries(stage.zoneDefinitions).map(([use, zone]) => [use, { questions: ask(zone.questions) }])
          ),
        }
      : {}),
  }
}

const englishDefinition: ProjectIntakeDefinition = {
  ...projectIntakeDefinitionV1,
  locale: 'en',
  procedureDates: PROCEDURE_DATE_QUESTIONS.map((question) => questionIn('en', question)),
  stages: projectIntakeDefinitionV1.stages.map((stage) => stageIn('en', stage)),
}

export const intakeDefinitionIn = (locale: Locale): ProjectIntakeDefinition =>
  locale === 'en' ? englishDefinition : projectIntakeDefinitionV1
