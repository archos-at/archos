import { z } from 'zod'
import { isMonth, isOrderedPeriod, monthSchema, type Month } from './month'

const monthField = z
  .string()
  .refine(isMonth, { message: 'Expected a month as YYYY-MM' })
  .transform((value) => value as Month)
  .nullable()

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length > 0 ? value : null))
    .nullable()

export const projectPeriodSchema = z.object({ startedOn: monthField }).strict()
export type ProjectPeriodInput = z.infer<typeof projectPeriodSchema>

export const projectPersonSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    function: optionalText(200),
    company: optionalText(200),
    startedOn: monthField,
    endedOn: monthField,
    userId: z.string().trim().min(1).max(200).nullable(),
  })
  .strict()
  .refine((person) => isOrderedPeriod(person.startedOn, person.endedOn), {
    message: 'The end lies before the start',
    path: ['endedOn'],
  })
export type ProjectPersonInput = z.infer<typeof projectPersonSchema>

const projectPersonViewSchema = z.object({
  id: z.string().nullable(),
  kind: z.enum(['member', 'former', 'added']),
  userId: z.string().nullable(),
  name: z.string(),
  function: z.string().nullable(),
  company: z.string().nullable(),
  startedOn: monthSchema.nullable(),
  endedOn: monthSchema.nullable(),
})
export type ProjectPersonView = z.infer<typeof projectPersonViewSchema>
export type ProjectPersonKind = ProjectPersonView['kind']

export const projectRecordViewSchema = z.object({
  address: z.string().nullable(),
  startedOn: monthSchema.nullable(),
  startedOnIsDefault: z.boolean(),
  endedOn: monthSchema.nullable(),
  people: z.array(projectPersonViewSchema),
  rosterKnown: z.boolean(),
  canEdit: z.boolean(),
  canErase: z.boolean(),
})
export type ProjectRecordView = z.infer<typeof projectRecordViewSchema>
