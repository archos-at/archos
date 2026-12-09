import 'server-only'
import type { FilesDocument } from '../files-contract/types.generated'
import { files } from './client'

const STATES_AT_ONCE = 200

export async function filesStatesOf(organizationId: string, documentIds: readonly string[]): Promise<FilesDocument[]> {
  const told: FilesDocument[] = []
  for (let start = 0; start < documentIds.length; start += STATES_AT_ONCE) {
    told.push(...(await files.states(organizationId, documentIds.slice(start, start + STATES_AT_ONCE))))
  }
  return told
}
