import austria from '@/lib/base-knowledge/rulesets/seeds/at-setup-fact-definitions.json'
import { FOUND_IN } from '../intake-options'
import type { ProjectIntakeOption, ProjectIntakeQuestion, ProjectIntakeStage } from '../intake-types'

const COUNTRY_OPTIONS: ProjectIntakeOption[] = [
  { value: 'at', label: 'Österreich (AT)' },
  { value: 'de', label: 'Deutschland (DE)' },
  { value: 'ch', label: 'Schweiz (CH)' },
  { value: 'other', label: 'Anderes Land' },
]

const AUSTRIA = (() => {
  const subdivisions = austria.body.payload.subdivisions
  const options: ProjectIntakeOption[] = subdivisions.options.map((option) => ({ value: option.token, label: option.label }))
  options.push({ value: subdivisions.outside.token, label: subdivisions.outside.label })
  return { label: subdivisions.label, options, country: austria.territoryIds[0].toLowerCase() }
})()

export const SITE_SUBDIVISIONS = {
  country: AUSTRIA.country,
  label: AUSTRIA.label,
  options: austria.body.payload.subdivisions.options.map(({ token, label, territoryId }) => ({ token, label, territoryId })),
  outside: austria.body.payload.subdivisions.outside.token,
} as const

export const PROJECT_BASIS_STAGE: ProjectIntakeStage = {
  id: 'A',
  title: 'Projektbasis',
  scope: 'project',
  description: 'Stammdaten, Standort und Art des Vorhabens.',
  questions: [
    {
      id: 'A1',
      core: true,
      label: 'Projektname',
      type: 'text',
      required: true,
      placeholder: 'z. B. WHA Quellenstraße',
      writesTo: '/facts/project_name/value',
      foundIn: [FOUND_IN.titleBlock, FOUND_IN.buildingDescription, FOUND_IN.permit],
    },
    {
      id: 'A2_adr',
      core: true,
      label: 'Adresse / Gemeinde',
      type: 'text',
      format: 'address',
      required: true,
      placeholder: 'Straße, PLZ Ort',
      why: 'Aus der Gemeinde folgen örtliche Vorschriften wie Fernwärme-Anschlussgebiete oder Schutzzonen.',
      writesTo: '/facts/site_address/value',
      foundIn: [FOUND_IN.titleBlock, FOUND_IN.submissionSiteLayout, FOUND_IN.landRegister, FOUND_IN.permit],
    },
    {
      id: 'A2_country',
      core: true,
      label: 'Land',
      type: 'single_select',
      required: true,
      help: 'In welchem Land befindet sich das Bauvorhaben?',
      why: 'Über den Standort stellt das System zusammen, welche Rechtstexte und Richtlinien für dieses Projekt gelten. Für Deutschland werden Fragebogen und Regelwerks-Layer noch angepasst.',
      options: COUNTRY_OPTIONS,
      writesTo: '/facts/country/value',
      foundIn: [FOUND_IN.titleBlock, FOUND_IN.buildingDescription],
    },
    {
      id: 'A2_land',
      core: true,
      label: AUSTRIA.label,
      type: 'single_select',
      required: true,
      conditions: [
        {
          param: 'A2_country',
          op: 'excludes_any',
          value: COUNTRY_OPTIONS.map((option) => option.value).filter((value) => value !== AUSTRIA.country),
        },
      ],
      why: 'Bestimmt, welche landesspezifischen Rechtstexte für den Standort herangezogen werden.',
      options: AUSTRIA.options,
      writesTo: '/facts/federal_state/value',
      foundIn: [FOUND_IN.titleBlock, FOUND_IN.permit, FOUND_IN.buildingDescription],
    },
    {
      id: 'site_details',
      label: 'Land & Region',
      help: 'Land und Region/Stadt, z. B. „Bayern, Deutschland" — für die Einordnung des anwendbaren Rechts.',
      type: 'text',
      conditions: [{ param: 'A2_country', op: 'includes_any', value: ['de', 'ch', 'other'] }],
      writesTo: '/facts/site_details/value',
    },
    {
      id: 'A4',
      core: true,
      label: 'Aktuelle Projektphase',
      type: 'single_select',
      why: 'Steuert die Erwartung an die Antwortgüte und das Phasen-Nudging: in frühen Phasen werden Schätzwerte aktiv angeboten, vor der Einreichung an offene Schätzungen erinnert.',
      options: [
        { value: 'basic_evaluation', label: 'Grundlagenermittlung' },
        { value: 'preliminary_design', label: 'Vorentwurf' },
        { value: 'design', label: 'Entwurf' },
        { value: 'submission_planning', label: 'Einreichplanung' },
        { value: 'execution_planning', label: 'Ausführungsplanung' },
        { value: 'tendering', label: 'Ausschreibung & Vergabe' },
        { value: 'construction', label: 'Ausführung' },
        { value: 'completion_handover', label: 'Fertigstellung & Übergabe' },
        { value: 'existing_operation', label: 'Bestand & Betrieb' },
      ],
      writesTo: '/facts/project_phase/value',
      foundIn: [FOUND_IN.titleBlock, FOUND_IN.buildingDescription, FOUND_IN.permit],
    },
    {
      id: 'A5',
      core: true,
      label: 'Art des Vorhabens (Projekt gesamt)',
      type: 'multi_select',
      required: true,
      why: 'Steuert, welche Fragen und Themen für dieses Projekt überhaupt relevant sind.',
      options: [
        { value: 'new_build', label: 'Neubau' },
        { value: 'extension', label: 'Zubau' },
        { value: 'conversion', label: 'Umbau' },
        { value: 'refurbishment', label: 'Sanierung' },
        { value: 'change_of_use', label: 'Nutzungsänderung' },
        { value: 'demolition', label: 'Abbruch' },
        { value: 'external_works', label: 'Außenanlagen' },
      ],
      writesTo: '/facts/work_type/value',
      foundIn: [FOUND_IN.buildingDescription, FOUND_IN.permit, FOUND_IN.titleBlock],
    },
  ],
}

