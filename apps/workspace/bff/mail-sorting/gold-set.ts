import { z } from 'zod'

export const GOLD_SET_FORMAT = 'archos.mail-sorting-gold/1'

const key = z.string().regex(/^[a-z0-9][a-z0-9-]*$/u, 'a key is lower-case letters, digits and hyphens')
const instant = z.iso.datetime({ offset: true })
const address = z.string().trim().toLowerCase().pipe(z.email())

const goldParty = z.object({
  key,
  name: z.string().min(1),
  role: z.string().min(1),
})

const goldTopic = z.object({
  key,
  name: z.string().min(1),
  definition: z.string().min(1),
  tags: z.array(z.string().min(1)).default([]),
})

const goldMail = z.object({
  id: z.string().min(1),
  sentAt: instant,
  receivedAt: instant.optional(),
  from: address,
  to: z.array(address).default([]),
  cc: z.array(address).default([]),
  subject: z.string(),
  messageId: z.string().min(1),
  inReplyTo: z.array(z.string().min(1)).default([]),
  references: z.array(z.string().min(1)).default([]),
  attachments: z.array(z.string().min(1)).default([]),
  text: z.string().default(''),
  gold: z.object({
    party: key,
    topics: z.array(key).min(1),
  }),
})

const goldSetShape = z.object({
  format: z.literal(GOLD_SET_FORMAT),
  project: z.string().min(1),
  synthetic: z.boolean(),
  officeDomains: z.array(z.string().min(1)).min(1),
  labelledBy: z.string().min(1),
  parties: z.array(goldParty).min(1),
  topics: z.array(goldTopic).min(1),
  mails: z.array(goldMail).min(1),
})

export type GoldParty = z.infer<typeof goldParty>
export type GoldTopic = z.infer<typeof goldTopic>
export type GoldMail = z.infer<typeof goldMail>
export type GoldSet = z.infer<typeof goldSetShape>

export class GoldSetError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`The gold set does not hold: ${problems.join('; ')}`)
    this.name = 'GoldSetError'
  }
}

export function parseGoldSet(raw: unknown): GoldSet {
  const parsed = goldSetShape.safeParse(raw)
  if (!parsed.success) {
    throw new GoldSetError(parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`))
  }
  const problems = crossReferenceProblems(parsed.data)
  if (problems.length > 0) throw new GoldSetError(problems)
  return parsed.data
}

function crossReferenceProblems(set: GoldSet): string[] {
  const problems: string[] = []
  const parties = new Set(set.parties.map((party) => party.key))
  const topics = new Set(set.topics.map((topic) => topic.key))
  problems.push(...duplicates(set.parties.map((party) => party.key)).map((dupe) => `party ${dupe} is listed twice`))
  problems.push(...duplicates(set.topics.map((topic) => topic.key)).map((dupe) => `topic ${dupe} is listed twice`))
  problems.push(...duplicates(set.mails.map((mail) => mail.id)).map((dupe) => `mail ${dupe} is listed twice`))
  problems.push(...duplicates(set.mails.map((mail) => mail.messageId)).map((dupe) => `message id ${dupe} is used twice`))
  for (const mail of set.mails) {
    if (!parties.has(mail.gold.party)) problems.push(`mail ${mail.id} names the unknown party ${mail.gold.party}`)
    for (const topic of mail.gold.topics) {
      if (!topics.has(topic)) problems.push(`mail ${mail.id} names the unknown topic ${topic}`)
    }
  }
  return problems
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const twice = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) twice.add(value)
    seen.add(value)
  }
  return [...twice]
}
