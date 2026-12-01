import type { ConnectingFactor, KnowledgeWorkKind } from '../wire/vocab'
import type { EditionUse, GraphEdition, KnowledgeGraph, ResolvedChain, RouteStep, UndeterminedLaw } from './graph'

export interface UseNotes {
  qualifier: 'uncurated' | 'office_maintained' | null
  freshness: 'current' | 'check_due' | 'newer_known' | 'superseded'
  lastCheckedAt: string | null
  labels: readonly string[]
  connectsBy: readonly ConnectingFactor[]
}

export const keyOfUse = (use: Pick<EditionUse, 'workId' | 'editionId'>): string => `${use.workId}/${use.editionId ?? ''}`

const CONNECTING_WORDS: Record<ConnectingFactor, string> = { site: 'the site', office_seat: 'where the office sits', client: 'who the client is' }

export const MAX_NAME_CHARS = 120

export const MAX_SECTION_LINES = 24

const KIND_WORDS: Record<KnowledgeWorkKind, string> = {
  statute: 'law',
  ordinance: 'ordinance',
  administrative_regulation: 'administrative regulation',
  directive: 'directive',
  intergovernmental_agreement: 'agreement',
  model_code: 'model code',
  technical_standard: 'standard',
  guideline: 'guideline',
  commentary: 'commentary',
  authority_directive: 'authority directive',
}

const MODE_WORDS = {
  declared: 'declared binding by',
  static_reference: 'binding in this edition through a reference in',
  dynamic_reference: 'binding in its edition in force through a reference in',
} as const

export function nameOf(value: string | null | undefined): string {
  const flat = (value ?? '')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/[<>{}`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return flat.length > MAX_NAME_CHARS ? `${flat.slice(0, MAX_NAME_CHARS - 1)}…` : flat
}

const isoDay = (value: string | null | undefined): string | null => (value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null)

export function roleSinceOf(graph: KnowledgeGraph, use: Pick<EditionUse, 'route'>, edition: GraphEdition | undefined): string | null {
  const last = use.route.at(-1)
  const relation = last?.via === 'relation' ? graph.relations.find((candidate) => candidate.id === last.relationId) : undefined
  const days = [isoDay(edition?.inForceFrom), isoDay(relation?.validFrom)].filter((day): day is string => day !== null)
  return days.sort().at(-1) ?? null
}

const UNDETERMINED_REASON: Record<UndeterminedLaw['reason'], string> = {
  ambiguous_editions: 'more than one edition is recorded as in force on this date',
  edition_dates_unknown: 'its editions carry no in-force date',
  history_not_held: 'the platform holds no edition this old',
}

const PREAMBLE =
  'What binds outranks what explains: law in force (Gesetz, Verordnung) > a model code, standard or guideline only ' +
  'where a law makes it binding, and only in the edition the route names > guidance, interpretation and information, ' +
  'which add no requirement. Information from an authority shows its practice, not a norm.'

export const BINDING_HEADER =
  'Binding here. Whenever the answer names one of these, it states the day its line gives, in the line\'s terms (after a route, ' +
  '"since" is the day the edition binds from; "this edition since" is the day that text took effect, not when the law began to bind), ' +
  "and the route's instrument where the line names one, even if not asked; the day is the records' own, never a web page's, and where " +
  'a line names no day, say the records name none:'

const FILING_DAY = ", the filing day taken as the reference date (an assumption; transitional law not checked: say so)"

function workName(graph: KnowledgeGraph, workId: string): string {
  const work = graph.works.get(workId)
  if (!work) return nameOf(workId)
  const title = nameOf(work.title)
  const designation = nameOf(work.designation)
  return designation && designation !== title ? `${designation} „${title}“` : title
}

function editionName(graph: KnowledgeGraph, editionId: string | null): string {
  if (!editionId) return 'the consolidated text in force at its source'
  return `edition ${nameOf(graph.editions.get(editionId)?.label ?? editionId)}`
}

function stepWords(graph: KnowledgeGraph, step: RouteStep): string {
  const by = workName(graph, step.workId)
  const mode = step.mode ? MODE_WORDS[step.mode] : 'binding through'
  const provision = step.provision ? ` (${nameOf(step.provision)})` : ''
  const office = step.owner === 'office' ? ', a route the office maintains' : ''
  return `${mode} ${by}${provision}${office}`
}

function applicabilityWords(use: EditionUse): string {
  const applicability = use.applicability
  if (!applicability) return ''
  const facts = (keys: readonly string[]) => keys.map(nameOf).join(', ')
  if (applicability.verdict === 'applies') {
    return applicability.basis.length > 0 ? `; applies to this project by its building's ${facts(applicability.basis)}` : '; applies to this project'
  }
  return applicability.open.length > 0
    ? `; applies only if the building's ${facts(applicability.open)} put it in scope, which the project does not state yet`
    : "; whether its scope covers this project is not settled: it needs a person's check"
}

