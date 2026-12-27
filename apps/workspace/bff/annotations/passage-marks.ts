import 'server-only'
import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { bestEffortInBackground } from '@/lib/best-effort'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { withTenant } from '@/lib/db/tenant-context'
import { publishToDocumentRoom } from '@/lib/realtime/document-channel'
import { lettersOf } from './find-passage'
import { wordsOfMarkdown } from './document-words'
import { passageFollower } from './moved-passage'
import { NOBODY } from './nobodys-doing'
import { passageOfRow, type Passage } from './passage-wire'

interface PageOfOffice {
  organizationId: string
  documentId: string
}

interface Followed {
  id: string
  was: string
  passage: Passage
}

const passageMarksOf = ({ organizationId, documentId }: PageOfOffice) =>
  and(
    eq(documentAnnotations.organizationId, organizationId),
    eq(documentAnnotations.documentId, documentId),
    eq(documentAnnotations.anchor, 'passage')
  )

function announceMoved(documentId: string, annotationIds: string[]): void {
  if (annotationIds.length === 0) return
  bestEffortInBackground(`telling the readers of ${documentId} that its marks moved`, () =>
    publishToDocumentRoom(documentId, { kind: 'annotations.changed', annotationIds, change: 'updated', actor: { ...NOBODY } })
  )
}

export async function keepPassageMarksCurrent(
  { from, to, ...page }: PageOfOffice & { from: string | null; to: string },
  executor: DbExecutor = getDb()
): Promise<string[]> {
  const moved = await withTenant({ organizationId: page.organizationId }, () =>
    executor
      .update(documentAnnotations)
      .set({ versionId: to, carryBefore: null, carryPlace: sql`CASE WHEN ${documentAnnotations.carryBefore} IS NULL THEN ${documentAnnotations.carryPlace} END` })
      .where(and(passageMarksOf(page), or(isNull(documentAnnotations.versionId), from === null ? undefined : eq(documentAnnotations.versionId, from))))
      .returning({ id: documentAnnotations.id })
  )
  const ids = moved.map(({ id }) => id)
  announceMoved(page.documentId, ids)
  return ids
}

async function keepFollowed(page: PageOfOffice, followed: readonly Followed[]): Promise<void> {
  const rows = followed.map(
    ({ id, was, passage }) => sql`(${id}::uuid, ${was}::text, ${passage.exact}::text, ${passage.prefix || null}::text, ${passage.suffix || null}::text)`
  )
  await withTenant({ organizationId: page.organizationId }, () =>
    getDb()
      .update(documentAnnotations)
      .set({ passageExact: sql`followed.exact`, passagePrefix: sql`followed.prefix`, passageSuffix: sql`followed.suffix` })
      .from(sql`(VALUES ${sql.join(rows, sql`, `)}) AS followed (id, was, exact, prefix, suffix)`)
      .where(and(passageMarksOf(page), sql`${documentAnnotations.id} = followed.id`, sql`${documentAnnotations.passageExact} = followed.was`))
  )
}

const readsAlike = (one: Passage, other: Passage): boolean =>
  one.exact === other.exact && lettersOf(one.prefix) === lettersOf(other.prefix) && lettersOf(one.suffix) === lettersOf(other.suffix)

export type FollowPassages = (after: string) => Promise<void>

const NOTHING_TO_FOLLOW: FollowPassages = async () => undefined

export async function followPassages({ before, ...page }: PageOfOffice & { before: () => Promise<string> }): Promise<FollowPassages> {
  const marks = await withTenant({ organizationId: page.organizationId }, () =>
    getDb()
      .select({
        id: documentAnnotations.id,
        passageExact: documentAnnotations.passageExact,
        passagePrefix: documentAnnotations.passagePrefix,
        passageSuffix: documentAnnotations.passageSuffix,
      })
      .from(documentAnnotations)
      .where(passageMarksOf(page))
  )
  if (marks.length === 0) return NOTHING_TO_FOLLOW
  const wordsBefore = wordsOfMarkdown(await before())

  return async (after) => {
    const follow = passageFollower(wordsBefore, wordsOfMarkdown(after))
    const followed = marks.flatMap((mark): Followed[] => {
      const was = passageOfRow(mark)
      const passage = was && follow(was)
      return was && passage && !readsAlike(was, passage) ? [{ id: mark.id, was: was.exact, passage }] : []
    })
    if (followed.length === 0) return
    await keepFollowed(page, followed)
    announceMoved(
      page.documentId,
      followed.filter(({ was, passage }) => passage.exact !== was).map(({ id }) => id)
    )
  }
}
