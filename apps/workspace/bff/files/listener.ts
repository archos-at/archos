import 'server-only'
import { BadRequestError, UpstreamError } from '../api/errors'
import { getBackendUrl } from '../backend-url'
import { withSystemReader } from '../db/tenant-context'
import { organizationsOfDocuments } from '../documents/repository/ingest-state'
import { internalServiceHeaders } from '../internal-auth'
import { filesChangedSchema, type FilesDocument } from '../files-contract.generated'
import { applyFilesStates } from './changes'

const FORWARD_WITHIN_MS = 10_000

export const LEARNED_PATH = '/v1/documents/learned'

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

async function forwardLearned(body: string): Promise<void> {
  const url = `${getBackendUrl()}${LEARNED_PATH}`
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...internalServiceHeaders(url) },
      body,
      signal: AbortSignal.timeout(FORWARD_WITHIN_MS),
    })
  } catch (error) {
    throw new UpstreamError('The agent host could not be told what reading learned', error instanceof Error ? error.message : undefined)
  }
  if (!response.ok) throw new UpstreamError(`The agent host answered ${response.status} to what reading learned`)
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
