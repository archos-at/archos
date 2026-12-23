import type { OfficeModels } from '@/lib/model-config/model-makers'

export const CAD_SYSTEMS = ['windows', 'macos'] as const
export type CadSystem = (typeof CAD_SYSTEMS)[number]

export interface CadInstaller {
  system: CadSystem
  signed: boolean
  fileName: string
  /** Where the file lies; it opens without an account, so it can be passed on. */
  address: string
  version: string | null
  sha256: string | null
}

/** What whoever answers for the office's data asks before agreeing. */
export interface OfficeFacts {
  storedIn: string
  /** Whether the providers of the language models may keep nothing of what they are sent. */
  providersKeepNothing: boolean
  models: OfficeModels | null
}

export const OFFER_ENDED_KEY = 'cadOfferEndedAt'
