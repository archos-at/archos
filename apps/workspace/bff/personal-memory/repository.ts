import 'server-only'
import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { personalMemory, type NewPersonalMemoryItem, type PersonalMemoryItem } from '@/lib/db/schema/personal-memory'

export interface PersonalMemoryOwner {
  organizationId: string
  userId: string
}

export interface PersonalMemoryFilter {
  sourceConversationId?: string
  topic?: string | null
}

type NotePatch = Partial<Omit<NewPersonalMemoryItem, 'id' | 'organizationId' | 'userId'>>

export const PERSONAL_MEMORY_LIST_LIMIT = 200

function ownedBy(owner: PersonalMemoryOwner) {
  return and(eq(personalMemory.organizationId, owner.organizationId), eq(personalMemory.userId, owner.userId))
}

function filterConditions(filter: PersonalMemoryFilter): SQL[] {
  const conditions: SQL[] = []
  if (filter.sourceConversationId) {
    conditions.push(eq(personalMemory.sourceConversationId, filter.sourceConversationId))
  }
  if (filter.topic === null) conditions.push(isNull(personalMemory.topic))
  else if (filter.topic !== undefined) conditions.push(eq(personalMemory.topic, filter.topic))
  return conditions
}

export async function selectPersonalMemory(
  owner: PersonalMemoryOwner,
  limit: number = PERSONAL_MEMORY_LIST_LIMIT,
  offset: number = 0,
  filter: PersonalMemoryFilter = {}
): Promise<PersonalMemoryItem[]> {
  return getDb()
    .select()
    .from(personalMemory)
    .where(and(ownedBy(owner), ...filterConditions(filter)))
    .orderBy(desc(personalMemory.pinned), desc(personalMemory.updatedAt), desc(personalMemory.id))
    .limit(Math.min(limit, PERSONAL_MEMORY_LIST_LIMIT + 1))
    .offset(offset)
}

export async function findPersonalMemoryByContentKey(
  owner: PersonalMemoryOwner,
  contentKey: string
): Promise<PersonalMemoryItem | null> {
  const [row] = await getDb()
    .select()
    .from(personalMemory)
    .where(and(ownedBy(owner), eq(personalMemory.contentKey, contentKey)))
    .limit(1)
  return row ?? null
}

export async function insertPersonalMemory(values: NewPersonalMemoryItem): Promise<PersonalMemoryItem> {
  const [row] = await getDb().insert(personalMemory).values(values).returning()
  return row
}

export async function touchPersonalMemory(
  owner: PersonalMemoryOwner,
  id: string,
  topic: string | null,
  patch: Pick<NotePatch, 'provenanceType' | 'pinned'>
): Promise<PersonalMemoryItem | null> {
  const [row] = await getDb()
    .update(personalMemory)
    .set({
      ...patch,
      updatedAt: new Date(),
      ...(topic === null ? {} : { topic: sql<string>`coalesce(${personalMemory.topic}, ${topic})` }),
    })
    .where(and(eq(personalMemory.id, id), ownedBy(owner)))
    .returning()
  return row ?? null
}

export async function updatePersonalMemory(
  owner: PersonalMemoryOwner,
  id: string,
  patch: NotePatch
): Promise<PersonalMemoryItem | null> {
  const [row] = await getDb()
    .update(personalMemory)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(personalMemory.id, id), ownedBy(owner)))
    .returning()
  return row ?? null
}

export async function deletePersonalMemory(owner: PersonalMemoryOwner, id: string): Promise<boolean> {
  const deleted = await getDb()
    .delete(personalMemory)
    .where(and(eq(personalMemory.id, id), ownedBy(owner)))
    .returning({ id: personalMemory.id })
  return deleted.length > 0
}

export type NoteCorrection =
  | { outcome: 'missing' | 'curated'; item?: undefined }
  | { outcome: 'replaced'; item: PersonalMemoryItem }
  | { outcome: 'merged'; item: PersonalMemoryItem; removedId: string }

export async function correctPersonalMemory(
  owner: PersonalMemoryOwner,
  quotedKey: string,
  note: NotePatch & Pick<NewPersonalMemoryItem, 'contentKey' | 'provenanceType'>
): Promise<NoteCorrection> {
  return getDb().transaction(async (tx) => {
    const held = await tx
      .select()
      .from(personalMemory)
      .where(and(ownedBy(owner), inArray(personalMemory.contentKey, [quotedKey, note.contentKey])))
      .orderBy(personalMemory.id)
      .for('update')
    const quoted = held.find((row) => row.contentKey === quotedKey)
    if (!quoted) return { outcome: 'missing' }
    const curated = quoted.pinned || quoted.provenanceType === 'user'
    if (curated && note.provenanceType !== 'user') return { outcome: 'curated' }
    const said = held.find((row) => row.contentKey === note.contentKey && row.id !== quoted.id)
    if (said) await tx.delete(personalMemory).where(and(ownedBy(owner), eq(personalMemory.id, quoted.id)))
    const byPerson = note.provenanceType === 'user' ? { provenanceType: note.provenanceType } : {}
    const patch = said ? { pinned: said.pinned || quoted.pinned || note.pinned === true, ...byPerson } : note
    const [item] = await tx
      .update(personalMemory)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(ownedBy(owner), eq(personalMemory.id, (said ?? quoted).id)))
      .returning()
    return said ? { outcome: 'merged', item: item!, removedId: quoted.id } : { outcome: 'replaced', item: item! }
  })
}

export async function selectPersonalTopics(owner: PersonalMemoryOwner): Promise<{ topic: string | null }[]> {
  return getDb().select({ topic: personalMemory.topic }).from(personalMemory).where(ownedBy(owner))
}

export async function movePersonalTopic(
  owner: PersonalMemoryOwner,
  from: string | null,
  to: string | null
): Promise<number> {
  const moved = await getDb()
    .update(personalMemory)
    .set({ topic: to })
    .where(and(ownedBy(owner), sql`${personalMemory.topic} is not distinct from ${from}`))
    .returning({ id: personalMemory.id })
  return moved.length
}

export async function deletePersonalTopic(owner: PersonalMemoryOwner, topic: string): Promise<number> {
  const deleted = await getDb()
    .delete(personalMemory)
    .where(and(ownedBy(owner), eq(personalMemory.topic, topic)))
    .returning({ id: personalMemory.id })
  return deleted.length
}

export async function deleteAllPersonalMemory(owner: PersonalMemoryOwner): Promise<number> {
  const deleted = await getDb().delete(personalMemory).where(ownedBy(owner)).returning({ id: personalMemory.id })
  return deleted.length
}
