import { chainAt, resolveChain, roleRank } from '../chain/resolve'
import { countryOf, inInterval } from '../chain/territory-chain'
import { MAX_SOURCE_REFS } from '../chain/source-refs'
import type { BuildingScope } from '../rulesets/applicability'
import type { GraphEdition, KnowledgeGraph, ResolvedChain } from '../chain/graph'
import { nameOf, provisionAddressOf, renderChainText, keyOfUse, roleSinceOf, type UseNotes } from '../chain/text'
import { PLATFORM_FRESHNESS_DAYS } from '../platform/freshness'
import { interpretedEditions } from './interpretations'
import type { ConnectingFactor, CoverageLevel, EditionRole, KnowledgeWorkKind } from '../wire/vocab'
import {
  GATE_STATES,
  MAX_CONTEXT_TEXT_CHARS,
  MAX_CONTEXT_USES,
  MAX_BINDING_TERRITORIES,
  MAX_CONTEXT_EDITIONS,
  MAX_DEVIATIONS,
  MAX_ISSUER_CHARS,
  MAX_SITE_PLACES,
  type ContextEdition,
  type ContextEditionBinding,
  type ContextUse,
  type Gate,
  type GateState,
  type KnowledgeContext,
  type Leaf,
  type ProcedureContext,
  type UseLabel,
  type UseRoute,
} from './wire'

export interface SiteLeaf {
  territoryId: string
  certainty: Leaf['certainty']
  basis: Leaf['basis']
}

export interface ContextInputs {
  homeCountry: string | null
  entitled: ReadonlySet<string>
  sites: readonly SiteLeaf[]
  graph: KnowledgeGraph | null
  truncated: boolean
  date: string
  dateBasis?: ProcedureContext['referenceDates'][string]['basis']
  now: Date
  procedures: readonly ProcedureContext[]
  packSeqs: Readonly<Record<string, number>>
  building?: BuildingScope | null
  editionBindings?: EditionBindings | null
}

const DAY_MS = 24 * 60 * 60 * 1000

export interface BoundEdition {
  id: string
  workId: string
  designation: string | null
  title: string
  label: string
  corpusFiles: readonly string[]
  interprets?: string | null
}

export interface BindingLaw {
  workId: string
  designation: string | null
  title: string
  provision: string | null
  sourceUrl: string | null
}

export interface Deviation {
  provision: string | null
  validFrom: string | null
  validTo: string | null
}

export interface EditionBinding {
  editionId: string
  law: BindingLaw
  territoryIds: readonly string[]
  validFrom: string | null
  validTo: string | null
  deviations?: readonly Deviation[]
}

export interface EditionBindings {
  editions: readonly BoundEdition[]
  bindings: readonly EditionBinding[]
  territoryNames: ReadonlyMap<string, string>
}

export const NO_EDITION_BINDINGS: EditionBindings = { editions: [], bindings: [], territoryNames: new Map() }

export function editionsOn(held: EditionBindings, date: string): ContextEdition[] {
  const bindings = new Map<string, ContextEditionBinding[]>()
  for (const { editionId, law, territoryIds, validFrom, validTo, deviations = [] } of held.bindings) {
    if (!inInterval(date, validFrom, validTo)) continue
    const deviating = deviationsOn(deviations, date)
    const stated = territoryIds.map((id) => ({
      territory: nameOf(held.territoryNames.get(id) ?? id),
      workId: law.workId,
      designation: law.designation ? nameOf(law.designation) : null,
      title: nameOf(law.title),
      address: nameOf(law.provision) ? provisionAddressOf(law, law.provision) : null,
      since: validFrom,
      sourceUrl: law.sourceUrl,
      ...(deviating.length > 0 ? { deviations: deviating } : {}),
    }))
    bindings.set(editionId, [...(bindings.get(editionId) ?? []), ...stated])
  }
  return [...held.editions]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, MAX_CONTEXT_EDITIONS)
    .map((edition) => ({
      editionId: edition.id,
      designation: edition.designation ? nameOf(edition.designation) : null,
      title: nameOf(edition.title),
      label: nameOf(edition.label),
      bindings: [...(bindings.get(edition.id) ?? [])]
        .sort((a, b) => (a.territory < b.territory ? -1 : a.territory > b.territory ? 1 : 0))
        .slice(0, MAX_BINDING_TERRITORIES),
      corpusFiles: [...edition.corpusFiles].slice(0, 16),
      ...(edition.interprets ? { interprets: edition.interprets } : {}),
    }))
}

