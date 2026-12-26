import type { features } from '@/i18n/dictionaries/en/features'
import type { OperationName } from '@/lib/agent-api/catalog'
import type { AppRoute } from '@/lib/navigation/app-routes'
import { AGENTS } from './areas/agents'
import { AUTOMATION } from './areas/automation'
import { CHAT } from './areas/chat'
import { DOCS } from './areas/docs'
import { KNOWLEDGE } from './areas/knowledge'
import { MAIL } from './areas/mail'
import { MEMORY } from './areas/memory'
import { MODEL } from './areas/model'
import { OFFICE } from './areas/office'
import { PERSON } from './areas/person'
import { PROJECTS } from './areas/projects'
import { TEAM } from './areas/team'
import type { Feature, NarrowedUse, Nothing, ProductEvent } from './feature'
import type { NOT_A_USE, NOT_A_VISIT, OPERATIONS_OF_NO_FEATURE } from './not-a-feature'

export const FEATURES = {
  ...PROJECTS,
  ...CHAT,
  ...DOCS,
  ...MAIL,
  ...MODEL,
  ...KNOWLEDGE,
  ...MEMORY,
  ...AUTOMATION,
  ...TEAM,
  ...OFFICE,
  ...PERSON,
  ...AGENTS,
}

export type FeatureId = keyof typeof FEATURES
export type AreaId = FeatureId extends `${infer Area}.${string}` ? Area : never

export const FEATURE_IDS = Object.keys(FEATURES) as FeatureId[]

export const featureOf = (id: FeatureId): Feature => FEATURES[id]
export const areaOf = (id: FeatureId): AreaId => id.split('.')[0] as AreaId
export const parentOf = (id: FeatureId): FeatureId | undefined => featureOf(id).partOf as FeatureId | undefined
export const partsOf = (id: FeatureId): FeatureId[] => FEATURE_IDS.filter((part) => parentOf(part) === id)

/** The feature itself, then what it is a part of, up to the one that is part of nothing. */
export function lineageOf(id: FeatureId): readonly FeatureId[] {
  const parent = parentOf(id)
  return parent ? [id, ...lineageOf(parent)] : [id]
}

type Entry = (typeof FEATURES)[FeatureId]
type Listed<Key extends keyof Feature> = Entry extends infer Each
  ? Each extends { readonly [K in Key]: readonly (infer Item)[] }
    ? Item
    : never
  : never
type EventOf<Item> = Item extends NarrowedUse ? Item['event'] : Item
type ParentOf<Each> = Each extends { readonly partOf: infer Parent } ? Parent : never
type NamesOf<Dictionary> = { [Area in keyof Dictionary & string]: `${Area}.${keyof Dictionary[Area] & string}` }[keyof Dictionary & string]

export type EveryEventIsPlaced = Nothing<Exclude<ProductEvent, EventOf<Listed<'uses'>> | keyof typeof NOT_A_USE>>
export type EveryRouteIsPlaced = Nothing<Exclude<AppRoute, Listed<'visits'> | keyof typeof NOT_A_VISIT>>
export type EveryOperationIsPlaced = Nothing<
  Exclude<OperationName, Listed<'operations'> | keyof typeof OPERATIONS_OF_NO_FEATURE | `platform-${string}`>
>
export type EveryParentExists = Nothing<Exclude<ParentOf<Entry>, FeatureId>>
export type EveryFeatureIsNamed = Nothing<Exclude<FeatureId, NamesOf<typeof features.names>>>
export type EveryNameIsOfAFeature = Nothing<Exclude<NamesOf<typeof features.names>, FeatureId>>
export type EveryAreaIsNamed = Nothing<Exclude<AreaId, keyof typeof features.areas>>
