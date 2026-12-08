import type { FilesDocument, FilesWaiting } from '../files-contract.generated'

export type InFlight = { stage: 'queued' } | { stage: 'reading' } | { stage: 'waiting'; waitingFor: FilesWaiting; retryAt: string }

export function inFlightOf(told: FilesDocument): InFlight | null {
  if (told.wanted === 'kept') return null
  switch (told.state) {
    case 'queued':
      return { stage: 'queued' }
    case 'reading':
      return { stage: 'reading' }
    case 'waiting':
      return { stage: 'waiting', waitingFor: told.reason, retryAt: told.retry_at }
    default:
      return null
  }
}