function deviationsOn(deviations: readonly Deviation[], date: string): string[] {
  const named = deviations.filter((deviation) => inInterval(date, deviation.validFrom, deviation.validTo)).map((deviation) => nameOf(deviation.provision))
  return [...new Set(named.filter((provision) => provision.length > 0))].slice(0, MAX_DEVIATIONS)
}

export function editionBindingsOf(graph: KnowledgeGraph, countries: readonly string[]): EditionBindings {
  const wanted = new Set(countries)
  const workOf = (id: string, type: 'work' | 'edition') => graph.works.get(type === 'work' ? id : (graph.editions.get(id)?.workId ?? ''))
  const bindings: EditionBinding[] = graph.relations.flatMap((relation) => {
    if (relation.relationType !== 'makes_binding' || relation.toType !== 'edition' || !graph.editions.has(relation.toId)) return []
    const work = workOf(relation.fromId, relation.fromType)
    const territoryIds = (work?.territoryIds ?? []).filter((id) => wanted.has(countryOf(id) ?? ''))
    if (!work || territoryIds.length === 0) return []
    const law = { workId: work.id, designation: work.designation, title: work.title, provision: relation.provision, sourceUrl: relation.sourceUrl }
    const deviations = deviationsOf(graph, relation)
    return [{ editionId: relation.toId, law, territoryIds, validFrom: relation.validFrom, validTo: relation.validTo, ...(deviations.length > 0 ? { deviations } : {}) }]
  })
  const boundWorks = new Set(bindings.map((binding) => graph.editions.get(binding.editionId)?.workId))
  const interprets = commentariesOf(graph, boundWorks)
  const editions = [...graph.editions.values()].flatMap((edition) => {
    const work = graph.works.get(edition.workId)
    if (!work || !(boundWorks.has(work.id) || interprets.has(edition.id))) return []
    const shown = { id: edition.id, workId: work.id, designation: work.designation, title: work.title, label: edition.label, corpusFiles: edition.corpusFiles }
    return [{ ...shown, interprets: interprets.get(edition.id) ?? null }]
  })
  const territoryNames = new Map(
    bindings.flatMap((binding) => binding.territoryIds).map((id) => [id, graph.territories.get(id)?.name ?? id] as const),
  )
  return { editions, bindings, territoryNames }
}

function deviationsOf(graph: KnowledgeGraph, binding: KnowledgeGraph['relations'][number]): Deviation[] {
  return graph.relations
    .filter((relation) => relation.relationType === 'deviates_from' && relation.fromId === binding.fromId && relation.toId === binding.toId)
    .map((relation) => ({ provision: relation.provision, validFrom: relation.validFrom, validTo: relation.validTo }))
}

function commentariesOf(graph: KnowledgeGraph, boundWorks: ReadonlySet<string | undefined>): Map<string, string> {
  const workOf = (id: string) => (graph.works.has(id) ? id : graph.editions.get(id)?.workId)
  const day = (edition: GraphEdition) => edition.inForceFrom ?? edition.issuedOn
  const commentaries = graph.relations.flatMap((relation) => {
    const commentaryWork = relation.relationType === 'interprets' ? workOf(relation.fromId) : undefined
    const interpretsWorkId = workOf(relation.toId)
    if (!commentaryWork || graph.works.get(commentaryWork)?.kind !== 'commentary' || !interpretsWorkId || !boundWorks.has(interpretsWorkId)) return []
    return [...graph.editions.values()]
      .filter((edition) => edition.workId === commentaryWork)
      .map((edition) => ({ id: edition.id, workId: commentaryWork, day: day(edition), interpretsWorkId }))
  })
  const interpreted = [...graph.editions.values()].map((edition) => ({ id: edition.id, workId: edition.workId, day: day(edition) }))
  return interpretedEditions(commentaries, interpreted)
}

export { countryOf }

export function weakerGate(a: GateState, b: GateState): GateState {
  return GATE_STATES.indexOf(a) <= GATE_STATES.indexOf(b) ? a : b
}

export function coverageAt(
  graph: KnowledgeGraph,
  chain: readonly string[],
  country: string,
): { level: CoverageLevel | null; municipalLaw: boolean | null } {
  for (const id of chain) {
    if (countryOf(id) !== country) continue
    const territory = graph.territories.get(id)
    if (territory?.coverageLevel) return { level: territory.coverageLevel, municipalLaw: territory.municipalLaw ?? null }
  }
  return { level: null, municipalLaw: null }
}

const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort()

