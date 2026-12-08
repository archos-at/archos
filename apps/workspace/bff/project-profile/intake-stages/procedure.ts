import { FOUND_IN } from '../intake-options'
import type { ProjectIntakeQuestion, ProjectIntakeStage } from '../intake-types'

export const PROCEDURE_STAGE: ProjectIntakeStage = {
  id: 'F',
  title: 'Verfahren & Sonderrecht',
  scope: 'project',
  description:
    'Behördenverfahren, Förderungen und Sonderthemen — im Zielsystem großteils vorbelegt, hier bestätigen.',
  questions: [
    {
      id: 'F1',
      label: 'Gewerbliche Betriebsanlage?',
      type: 'yes_no_open',
      why: 'Betriebsanlagen benötigen ein Genehmigungsverfahren nach der Gewerbeordnung, parallel zur Baubewilligung.',
      hint: 'Im echten System aus den Nutzungen vorbelegt.',
      writesTo: '/facts/commercial_facility/value',
    },
    {
      id: 'F2',
      label: 'UVP-Relevanz',
      type: 'info_placeholder',
      derives: 'uvp',
      hint: 'Das System prüft anhand Ihrer Angaben die Schwellenwerte des UVP-Gesetzes (Stellplätze gesamt, Verkaufsflächen, Städtebauvorhaben) und zeigt an, ob eine Umweltverträglichkeitsprüfung nötig sein könnte.',
    },
    {
      id: 'F3',
      label: 'Wasserrechtliche Bewilligung voraussichtlich nötig?',
      type: 'yes_no_open',
      hint: 'Vorbelegt aus Standortrisiken (B4) und Versickerung (E2).',
      writesTo: '/facts/water_rights/value',
    },
    {
      id: 'F4',
      label: 'Förderung oder Zertifizierung angestrebt?',
      type: 'multi_select',
      optional: true,
      why: 'Förderungen und Zertifizierungen bringen oft eigene, teils strengere Anforderungen mit.',
      options: [
        { value: 'housing_subsidy', label: 'Wohnbauförderung des Landes' },
        { value: 'refurbishment_subsidy', label: 'Sanierungsförderung' },
        { value: 'klimaaktiv', label: 'klimaaktiv' },
        { value: 'oegni_dgnb', label: 'ÖGNI / DGNB' },
        { value: 'leed_breeam', label: 'LEED / BREEAM' },
        { value: 'none', label: 'keine' },
        { value: 'open', label: 'noch offen' },
      ],
      writesTo: '/facts/funding/value',
    },
    {
      id: 'F5',
      label: 'Schad- und Störstofferkundung / Rückbaukonzept relevant?',
      type: 'yes_no_open',
      why: 'Beim Abbruch sind Schadstoffe und Verwertung gesondert zu betrachten.',
      conditions: [{ param: 'A5', op: 'includes_any', value: ['demolition'] }],
      writesTo: '/facts/demolition_concept/value',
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
