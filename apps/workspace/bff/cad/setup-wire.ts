export const CAD_SYSTEMS = ['windows', 'macos'] as const
export type CadSystem = (typeof CAD_SYSTEMS)[number]

export interface CadInstaller {
  system: CadSystem
  signed: boolean
  fileName: string
  /** Where the file lies; it opens without an account, so it can be passed on. */
  address: string
  version: string | null
}

export const OFFER_ENDED_KEY = 'cadOfferEndedAt'