function noteWords(notes: UseNotes | undefined): string {
  if (!notes) return ''
  const words: string[] = []
  if (notes.qualifier === 'uncurated') words.push('read from an uncurated official source; nobody on the platform reviewed this route')
  if (notes.freshness === 'newer_known') words.push('a newer edition is known at its source')
  if (notes.freshness === 'superseded') words.push('withdrawn at its source')
  if (notes.labels.includes('unchecked_since'))
    words.push(notes.lastCheckedAt ? `last checked against its source by the platform on ${notes.lastCheckedAt}` : 'never checked against its source by the platform')
  else if (notes.labels.includes('check_overdue')) words.push("the platform's check of it is overdue")
  return words.map((word) => `; ${word}`).join('')
}

const inForceWords = (notes: UseNotes | undefined): string =>
  notes?.freshness === 'newer_known' || notes?.freshness === 'superseded' ? 'in force by the records' : 'in force'

export const RECORD_KEY_SUFFIX = '(Rechtsstand)'

export const MAX_RECORD_KEY_CHARS = 200

export interface BindingRecord {
  citationKey: string
  line: string
}

const NAMES_A_WORK = /[A-ZÄÖÜ][\p{L}.-]*[A-ZÄÖÜ]/u

const SECTION_HEAD = /^(?:§§?|Art\.?|Artikel|Article|Pkt\.?|Punkt)\s*\d/i

export function routeAddressOf(graph: KnowledgeGraph, step: RouteStep): string | null {
  const work = graph.works.get(step.workId)
  const name = nameOf(work?.designation) || nameOf(work?.title)
  const head = nameOf(step.provision).split(',')[0]?.trim() ?? ''
  if (!head) return name || null
  if (!SECTION_HEAD.test(head) || !name || head.includes(name) || NAMES_A_WORK.test(head)) return head
  return `${head} ${name}`
}

export function recordKeyOf(graph: KnowledgeGraph, use: Pick<EditionUse, 'workId' | 'editionId'>): string {
  const work = graph.works.get(use.workId)
  const name = nameOf(work?.designation) || nameOf(work?.title) || nameOf(use.workId)
  const label = use.editionId ? nameOf(graph.editions.get(use.editionId)?.label ?? use.editionId) : ''
  const key = `${name}${label ? `, ${label}` : ''}`.slice(0, MAX_RECORD_KEY_CHARS - RECORD_KEY_SUFFIX.length - 1)
  return `${key} ${RECORD_KEY_SUFFIX}`
}

export function bindingRecord(graph: KnowledgeGraph, use: EditionUse, chain: readonly string[], notes?: UseNotes): BindingRecord {
  const work = graph.works.get(use.workId)
  const kind = work ? KIND_WORDS[work.kind] : 'instrument'
  const last = use.route.at(-1)
  const where = work?.territoryIds.find((id) => chain.includes(id))
  const why = !last || last.via === 'territory' ? `${kind}${where ? ` of ${where}` : ''}, ${inForceWords(notes)}` : stepWords(graph, last)
  const day = roleSinceOf(graph, use, use.editionId ? graph.editions.get(use.editionId) : undefined)
  const since = !day ? '' : !last || last.via === 'territory' ? `, this edition since ${day}` : ` since ${day}`
  const address = last?.via === 'relation' ? routeAddressOf(graph, last) : null
  const routeAddress = address ? `; route address „${address}“` : ''
  return {
    citationKey: recordKeyOf(graph, use),
    line: `${workName(graph, use.workId)}, ${editionName(graph, use.editionId)}: ${why}${since}${noteWords(notes)}${applicabilityWords(use)}${routeAddress}`,
  }
}

function bindingLine(graph: KnowledgeGraph, use: EditionUse, chain: readonly string[], notes?: UseNotes): string[] {
  const record = bindingRecord(graph, use, chain, notes)
  const lines = [`- ${record.line}; citation key „${record.citationKey}“`]
  for (const displaced of use.displaced) {
    const target = displaced.anchor ?? 'the whole instrument'
    const by = workName(graph, displaced.byWorkId)
    const provision = displaced.provision ? ` (${nameOf(displaced.provision)})` : ''
    lines.push(
      displaced.replacedBy
        ? `  - ${nameOf(target)} does not apply here; ${by} ${nameOf(displaced.replacedBy)} applies instead${provision}`
        : `  - ${nameOf(target)} is not adopted here by ${by}${provision}`,
    )
  }
  return lines
}

