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

function parsedPush(body: string): FilesDocument[] {
  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    throw new BadRequestError('Invalid JSON body')
  }
  const parsed = filesChangedSchema.safeParse(raw)
  if (!parsed.success) throw new BadRequestError('The body is not a Changed push of the file service')
  return parsed.data.documents
}

export async function hearFilesChanges(body: string): Promise<HeardChanges> {
  const told = parsedPush(body)
  const organizationOf = await organizationsOfDocuments(told.map((document) => document.id))
  const byOrganization = new Map<string, FilesDocument[]>()
  for (const document of told) {
    const organizationId = organizationOf.get(document.id)
    if (organizationId) byOrganization.set(organizationId, [...(byOrganization.get(organizationId) ?? []), document])
  }
  let applied = 0
  for (const [organizationId, documents] of byOrganization) {
    const done = await withSystemReader(organizationId, 'ingestion', () => applyFilesStates(organizationId, documents, 'push'))
    applied += done.length
  }
  await forwardLearned(body)
  return { documents: told.length, applied }
}
