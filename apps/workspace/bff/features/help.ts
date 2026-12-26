import 'server-only'
import type { Locale } from '@/i18n/config'
import { helpPagesCopy } from '@/i18n/namespaces/help-pages'
import { featuresCopy } from '@/i18n/namespaces/features'
import { translatorFor } from '@/i18n/namespace'
import { shownLabel } from '@/i18n/shown-label'
import type { AppRoute } from '@/lib/navigation/app-routes'
import type { Nothing } from './feature'
import { featuresHeldBy, type Holder } from './held'
import { helpOfFeature, helpOfUseCase } from './help-paths'
import type { HelpEntry } from './help-search'
import { stepParts, type HelpText, type StepPart, type UseCaseText } from './help-text'
import { areaOf, featureOf, FEATURE_IDS, type FEATURES, lineageOf, parentOf, partsOf, type FeatureId } from './map'
import { relatedTo } from './related'
import { featuresFor, USE_CASE_IDS, caseIdsOf, type UseCaseId } from './use-cases'

export interface HelpLink {
  page: FeatureId | UseCaseId
  title: string
  summary: string
  href: string
}

export interface UseCaseHelp extends HelpLink {
  when: readonly string[]
  features: (HelpLink & { parts: HelpLink[] })[]
}

export interface FeatureHelp extends HelpLink {
  when: readonly string[]
  steps: StepPart[][]
  ask?: string
  useCases: HelpLink[]
  partOf?: HelpLink
  parts: HelpLink[]
  related: HelpLink[]
  opens?: string
}

const textOf = (id: FeatureId, locale: Locale): HelpText => {
  const area: Readonly<Record<string, HelpText>> = helpPagesCopy.messages[locale].features[areaOf(id)]
  return area[id.slice(id.indexOf('.') + 1)]!
}

const textOfUseCase = (id: UseCaseId, locale: Locale): UseCaseText => helpPagesCopy.messages[locale].useCases[id]

const featureLink = (id: FeatureId, locale: Locale): HelpLink => ({
  page: id,
  title: translatorFor(featuresCopy, locale)(`names.${id}`),
  summary: textOf(id, locale).summary,
  href: helpOfFeature(id),
})

const linkToUseCase = (id: UseCaseId, locale: Locale): HelpLink => ({
  page: id,
  title: translatorFor(featuresCopy, locale)(`useCases.${id}`),
  summary: textOfUseCase(id, locale).summary,
  href: helpOfUseCase(id),
})

/** The project a page leads into, and what the reader has in it, which may be less than elsewhere. */
export interface OpenProject {
  id: string
  holder: Holder
}

const PROJECT_IN_ROUTE = '/app/projects/[id]'
const EVERY_PROJECT = '/app/projects'

/** Where the feature stands in the app: its own first page that opens without further choice, else that of its whole or its area. */
function placeOf(id: FeatureId, held: readonly FeatureId[], project: OpenProject | null): string | undefined {
  const here = project ? featuresHeldBy(project.holder) : []
  const inside = project && here.includes(id) ? project : null
  const firstOfArea = (inside ? here : held).filter((each) => areaOf(each) === areaOf(id)).slice(0, 1)
  const routes = [...lineageOf(id), ...firstOfArea].flatMap((each): readonly (AppRoute | null)[] => {
    const { opens, visits = [] } = featureOf(each)
    return opens === undefined ? visits : [opens]
  })
  const route = routes.find((each) => !each?.replace(PROJECT_IN_ROUTE, '').includes('['))
  if (!route) return undefined
  if (!route.startsWith(PROJECT_IN_ROUTE)) return route
  return inside ? route.replace('[id]', encodeURIComponent(inside.id)) : EVERY_PROJECT
}

const words = (part: StepPart, locale: Locale): StepPart => ('control' in part ? { control: shownLabel(part.control, locale) ?? '' } : part)

const heldUseCases = (held: ReadonlySet<FeatureId>): UseCaseId[] => USE_CASE_IDS.filter((id) => featuresFor(id).some((feature) => held.has(feature)))

export function helpByUseCase(reader: Holder, locale: Locale): UseCaseHelp[] {
  const held = new Set(featuresHeldBy(reader))
  return heldUseCases(held).map((id) => {
    const named = featuresFor(id).filter((feature) => held.has(feature))
    const parts = (feature: FeatureId) => partsOf(feature).filter((part) => held.has(part) && named.includes(part))
    return {
      ...linkToUseCase(id, locale),
      when: textOfUseCase(id, locale).when,
      features: named
        .filter((feature) => !lineageOf(feature).slice(1).some((whole) => named.includes(whole)))
        .map((feature) => ({ ...featureLink(feature, locale), parts: parts(feature).map((part) => featureLink(part, locale)) })),
    }
  })
}

export function helpEntries(reader: Holder, locale: Locale): HelpEntry[] {
  const held = featuresHeldBy(reader)
  return [
    ...heldUseCases(new Set(held)).map((id) => ({ ...linkToUseCase(id, locale), when: textOfUseCase(id, locale).when })),
    ...held.map((id) => ({ ...featureLink(id, locale), when: textOf(id, locale).when })),
  ]
}

export function otherFeaturesHelp(reader: Holder, locale: Locale): HelpLink[] {
  return featuresHeldBy(reader)
    .filter((id) => caseIdsOf(id).length === 0)
    .map((id) => featureLink(id, locale))
}

export const asFeatureId = (id: string): FeatureId | undefined => FEATURE_IDS.find((each) => each === id)
export const asUseCaseId = (id: string): UseCaseId | undefined => USE_CASE_IDS.find((each) => each === id)

export function featureHelp(
  reader: Holder,
  id: FeatureId,
  { locale, project }: { locale: Locale; project: OpenProject | null },
): FeatureHelp | undefined {
  const held = featuresHeldBy(reader)
  if (!held.includes(id)) return undefined
  const { when, steps, ask } = textOf(id, locale)
  const parent = parentOf(id)
  return {
    ...featureLink(id, locale),
    when,
    steps: steps.map((step) => stepParts(step).map((part) => words(part, locale))),
    ask,
    useCases: caseIdsOf(id).map((useCase) => linkToUseCase(useCase, locale)),
    partOf: parent && featureLink(parent, locale),
    parts: partsOf(id).filter((part) => held.includes(part)).map((part) => featureLink(part, locale)),
    related: relatedTo(id, held).map((other) => featureLink(other, locale)),
    opens: placeOf(id, held, project),
  }
}

type RetiredId = { [Id in FeatureId]: (typeof FEATURES)[Id] extends { readonly retired: true } ? Id : never }[FeatureId]
type PagesOf<Copy> = { [Area in keyof Copy & string]: `${Area}.${keyof Copy[Area] & string}` }[keyof Copy & string]
type Help = (typeof helpPagesCopy)['messages']['en']

export type EveryFeatureHasAPage = Nothing<Exclude<FeatureId, PagesOf<Help['features']> | RetiredId>>
export type EveryPageIsOfAFeature = Nothing<Exclude<PagesOf<Help['features']>, Exclude<FeatureId, RetiredId>>>
export type EveryUseCaseHasAPage = Nothing<Exclude<UseCaseId, keyof Help['useCases']>>
