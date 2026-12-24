import records from './model-makers.json'

interface ModelMakerRecord {
  vendor: string
  company: string
  country?: string
  spelled?: Record<string, string>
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

const SPELLED: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map(
  (records as readonly ModelMakerRecord[]).map(({ vendor, spelled }) => [vendor, spelled ?? {}])
)

const vendorOf = (modelId: string): string | null => {
  const slash = modelId.indexOf('/')
  return slash > 0 ? modelId.slice(0, slash) : null
}

/** The company whose model it is, by the vendor that heads the catalogue's id (vendor/model). */
export function makerOf(modelId: string): ModelMaker | null {
  const vendor = vendorOf(modelId)
  return vendor ? (MAKERS.get(vendor) ?? null) : null
}

const CATALOG_MAKER_PREFIX = /^[^:]+:\s*/
const ID_VARIANT = /:.*$/

export function modelName(modelId: string, catalogName?: string | null): string {
  if (catalogName && catalogName !== modelId) return catalogName.replace(CATALOG_MAKER_PREFIX, '')
  const spelled = SPELLED.get(vendorOf(modelId) ?? '') ?? {}
  return modelId
    .slice(modelId.indexOf('/') + 1)
    .replace(ID_VARIANT, '')
    .split('-')
    .filter(Boolean)
    .map((word) => spelled[word] ?? `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ')
}

export function modelsNamed(value: string, catalogName: (modelId: string) => string | null = () => null): string {
  return value
    .split(',')
    .map((modelId) => modelId.trim())
    .filter(Boolean)
    .map((modelId) => modelName(modelId, catalogName(modelId)))
    .join(', ')
}