function guidanceLine(graph: KnowledgeGraph, use: EditionUse): string {
  const binding = use.relatedEditionId ? `; the edition that binds here is ${editionName(graph, use.relatedEditionId)}` : "; the records name no binding edition here; check the Land's ordinance"
  return `- ${workName(graph, use.workId)}, ${editionName(graph, use.editionId)}: guidance only${binding}${applicabilityWords(use)}`
}

function interpretationLine(graph: KnowledgeGraph, use: EditionUse): string {
  const on = use.relatedEditionId ? `, on ${editionName(graph, use.relatedEditionId)}` : ''
  return `- ${workName(graph, use.workId)}, ${editionName(graph, use.editionId)}: interpretation only${on}; never the source of a requirement`
}

function practiceLine(graph: KnowledgeGraph, use: EditionUse): string {
  return `- ${workName(graph, use.workId)}, ${editionName(graph, use.editionId)}: the practice of the authority that decides here, not a norm`
}

function connectedLine(graph: KnowledgeGraph, use: EditionUse, notes: UseNotes): string {
  const factors = notes.connectsBy.filter((factor) => factor !== 'site').map((factor) => CONNECTING_WORDS[factor])
  return `- ${workName(graph, use.workId)}, ${editionName(graph, use.editionId)}: binds by ${factors.join(' or ')}, not by the site; cite it as binding only once that is known`
}

function section(header: string, lines: readonly string[]): string[] {
  if (lines.length === 0) return []
  const shown = lines.slice(0, MAX_SECTION_LINES)
  const more = lines.length - shown.length
  return [header, ...shown, ...(more > 0 ? [`- and ${more} more`] : [])]
}

export function renderChainText(graph: KnowledgeGraph, resolved: ResolvedChain, place: string, notes?: ReadonlyMap<string, UseNotes>, onFilingDay = false): string {
  const leaf = resolved.chain[0]
  const leafName = nameOf(graph.territories.get(leaf)?.name ?? place) || leaf
  const noteOf = (use: EditionUse) => notes?.get(keyOfUse(use))
  const connected = (use: EditionUse) => (noteOf(use)?.connectsBy ?? ['site']).some((factor) => factor !== 'site')
  const by = (role: EditionUse['role']) => resolved.uses.filter((use) => use.role === role && !connected(use))
  const interpretations = by('interpretation')
  const information = by('information').length
  const uncurated = resolved.uses.some((use) => noteOf(use)?.qualifier === 'uncurated')
  const source = uncurated ? "from the platform's records, some read from an uncurated official source (marked)" : "from the platform's reviewed records"
  const lines = [
    `Building law at this site, ${leafName} (${resolved.chain.join(', ')}), on ${resolved.date}${onFilingDay ? FILING_DAY : ''}, ${source}. ${PREAMBLE}`,
    ...section(BINDING_HEADER, by('binding').flatMap((use) => bindingLine(graph, use, resolved.chain, noteOf(use)))),
    ...section('Authority practice here:', by('authority_practice').map((use) => practiceLine(graph, use))),
    ...section(
      'Guidance only (no route makes this edition binding here; cite it as guidance and name the edition that binds):',
      by('guidance').map((use) => guidanceLine(graph, use)),
    ),
    ...(interpretations.length > 0
      ? section('Interpretation:', interpretations.map((use) => interpretationLine(graph, use)))
      : ['Legal commentaries are not available; say so when asked for one.']),
    ...section(
      'Binding by something other than the site:',
      resolved.uses.filter(connected).map((use) => connectedLine(graph, use, noteOf(use) as UseNotes)),
    ),
    ...section(
      'Not determined here (the records cannot name the edition in force on this date; name the law, say its edition is not determined, never assume one):',
      resolved.undetermined.map((entry) => `- ${workName(graph, entry.workId)}: ${UNDETERMINED_REASON[entry.reason]}`),
    ),
    ...(information === 1 ? ['1 other edition is not in force here and is information only.'] : []),
    ...(information > 1 ? [`${information} other editions are not in force here and are information only.`] : []),
  ]
  return lines.join('\n')
}
