import type { FilesDocument, FilesWaiting } from '../files-contract/types.generated'

export type InFlight =
  | { stage: 'queued' }
  | { stage: 'reading'; findable: boolean }
  | { stage: 'waiting'; waitingFor: FilesWaiting; retryAt: string }
  | { stage: 'model-read' }

export function inFlightOf(told: FilesDocument): InFlight | null {
  if (told.wanted === 'kept') return null
  switch (told.state) {
    case 'queued':
      return { stage: 'queued' }
    case 'reading':
      return { stage: 'reading', findable: told.searchable_passages > 0 }
    case 'waiting':
      return { stage: 'waiting', waitingFor: told.reason, retryAt: told.retry_at }
    default:
      return null
  }
}