function refusal(state: GateState, inputs: ContextInputs, leaves: Leaf[], retrieval: string[], reason: Gate['reason'] = null): KnowledgeContext {
  return {
    gate: { state, reason, leaves },
    packs: [],
    chains: {},
    date: inputs.date,
    procedures: [...inputs.procedures],
    uses: [],
    text: null,
    retrieval: { countries: retrieval },
  }
}

function withEditions(context: KnowledgeContext, inputs: ContextInputs): KnowledgeContext {
  const editions = inputs.editionBindings ? editionsOn(inputs.editionBindings, inputs.date) : []
  return editions.length > 0 ? { ...context, editions } : context
}

type Freshness = Pick<ContextUse, 'freshness' | 'lastCheckedAt'> & { stale: boolean; overdue: boolean }

export function freshnessOf(kind: KnowledgeWorkKind, edition: GraphEdition | undefined, now: Date): Freshness {
  if (!edition) return { freshness: 'current', lastCheckedAt: null, stale: false, overdue: false }
  const check = edition.lastCheck ?? null
  const lastCheckedAt = check ? check.checkedAt.slice(0, 10) : null
  if (check?.result === 'newer_known') return { freshness: 'newer_known', lastCheckedAt, stale: false, overdue: false }
  if (check?.result === 'withdrawn') return { freshness: 'superseded', lastCheckedAt, stale: false, overdue: false }
  const target = PLATFORM_FRESHNESS_DAYS[kind] * DAY_MS
  const age = check && check.result === 'current' ? now.getTime() - new Date(check.checkedAt).getTime() : Number.POSITIVE_INFINITY
  if (age < target) return { freshness: 'current', lastCheckedAt, stale: false, overdue: false }
  return { freshness: 'check_due', lastCheckedAt, stale: age >= 2 * target, overdue: true }
}

type ResolvedUse = ReturnType<typeof resolveChain>['uses'][number]

export function routeOf(graph: KnowledgeGraph, use: Pick<ResolvedUse, 'route'>): UseRoute | null {
  const last = use.route.at(-1)
  if (!last || last.via !== 'relation') return null
  const work = graph.works.get(last.workId)
  const edition = last.editionId ? graph.editions.get(last.editionId) : undefined
  return {
    workId: last.workId,
    designation: work?.designation ? nameOf(work.designation) : null,
    editionLabel: edition?.label ? nameOf(edition.label) : null,
    provision: last.provision ? nameOf(last.provision).slice(0, 300) : null,
  }
}

const siteOnly = (factors: readonly ConnectingFactor[]): boolean => factors.length === 1 && factors[0] === 'site'

function contextUse(
  graph: KnowledgeGraph,
  use: ReturnType<typeof resolveChain>['uses'][number],
  coverage: CoverageLevel,
  inputs: ContextInputs,
): ContextUse | null {
  const work = graph.works.get(use.workId)
  if (!work) return null
  const edition = use.editionId ? graph.editions.get(use.editionId) : undefined
  const connectsBy = [...(work.connectsBy ?? ['site'])]
  const labels: UseLabel[] = []
  let role: EditionRole = use.role
  let qualifier: ContextUse['qualifier'] = use.qualifier
  if (!siteOnly(connectsBy)) {
    role = 'information'
    qualifier = null
    labels.push('depends_on_connecting_factor')
  } else if (coverage === 'open') {
    if (role === 'binding' && qualifier === null) {
      qualifier = 'uncurated'
      labels.push('uncurated_source')
    } else if (role !== 'binding') {
      role = 'information'
    }
  }
  const fresh = freshnessOf(work.kind, edition, inputs.now)
  if (fresh.overdue) labels.push('check_overdue')
  if (fresh.stale) {
    labels.push('unchecked_since')
    if (role === 'binding' && qualifier === 'uncurated') {
      role = 'information'
      qualifier = null
    }
  }
  return {
    workId: use.workId,
    editionId: use.editionId,
    role,
    qualifier,
    via: use.route.at(-1)?.via ?? 'none',
    route: routeOf(graph, use),
    roleSince: role === 'binding' ? roleSinceOf(graph, use, edition) : null,
    date: inputs.date,
    freshness: fresh.freshness,
    lastCheckedAt: fresh.lastCheckedAt,
    connectsBy,
    labels,
    corpusFiles: [...(edition?.corpusFiles ?? [])],
    title: nameOf(work.title),
    designation: work.designation ? nameOf(work.designation) : null,
    editionLabel: edition?.label ? nameOf(edition.label) : null,
    issuer: work.issuer ? nameOf(work.issuer).slice(0, MAX_ISSUER_CHARS) : null,
    sourceRefs: [...(work.sourceRefs ?? [])].slice(0, MAX_SOURCE_REFS),
    sourceUrl: edition?.sourceUrl ?? null,
    language: edition?.text?.language ?? null,
    textStatus: edition?.text?.status ?? null,
    applicability: use.applicability,
    relatedEditionId: use.relatedEditionId,
    scopeTerms: [...(edition?.scopeTerms ?? [])],
  }
}

