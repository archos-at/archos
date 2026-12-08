import 'server-only'
import { BadRequestError } from '../api/errors'
import { withSystemReader } from '../db/tenant-context'
import { organizationsOfDocuments } from '../documents/repository/ingest-state'
import { filesChangedSchema, type FilesDocument } from '../files-contract.generated'
import { applyFilesStates } from './changes'
import { forwardLearned } from './learned-forward'

export interface HeardChanges {
  documents: number
  applied: number
}

interface Push {
  told: FilesDocument[]
  raw: unknown[]
}

function parsedPush(body: string): Push {
  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    throw new BadRequestError('Invalid JSON body')
  }
  const parsed = filesChangedSchema.safeParse(raw)
  if (!parsed.success) throw new BadRequestError('The body is not a Changed push of the file service')
  return { told: parsed.data.documents, raw: (raw as { documents: unknown[] }).documents }
}

function byOrganizationOf<T>(items: readonly T[], idOf: (index: number) => string, organizationOf: Map<string, string>): Map<string | null, T[]> {
  const grouped = new Map<string | null, T[]>()
  items.forEach((item, index) => {
    const organizationId = organizationOf.get(idOf(index)) ?? null
    grouped.set(organizationId, [...(grouped.get(organizationId) ?? []), item])
  })
  return grouped
}

export async function hearFilesChanges(body: string): Promise<HeardChanges> {
  const { told, raw } = parsedPush(body)
  const organizationOf = await organizationsOfDocuments(told.map((document) => document.id))
  let applied = 0
  for (const [organizationId, documents] of byOrganizationOf(told, (index) => told[index].id, organizationOf)) {
    if (!organizationId) continue
    const done = await withSystemReader(organizationId, 'ingestion', () => applyFilesStates(organizationId, documents, 'push'))
    applied += done.length
  }
  for (const [organizationId, documents] of byOrganizationOf(raw, (index) => told[index].id, organizationOf)) {
    await forwardLearned(JSON.stringify({ documents }), organizationId)
  }
  return { documents: told.length, applied }
}