export const PROCEDURE_DATE_KEYS = ['filed_on', 'decided_on', 'works_started_on'] as const
export type ProcedureDateKey = (typeof PROCEDURE_DATE_KEYS)[number]

export const PROCEDURE_DATE_WORDS: Readonly<Record<ProcedureDateKey, string | null>> = {
  filed_on: null,
  decided_on: 'pending',
  works_started_on: 'not_started',
}

const DATE_FORMAT = 'Ein Kalendertag als JJJJ-MM-TT.'

export const PROCEDURE_DATE_QUESTIONS: readonly ProjectIntakeQuestion[] = [
  {
    id: 'P_filed_on',
    label: 'Eingereicht am',
    type: 'text',
    why: `Der Tag der Einreichung ist der Stichtag: es gilt das Recht, das an diesem Tag in Kraft war. ${DATE_FORMAT}`,
    writesTo: '/facts/filed_on/value',
    foundIn: [FOUND_IN.permit, FOUND_IN.titleBlock],
  },
  {
    id: 'P_decided_on',
    label: 'Bescheid vom',
    type: 'text',
    why: `Das Datum des Baubescheids. „pending“, solange die Behörde nicht entschieden hat. ${DATE_FORMAT}`,
    writesTo: '/facts/decided_on/value',
    foundIn: [FOUND_IN.permit],
  },
  {
    id: 'P_works_started_on',
    label: 'Baubeginn',
    type: 'text',
    why: `Der Tag, an dem die Bauarbeiten begonnen haben. „not_started“, solange nicht gebaut wird. ${DATE_FORMAT}`,
    writesTo: '/facts/works_started_on/value',
    foundIn: [FOUND_IN.permit],
  },
]

export const PROCEDURE_IDS: readonly string[] = ['p1']

export const procedureDateKey = (key: ProcedureDateKey, procedureId: string = 'p1'): string => `${key}@${procedureId}`

const isProcedureDateBase = (base: string): base is ProcedureDateKey => (PROCEDURE_DATE_KEYS as readonly string[]).includes(base)

export function procedureDateOf(key: string): ProcedureDateKey | null {
  const [base, procedureId, ...rest] = key.split('@')
  if (rest.length > 0 || !procedureId || !PROCEDURE_IDS.includes(procedureId)) return null
  return isProcedureDateBase(base) ? base : null
}

export const procedureDateQuestion = (base: ProcedureDateKey): ProjectIntakeQuestion =>
  PROCEDURE_DATE_QUESTIONS.find((question) => question.writesTo === `/facts/${base}/value`) as ProjectIntakeQuestion

const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DAY.test(value)) return false
  const day = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value
}

export function isProcedureDateValue(base: ProcedureDateKey, value: unknown): boolean {
  return isCalendarDay(value) || (PROCEDURE_DATE_WORDS[base] !== null && value === PROCEDURE_DATE_WORDS[base])
}