function textOf(graph: KnowledgeGraph, resolved: ResolvedChain, uses: readonly ContextUse[], leafId: string, onFilingDay: boolean): string | null {
  const corrected = new Map(uses.map((use) => [keyOfUse(use), use]))
  const named = resolved.uses.flatMap((use) => {
    const context = corrected.get(keyOfUse(use))
    return context ? [{ ...use, role: context.role }] : []
  })
  const lawHere = named.some((use) => use.role === 'binding' && use.route.length === 1 && use.route[0]?.via === 'territory')
  if (!lawHere && resolved.undetermined.length === 0) return null
  const notes = new Map<string, UseNotes>([...corrected].map(([key, use]) => [key, use]))
  return capText(renderChainText(graph, { ...resolved, uses: named }, graph.territories.get(leafId)?.name ?? leafId, notes, onFilingDay))
}

export function capText(text: string): string {
  if (text.length <= MAX_CONTEXT_TEXT_CHARS) return text
  const note = '\n[The rest of the building law at this site is cut; ask about one instrument by name.]'
  const cut = text.slice(0, MAX_CONTEXT_TEXT_CHARS - note.length)
  return `${cut.slice(0, Math.max(cut.lastIndexOf('\n'), 0))}${note}`
}

function retrievalOf(graph: KnowledgeGraph, chain: readonly string[], country: string): string[] {
  const unions = chain.filter((id) => /^[A-Z]{2}$/.test(id) && id !== country && graph.territories.get(id)?.kind === 'union')
  return sorted([country, ...unions])
}

export function resolveKnowledgeContext(inputs: ContextInputs): KnowledgeContext {
  if (!inputs.homeCountry) return refusal('organization_unplaced', inputs, [], [])
  const first = inputs.sites[0]
  if (!first) return withEditions(refusal('site_unknown', inputs, [], sorted(inputs.entitled), 'no_site'), inputs)
  const country = countryOf(first.territoryId)
  if (!country) return withEditions(refusal('site_unknown', inputs, [], sorted(inputs.entitled), 'no_territory'), inputs)
  const leaf: Leaf = {
    ...first,
    places: [],
    country,
    entitled: inputs.entitled.has(country),
    coverage: null,
    municipalLaw: null,
  }
  if (!leaf.entitled) return refusal('not_entitled', inputs, [leaf], [])
  const graph = inputs.graph
  if (!graph || inputs.truncated) return refusal('knowledge_unavailable', inputs, [leaf], [])

  const chain = chainAt(first.territoryId, inputs.date, graph)
  const held = coverageAt(graph, chain, country)
  leaf.coverage = held.level
  leaf.municipalLaw = held.municipalLaw
  leaf.places = chain.slice(0, MAX_SITE_PLACES).flatMap((id) => nameOf(graph.territories.get(id)?.name) || [])
  const coverage = leaf.coverage ?? 'none'
  const retrieval = retrievalOf(graph, chain, country)
  const base: KnowledgeContext = withEditions({
    gate: { state: coverage, reason: null, leaves: [leaf] },
    packs: retrieval.map((packId) => ({ packId, seq: inputs.packSeqs[packId] ?? 0 })),
    chains: { [first.territoryId]: chain.slice(0, 16) },
    date: inputs.date,
    procedures: [...inputs.procedures],
    uses: [],
    text: null,
    retrieval: { countries: retrieval },
  }, inputs)
  if (coverage === 'none') return base
  const resolved = resolveChain(graph, first.territoryId, inputs.date, inputs.building ?? null)
  const uses = resolved.uses.map((use) => contextUse(graph, use, coverage, inputs)).filter((use): use is ContextUse => use !== null)
  const carried = [...uses].sort((a, b) => roleRank(a.role) - roleRank(b.role))
  return {
    ...base,
    uses: carried.slice(0, MAX_CONTEXT_USES),
    undetermined: resolved.undetermined.slice(0, MAX_CONTEXT_USES).map(({ workId, reason }) => ({ workId, reason })),
    text: textOf(graph, resolved, uses, first.territoryId, inputs.dateBasis === 'filed_on'),
  }
}
