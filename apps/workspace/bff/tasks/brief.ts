import { z } from 'zod'

export const BRIEF_FORMATS = ['answer', 'excel', 'word', 'pdf', 'powerpoint'] as const
export type BriefFormat = (typeof BRIEF_FORMATS)[number]

export const BRIEF_SCOPES = ['project', 'me', 'office'] as const
export type BriefScope = (typeof BRIEF_SCOPES)[number]

export const MAX_BRIEF_LINES = 3
const MAX_LINE_CHARS = 200
const MAX_MISSING = 5
const MAX_COLUMNS = 12

const briefLineSchema = z
  .object({
    text: z.string().trim().min(1).max(MAX_LINE_CHARS),
    assumed: z.boolean().optional().describe('True when you assumed it and nobody said it.'),
  })
  .strict()

export const taskBriefSchema = z
  .object({
    output: z
      .object({
        format: z.enum(BRIEF_FORMATS).describe('`answer`: only a reply in the chat, no file.'),
        template: z.string().trim().min(1).max(MAX_LINE_CHARS).nullish().describe('The office template the file follows.'),
        structure: z.array(z.string().trim().min(1).max(60)).max(MAX_COLUMNS).default([]).describe('Columns or sections, in order.'),
      })
      .strict(),
    rules: z.array(briefLineSchema).max(MAX_BRIEF_LINES).default([]).describe('How to work.'),
    criteria: z.array(briefLineSchema).max(MAX_BRIEF_LINES).default([]).describe('What must hold for the result to be right.'),
    missing: z
      .array(z.string().trim().min(1).max(MAX_LINE_CHARS))
      .max(MAX_MISSING)
      .default([])
      .describe('Documents the work needs and the project does not have.'),
    approverUserId: z.string().trim().min(1).max(200).nullish().describe('Who approves the result before it is filed; the creator when absent.'),
    folder: z.string().trim().min(1).max(400).nullish().describe('Path of the existing project folder the approved result is filed in.'),
    scope: z
      .enum(BRIEF_SCOPES)
      .default('project')
      .describe('`me`: only the creator sees the task; `office`: also offered to every project as a template.'),
  })
  .strict()

/** What a person sets on the card of a proposed task, over what the agent wrote. */
export const taskChoicesSchema = z
  .object({
    start: z.boolean().optional(),
    approverUserId: z.string().trim().min(1).max(200).optional(),
    scope: z.enum(BRIEF_SCOPES).optional(),
  })
  .strict()
export type TaskChoices = z.infer<typeof taskChoicesSchema>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function withTaskChoices(body: unknown, { start, approverUserId, scope }: TaskChoices): unknown {
  if (!isRecord(body)) return body
  const onBrief = { ...(approverUserId ? { approverUserId } : {}), ...(scope ? { scope } : {}) }
  return {
    ...body,
    ...(start === undefined ? {} : { start }),
    ...(isRecord(body.brief) ? { brief: { ...body.brief, ...onBrief } } : {}),
  }
}

export type TaskBrief = z.infer<typeof taskBriefSchema>
export type TaskBriefInput = z.input<typeof taskBriefSchema>

export interface TaskBriefView extends TaskBrief {
  approverUserId: string
  approverName: string | null
}

export const filesAResult = (brief: TaskBrief | null | undefined): brief is TaskBrief =>
  brief != null && brief.output.format !== 'answer'

const EXTENSIONS: Readonly<Record<BriefFormat, readonly string[]>> = {
  answer: [],
  excel: ['xlsx'],
  word: ['docx'],
  pdf: ['pdf'],
  powerpoint: ['pptx'],
}

export function resultPaths(format: BriefFormat, paths: readonly string[]): string[] {
  return paths.filter((path) => EXTENSIONS[format].some((extension) => path.toLowerCase().endsWith(`.${extension}`)))
}

const FORMAT_WORDS: Readonly<Record<BriefFormat, string>> = {
  answer: 'eine Antwort im Chat, keine Datei',
  excel: 'eine Excel-Datei (.xlsx)',
  word: 'ein Word-Dokument (.docx)',
  pdf: 'eine PDF-Datei (.pdf)',
  powerpoint: 'eine PowerPoint-Datei (.pptx)',
}

const UNMET_CRITERION = 'Ein Kriterium ist nicht erfüllt:'

/** The paragraph a run opens with when its result misses a criterion, apart from the rest of the answer. */
export function splitUnmetCriterion(answer: string): { note: string | null; rest: string } {
  const text = answer.trimStart()
  if (!text.startsWith(UNMET_CRITERION)) return { note: null, rest: answer }
  const end = text.indexOf('\n\n')
  return end === -1 ? { note: text, rest: '' } : { note: text.slice(0, end), rest: text.slice(end + 2) }
}

export const TASK_BRIEF_HEADER = 'TASK_BRIEF v1'

const listed = (title: string, lines: TaskBrief['rules']): string[] =>
  lines.length === 0 ? [] : [`${title}:`, ...lines.map((line) => `- ${line.text}`)]

export function briefBlock(brief: TaskBrief | null | undefined): string {
  if (!brief) return ''
  const { format, template, structure } = brief.output
  return [
    `### ${TASK_BRIEF_HEADER}`,
    `Ergebnis: ${FORMAT_WORDS[format]}${template ? `, nach der Bürovorlage „${template}“` : ''}.`,
    ...(structure.length > 0 ? [`Aufbau: ${structure.join(', ')}.`] : []),
    ...listed('Regeln', brief.rules),
    ...listed('Das Ergebnis passt, wenn', brief.criteria),
    ...(brief.criteria.length > 0
      ? [`Prüfe jedes Kriterium, bevor du antwortest. Ist eines nicht erfüllt, liefere trotzdem und beginne die Antwort mit einem eigenen Absatz: „${UNMET_CRITERION} …“.`]
      : []),
    ...(format === 'answer'
      ? []
      : ['Erstelle die Datei als Entwurf in diesem Chat. Lege sie nicht im Projekt ab: Das geschieht erst, wenn eine Person sie freigibt.']),
    'Fehlt eine Angabe oder widersprechen sich Unterlagen, frage mit `ask_user` nach und warte. Nimm nichts an.',
  ].join('\n')
}
