export const CAD_SYSTEMS = ['windows', 'macos'] as const
export type CadSystem = (typeof CAD_SYSTEMS)[number]

export interface CadInstaller {
  system: CadSystem
  signed: boolean
  fileName: string
}

export const OFFER_ENDED_KEY = 'cadOfferEndedAt'
