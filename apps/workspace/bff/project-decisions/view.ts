import { z } from 'zod'
import { DECISION_DOCUMENT_KINDS, DECISION_DOCUMENT_STATES, DECISION_STANDINGS } from './vocabulary'

export const linkedDecisionSchema = z.object({
  decisionId: z.string().nullable(),
  number: z.number().nullable(),
  statement: z.string().nullable(),
  confirmed: z.boolean(),
  holds: z.boolean().describe('Confirmed, and nothing confirmed takes its place.'),
})
export type LinkedDecision = z.infer<typeof linkedDecisionSchema>

export const decisionSourceSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  quote: z.string().nullable(),
  documentName: z.string().nullable(),
  documentId: z.string().nullable(),
  kind: z.enum(DECISION_DOCUMENT_KINDS).nullable(),
  state: z.enum(DECISION_DOCUMENT_STATES).nullable(),
  changedAt: z.string().nullable(),
  versionId: z.string().nullable(),
  addedByName: z.string().nullable(),
  addedAt: z.string(),
  mayTakeOff: z.boolean(),
})
export type DecisionSourceView = z.infer<typeof decisionSourceSchema>

export const decisionViewSchema = z.object({
  id: z.string(),
  number: z.number(),
  path: z.string(),
  statement: z.string(),
  question: z.string().nullable(),
  folder: z.string().nullable(),
  appliesTo: z.string().nullable(),
  standing: z.enum(DECISION_STANDINGS),
  decidedByUserId: z.string().nullable(),
  decidedByName: z.string().nullable(),
  decidedOn: z.string().nullable(),
  withoutProof: z.boolean(),
  reason: z.string().nullable(),
  askedUserId: z.string().nullable(),
  askedName: z.string().nullable(),
  confirmedByUserId: z.string().nullable(),
  confirmedByName: z.string().nullable().describe('Who stood behind it. On an `outdated` one: it held once and was ended; null there means that it was never confirmed.'),
  confirmedAt: z.string().nullable(),
  internal: z.boolean(),
  replaces: z.array(linkedDecisionSchema),
  replacedBy: z.array(linkedDecisionSchema),
  nowHolds: z.array(linkedDecisionSchema).describe('For one that something took the place of: what holds instead today, also where the one that replaced it was replaced since.'),
  beside: z.array(linkedDecisionSchema).describe('What holds beside it because a person said so, such as a rule and its exception. Both name each other. Only what holds.'),
  sources: z.array(decisionSourceSchema),
  revision: z.number(),
  createdByName: z.string().nullable(),
  byAgent: z.boolean(),
  createdAt: z.string(),
  questionByName: z.string().nullable(),
  questionAt: z.string().nullable(),
  readByNames: z.array(z.string()).nullable(),
  alongside: z.array(z.object({ decisionId: z.string(), number: z.number(), statement: z.string(), folder: z.string().nullable(), appliesTo: z.string().nullable() })),
  remindedAt: z.string().nullable(),
  returnedAt: z.string().nullable().describe('When the person asked said that they know nothing of it. It then waits for whoever wrote it down, until they remind that person again.'),
  promisedFor: z.string().nullable(),
  saidOver: z
    .object({ byName: z.string().nullable(), askedName: z.string().nullable(), at: z.string(), note: z.string().nullable() })
    .nullable()
    .describe('Somebody said that it is over, and `askedName` is asked. It goes on holding until that person ends it or says that it still holds.'),
  asksIfOver: z.string().nullable().describe('With `may.sayOver`: who is then asked, and reads it for as long as they are, also where it is internal.'),
  may: z.object({ remind: z.boolean(), answer: z.boolean(), unsure: z.boolean(), putRight: z.boolean(), takeBack: z.boolean(), outdate: z.boolean(), sayOver: z.boolean(), stillHolds: z.boolean(), withdraw: z.boolean(), correct: z.boolean(), sort: z.boolean(), decide: z.boolean(), replace: z.boolean(), attach: z.boolean() }),
  waitsForMe: z.boolean(),
})
export type DecisionView = z.infer<typeof decisionViewSchema>

export const namedDecisionSchema = decisionViewSchema.pick({
  id: true, number: true, statement: true, question: true, standing: true, folder: true, appliesTo: true, reason: true, decidedByName: true, decidedOn: true, withoutProof: true,
  internal: true, readByNames: true, createdByName: true, questionByName: true, askedName: true, replaces: true, beside: true, alongside: true, saidOver: true, asksIfOver: true, sources: true, revision: true,
})
export type NamedDecision = z.infer<typeof namedDecisionSchema>
