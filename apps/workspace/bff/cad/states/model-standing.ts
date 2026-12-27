import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { filedStates } from '@/lib/bim/filed-state'
import type { BimModelStatus, BimNewerVersion, FiledState } from '@/lib/bim/types'
import { getDb } from '@/lib/db'
import { sqlList } from '@/lib/db/sql-list'
import { bimModels } from '@/lib/db/schema/bim'
import type { CadModel, CadState } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import { internalRead } from '@/lib/documents/document-reader'
import { modelSharingOn } from '@/lib/organizations/model-sharing'
import { resolvePeople } from '@/lib/sharing/directory'
import type { ModelAnswers, ModelCopyStanding, ModelCopying } from './state-wire'

export interface ModelRead {
  status: BimModelStatus
  newerVersion: BimNewerVersion | null
}

export interface StandingFacts {
  model: Pick<CadModel, 'pausedAt' | 'pausedBy' | 'copyingSince'>
  newest: Pick<CadState, 'createdAt' | 'createdBy'> | null
  officeCopies: boolean
  sentHere: boolean
  read: ModelRead | null
  filed: Omit<FiledState, 'version'> | null
}

function copyingOf({ model, officeCopies, sentHere }: StandingFacts, nameOf: (userId: string | null) => string | null): ModelCopying {
  if (!officeCopies) return { kind: 'office-off' }
  if (!sentHere) return { kind: 'not-sent' }
  if (model.pausedAt) return { kind: 'paused', since: model.pausedAt.toISOString(), by: nameOf(model.pausedBy) }
  return { kind: 'on', since: model.copyingSince.toISOString() }
}

function answersOf({ read, filed }: StandingFacts): ModelAnswers {
  if (read?.status !== 'ready' || !filed) return { kind: 'not-read' }
  if (read.newerVersion) return { kind: 'earlier', at: filed.at, by: filed.by, newer: read.newerVersion }
  return filed.copied ? { kind: 'newest' } : { kind: 'by-hand', at: filed.at, by: filed.by }
}

/** The one place the standing of a model's copy is worked out; every listing of models and of their files goes through it. */
export function standingOf(facts: StandingFacts, nameOf: (userId: string | null) => string | null): ModelCopyStanding {
  return {
    newest: facts.newest && { at: facts.newest.createdAt.toISOString(), by: nameOf(facts.newest.createdBy) },
    copying: copyingOf(facts, nameOf),
    answers: answersOf(facts),
  }
}

async function modelsRead(organizationId: string, documentIds: readonly string[]) {
  if (documentIds.length === 0) return new Map<string, ModelRead & { extractedAt: Date | null }>()
  const rows = await getDb()
    .select({ documentId: bimModels.documentId, status: bimModels.status, newerVersion: bimModels.newerVersion, extractedAt: bimModels.extractedAt })
    .from(bimModels)
    .where(and(eq(bimModels.organizationId, organizationId), inArray(bimModels.documentId, [...documentIds])))
  return new Map(rows.map(({ documentId, ...read }) => [documentId, read]))
}

async function modelsSentTo(models: readonly Pick<CadModel, 'id'>[]): Promise<Set<string>> {
  const ids = sqlList(models.map(({ id }) => id))
  const rows = await getDb().execute<{ id: string }>(sql`SELECT id FROM cad_models_sent(array[${ids}]::uuid[]) AS id`)
  return new Set([...rows].map(({ id }) => id))
}

export interface CopiedModel {
  model: CadModel
  newest: StandingFacts['newest']
  documentId: string | null
}

/** Adds to each model its standing. The caller has let the reader see the models and their files already. */
export async function withStandings<Entry extends CopiedModel>(
  organizationId: string,
  models: readonly Entry[]
): Promise<(Entry & { standing: ModelCopyStanding })[]> {
  if (models.length === 0) return []
  const documentIds = models.flatMap(({ documentId }) => documentId ?? [])
  const [officeCopies, read, sent] = await Promise.all([
    modelSharingOn(organizationId),
    withTenant({ organizationId }, () => modelsRead(organizationId, documentIds)),
    withTenant({ organizationId }, () => modelsSentTo(models.map(({ model }) => model))),
  ])
  const readable = [...read].flatMap(([documentId, { status, extractedAt, newerVersion }]) => (status === 'ready' ? [{ documentId, extractedAt, newerVersion }] : []))
  const [filed, people] = await Promise.all([
    filedStates(organizationId, internalRead('reloaded'), readable),
    resolvePeople(organizationId, [...new Set(models.flatMap(({ model, newest }) => [newest?.createdBy ?? [], model.pausedBy ?? []].flat()))]),
  ])
  const nameOf = (userId: string | null): string | null => people.get(userId ?? '')?.name ?? null
  return models.map((entry) => ({
    ...entry,
    standing: standingOf(
      {
        model: entry.model,
        newest: entry.newest,
        officeCopies,
        sentHere: sent.has(entry.model.id),
        read: entry.documentId ? (read.get(entry.documentId) ?? null) : null,
        filed: entry.documentId ? (filed.get(entry.documentId) ?? null) : null,
      },
      nameOf
    ),
  }))
}
