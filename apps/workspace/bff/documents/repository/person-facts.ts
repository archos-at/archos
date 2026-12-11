import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { documents } from '@/lib/db/schema/documents'
import { FILING_CHOICE_METADATA_KEY, REVISION_CHOSEN_AT_KEY, REVISION_LINK_FAILED_KEY } from '../filing-choice-key'
import { personFactKey, personFactKeys } from '../person-facts'

const metadata = sql`coalesce(${documents.metadata}, '{}'::jsonb)`

export const keptPersonFacts = sql`jsonb_strip_nulls(jsonb_build_object(${sql.join(
  personFactKeys.map((key) => sql`${key}::text, ${metadata} -> ${key}::text`),
  sql`, `,
)}))`

async function setMetadata(organizationId: string, documentId: string, next: ReturnType<typeof sql>): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb()
      .update(documents)
      .set({ metadata: next })
      .where(and(eq(documents.id, documentId), eq(documents.organizationId, organizationId))),
  )
}

export async function setPersonTags(organizationId: string, documentId: string, tags: string[], topics?: string[]): Promise<void> {
  const set: Record<string, string[]> = { [personFactKey.tags]: tags }
  if (topics !== undefined) set[personFactKey.topics] = topics
  await setMetadata(organizationId, documentId, sql`${metadata} || ${JSON.stringify(set)}::text::jsonb`)
}

export async function setSupersededBy(organizationId: string, olderId: string, newerId: string | null): Promise<void> {
  const next =
    newerId === null
      ? sql`${metadata} - ${personFactKey.supersededBy}::text`
      : sql`${metadata} || ${JSON.stringify({ [personFactKey.supersededBy]: newerId })}::text::jsonb`
  await setMetadata(organizationId, olderId, next)
}

export async function releaseSupersededBy(organizationId: string, newerId: string): Promise<string[]> {
  const released = await withTenant({ organizationId }, () =>
    getDb()
      .update(documents)
      .set({ metadata: sql`${metadata} - ${personFactKey.supersededBy}::text` })
      .where(and(eq(documents.organizationId, organizationId), sql`${metadata} ->> ${personFactKey.supersededBy}::text = ${newerId}`))
      .returning({ id: documents.id }),
  )
  return released.map(({ id }) => id)
}

const choicePath = (key: string): string => `{${FILING_CHOICE_METADATA_KEY},${key}}`

export async function forgetChosenRevision(organizationId: string, documentId: string): Promise<void> {
  await setMetadata(
    organizationId,
    documentId,
    sql`${metadata} #- ${choicePath('revisionOfId')}::text[] #- ${choicePath(REVISION_CHOSEN_AT_KEY)}::text[] #- ${choicePath(REVISION_LINK_FAILED_KEY)}::text[]`,
  )
}

export async function markChosenRevisionUnlinked(organizationId: string, documentId: string): Promise<void> {
  const at = JSON.stringify(new Date().toISOString())
  await setMetadata(organizationId, documentId, sql`jsonb_set(${metadata}, ${choicePath(REVISION_LINK_FAILED_KEY)}::text[], ${at}::jsonb, true)`)
}
