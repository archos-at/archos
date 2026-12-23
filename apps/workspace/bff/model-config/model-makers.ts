import records from './model-makers.json'

interface ModelMakerRecord {
  vendor: string
  company: string
  country?: string
}

export interface ModelMaker {
  company: string
  seatCountryId: string | null
}

export interface OfficeModels {
  makers: ModelMaker[]
  modelsWithoutMaker: string[]
  throughPlatformProvider: boolean
}

const MAKERS: ReadonlyMap<string, ModelMaker> = new Map(
  (records as readonly ModelMakerRecord[]).map(({ vendor, company, country }) => [vendor, { company, seatCountryId: country ?? null }])
)

/** The company whose model it is, by the vendor that heads the catalogue's id (vendor/model). */
export function makerOf(modelId: string): ModelMaker | null {
  const slash = modelId.indexOf('/')
  return slash > 0 ? (MAKERS.get(modelId.slice(0, slash)) ?? null) : null
}
