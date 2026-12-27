import type { ModelMaker, OfficeModels } from '@/lib/model-config/model-makers'
import type { ProviderKeeping } from '@/lib/model-config/provider-keeping'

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
  keeping: ProviderKeeping
  models: OfficeModels | null
  /** What every question passes on its way to a model, as the list of processors names it; none where the office's own key goes straight to the model. */
  gateway: ModelMaker | null
}

export const OFFER_ENDED_KEY = 'cadOfferEndedAt'
