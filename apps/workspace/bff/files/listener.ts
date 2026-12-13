import 'server-only'
import { BadRequestError } from '../api/errors'
import { withSystemReader } from '../db/tenant-context'
import { organizationsOfDocuments } from '../documents/repository/ingest-state'
import { filesDocumentSchema } from '../files-contract/zod.generated'
import type { FilesDocument } from '../files-contract/types.generated'
import { applyEachFilesState } from './changes'

export interface HeardChanges {
  documents: number
  applied: number
  refused: string[]
}

interface Push {
  told: FilesDocument[]
  unreadable: string[]
}

function parsedPush(body: string): Push {
  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    throw new BadRequestError('Invalid JSON body')
  }
  const documents = (raw as { documents?: unknown } | null)?.documents
  if (!Array.isArray(documents)) throw new BadRequestError('The body is not a Changed push of the file service')
  const push: Push = { told: [], unreadable: [] }
  for (const document of documents) {
    const parsed = filesDocumentSchema.safeParse(document)
    if (parsed.success) {
      push.told.push(parsed.data)
      continue
    }
    const id = (document as { id?: unknown } | null)?.id
    console.warn(`[files] a told document does not fit the contract and is asked for again: ${String(id)}`, parsed.error.issues)
    if (typeof id === 'string') push.unreadable.push(id)
  }
  return push
}

function byOrganization(told: readonly FilesDocument[], organizationOf: Map<string, string>): Map<string, FilesDocument[]> {
  const grouped = new Map<string, FilesDocument[]>()
  for (const document of told) {
    const organizationId = organizationOf.get(document.id)
    if (organizationId) grouped.set(organizationId, [...(grouped.get(organizationId) ?? []), document])
  }
  return grouped
}

export async function hearFilesChanges(body: string): Promise<HeardChanges> {
  const { told, unreadable } = parsedPush(body)
  const refused = [...unreadable]
  const organizationOf = await organizationsOfDocuments(
    told.map((document) => document.id),
    'file service push: finding the organization of each document it told about',
  )
  let applied = 0
  for (const [organizationId, documents] of byOrganization(told, organizationOf)) {
    try {
      const done = await withSystemReader(organizationId, 'ingestion', () => applyEachFilesState(organizationId, documents, 'push'))
      applied += done.applied.length
      refused.push(...done.refused)
    } catch (error) {
      console.warn(`[files] the states told for organization ${organizationId} were not applied and are asked for again`, error)
      refused.push(...documents.map((document) => document.id))
    }
  }
  return { documents: told.length + unreadable.length, applied, refused }
}
