import type { Translator } from '@/i18n'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { isTextFileName } from '@/lib/documents/text-file-name'
import {
  citationNumbers,
  citedLoci,
  isCited,
  locusNumbers,
  oibDocumentKey,
  type CitedDocument,
} from './citations'
import { bindAbbreviations, documentEdition, documentShortName, nameForPerson } from './document-names'
import { isReadingOperation } from './reading-operations'
import { joinedSteps, type FailedSteps } from './failed-steps'
import { retrievalRounds } from './retrieval-rounds'
import { ownSteps, subagentRounds } from './subagents'
import { OPEN_WORK_STATUS } from './turn-event-keys'
import {
  allRows,
  isInterrupted,
  prefetchRounds,
  roundGist,
  withActionRounds,
  workRounds,
  type WorkRound,
  type WorkRow,
} from './work-list'
import {
  actionPlace,
  breadcrumb,
  documentName,
  namePattern,
  operationName,
  SHELF_KEYS,
  placeIn,
  placeLabel,
  quoteQuery,
  sentenceKind,
  workParts,
} from './work-sentence'
import { isConnectorStep, isKnownChange, operationWording, outcomeUnclear } from './workspace-operations'

const TOKEN = String.raw`(?:\d+[a-z]?(?:\.\d+[a-z]?)*\.?|[a-z](?:\.\d+)*)`
const NAMED = String.raw`(?:(?:Art|Tab|Abb|Anh|Abs|Pkt|lit|Z)\.\s*|(?:Artikel|Tabelle|Tab|Abbildung|Anhang|Anlage|Absatz|Punkt|Ziffer|Z|Kapitel|Abschnitt)\s+)${TOKEN}`
const PARAGRAPH = String.raw`§{1,2}\s*\d+[a-z]?(?:\s+(?:Abs\.|Absatz)\s*\d+[a-z]?)?(?:\s+(?:Z\.?|Ziffer)\s*\d+)?(?:\s+lit\.\s*[a-z])?`
const POINT = String.raw`(?:[a-z]\.)?\d+(?:\.\d+)*[a-z]?\.?`
const ADDRESS = new RegExp(`^(?:${PARAGRAPH}|${NAMED}|${POINT})$`, 'i')
const NUMBERED_HEADING = /^(\d+(?:\.\d+)+)\.?\s+\p{L}/u
const NO_ADDRESS = /^(?:\d{4}|0|(?:Pkt\.|Punkt)\s*0)$/i

export const addressOf = (clause: string | undefined): string | undefined => {
  const text = clause?.trim().replace(/\s+/g, ' ')
  if (!text) return undefined
  const heading = NUMBERED_HEADING.exec(text)
  const candidate = heading ? heading[1]! : text
  if (NO_ADDRESS.test(candidate) || !ADDRESS.test(candidate)) return undefined
  return candidate
}

const addressLabel = (t: Translator, address: string): string =>
  new RegExp(`^${POINT}$`, 'i').test(address) ? t('thinking.node.basis.clause', { clause: address.replace(/\.$/, '') }) : address

const pageRuns = (pages: readonly number[]): number[][] => {
  const sorted = [...new Set(pages)].sort((a, b) => a - b)
  const runs: number[][] = []
  for (const page of sorted) {
    const last = runs.at(-1)
    if (last && page === last.at(-1)! + 1) last.push(page)
    else runs.push([page])
  }
  return runs
}

const runLabel = (run: readonly number[]): string =>
  run.length === 1 ? String(run[0]) : `${run[0]}\u2013${run.at(-1)}`

const MAX_PAGE_RUNS = 3

const pageLabel = (t: Translator, pages: readonly number[]): string => {
  const runs = pageRuns(pages)
  if (runs.length === 0) return ''
  if (runs.length === 1 && runs[0]!.length === 1) return t('thinking.node.basis.page', { page: runs[0]![0]! })
  const shown = runs.slice(0, MAX_PAGE_RUNS)
  const hidden = runs.slice(MAX_PAGE_RUNS).reduce((count, run) => count + run.length, 0)
  const ranges = shown.map(runLabel).join(', ')
  return hidden > 0
    ? `${t('thinking.node.basis.pages', { pages: ranges })} ${t('thinking.node.basis.more', { count: hidden })}`
    : t('thinking.node.basis.pages', { pages: ranges })
}

const MAX_ADDRESSES = 2

const TRACE_LOCUS = /^(?:Pkt\.\s*(.+?)\s+)?p\.\s*(\d+)$/
const TRACE_READING = /^([a-z][a-z_-]*)(?:\s*·\s*(.*))?$/
const TRACE_PAGE = /^p\.\s*(\d+)$/
const IDENTIFIER = /^[A-Za-z][A-Za-z_]*$/

const readingPlace = (t: Translator, rest: string, printed: boolean): string => {
  const page = TRACE_PAGE.exec(rest)
  if (page) return !printed ? '' : t('thinking.node.basis.page', { page: Number(page[1]) })
  return IDENTIFIER.test(rest) ? '' : rest
}

export const locusLabel = (t: Translator, detail: string, fileName?: string): string => {
  const text = detail.trim()
  const printed = !isTextFileName(fileName)
  const match = TRACE_LOCUS.exec(text)
  if (match) {
    const [, clause, page] = match
    const address = clause ? addressOf(clause) : undefined
    const where = address ? addressLabel(t, address) : ''
    return [where, printed && t('thinking.node.basis.page', { page: Number(page) })].filter(Boolean).join(' · ')
  }
  const reading = TRACE_READING.exec(text)
  if (!reading) return text
  const [, operation, rest = ''] = reading
  const what = isReadingOperation(operation) ? t(`thinking.node.basis.reading.${operation}`) : ''
  return [what, readingPlace(t, rest.trim(), printed)].filter(Boolean).join(' · ')
}

export const documentLocation = (t: Translator, doc: CitedDocument): string | undefined => {
  const loci = isCited(doc) ? citedLoci(doc) : doc.loci
  const addresses = [...new Set(loci.flatMap((locus) => {
    const address = addressOf(locus.clause)
    return address ? [addressLabel(t, address)] : []
  }))]
  const pages = loci.flatMap((locus) => (typeof locus.page === 'number' ? [locus.page] : []))
  const named = addresses.slice(0, MAX_ADDRESSES)
  if (addresses.length > MAX_ADDRESSES) named.push(t('thinking.node.basis.more', { count: addresses.length - MAX_ADDRESSES }))
  const parts = [named.join(', '), pageLabel(t, pages)]
  const label = parts.filter(Boolean).join(' · ')
  return label || undefined
}

export const documentLocationDetail = (t: Translator, doc: CitedDocument): string | undefined => {
  const loci = isCited(doc) ? citedLoci(doc) : doc.loci
  const lines = loci.flatMap((locus) => {
    const parts = [
      locusNumbers(locus).length > 0 ? `[${locusNumbers(locus).join(', ')}]` : '',
      typeof locus.page === 'number' ? t('thinking.node.basis.page', { page: locus.page }) : '',
      locus.clause?.trim() && locus.clause.trim() !== '0' ? locus.clause.trim() : '',
    ].filter(Boolean)
    return parts.length > 0 ? [parts.join(' · ')] : []
  })
  const unique = [...new Set(lines)]
  return unique.length > 0 ? unique.join('\n') : undefined
}

export interface BasisLine {
  numbers: number[]
  text: string
}

export const cardName = (doc: CitedDocument): string => {
  const name = doc.fileName ?? doc.title
  return [documentShortName(name, doc.title), documentEdition(name, doc.title)]
    .filter(Boolean)
    .join(', ')
}

export const adoptingAct = (doc: Pick<CitedDocument, 'line'>): string | undefined => {
  const line = doc.line
  if (line?.role !== 'binding' || !line.route) return undefined
  const designation = line.route.designation?.trim()
  const provision = line.route.provision?.trim()
  if (!provision) return designation || undefined
  if (!designation || provision.includes(designation)) return provision
  return `${designation}, ${provision}`
}


const CHECK_DUE = new Set(['check_overdue', 'unchecked_since'])

const dayOf = (t: Translator, value: string | null | undefined): string | undefined => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '')
  return match ? t('thinking.node.basis.date', { year: match[1], month: match[2], day: match[3] }) : undefined
}

const checkState = (t: Translator, doc: CitedDocument): string[] => {
  const B = 'thinking.node.basis.'
  const labels = doc.line?.role_labels ?? []
  const states: string[] = []
  if (labels.includes('uncurated_source')) states.push(t(`${B}uncurated`))
  if (labels.some((label) => CHECK_DUE.has(label))) {
    const last = dayOf(t, doc.line?.last_checked_at)
    states.push(last ? t(`${B}checkedOn`, { date: last }) : t(`${B}unchecked`))
  }
  return states
}

const basisLine = (t: Translator, doc: CitedDocument): BasisLine => {
  const act = adoptingAct(doc)
  const since = act ? dayOf(t, doc.line?.role_since) : undefined
  const B = 'thinking.node.basis.'
  const record = act && [since ? t(`${B}bindingSince`, { act, since }) : t(`${B}binding`, { act }), ...checkState(t, doc)]
  const name = record ? t(`${B}withRecord`, { name: cardName(doc), record: record.join(', ') }) : cardName(doc)
  const text = [name, documentLocation(t, doc)].filter(Boolean).join(', ')
  return { numbers: citationNumbers(doc), text }
}

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

const editionsAgree = (stated: string | undefined, card: string | undefined): boolean => {
  if (!stated || !card) return true
  const numbers: readonly string[] = card.match(/\d+/g) ?? []
  return (stated.match(/\d+/g) ?? []).every((n) => numbers.includes(n))
}

export const cardForTarget = (
  target: string,
  cards: readonly CitedDocument[]
): CitedDocument | undefined => {
  const leaf = target.split(/[\\/›]+/).at(-1)?.trim() ?? ''
  if (!leaf) return undefined
  const short = documentShortName(leaf)
  const oib = oibDocumentKey(leaf)
  return (
    cards.find((doc) => [doc.fileName, doc.title].some((name) => name && sameName(name, leaf))) ??
    cards.find((doc) => sameName(documentShortName(doc.fileName ?? doc.title, doc.title), short)) ??
    (oib
      ? cards.find(
          (doc) =>
            (oibDocumentKey(doc.fileName) === oib || oibDocumentKey(doc.title) === oib) &&
            editionsAgree(
              documentEdition(leaf),
              documentEdition(doc.fileName ?? doc.title, doc.title)
            )
        )
      : undefined)
  )
}

export interface BasisLines {
  law: BasisLine[]
  evidence: BasisLine[]
}

export function basisLines(t: Translator, cards: readonly CitedDocument[]): BasisLines {
  const cited = cards
    .filter(isCited)
    .sort((a, b) => (citationNumbers(a)[0] ?? Infinity) - (citationNumbers(b)[0] ?? Infinity))
  return {
    law: cited.filter((doc) => doc.kind === 'building_law').map((doc) => basisLine(t, doc)),
    evidence: cited.filter((doc) => doc.kind !== 'building_law').map((doc) => basisLine(t, doc)),
  }
}

const TARGET_VERBS: ReadonlySet<string> = new Set(['list', 'read', 'look'])

const callNoun = (t: Translator, action: StoredAction): string => {
  if (isConnectorStep(action) && action.title && action.connectorTool)
    return t('thinking.node.basis.callConnectorTool', { connector: action.title, tool: action.connectorTool })
  if (isConnectorStep(action))
    return action.title
      ? t('thinking.node.basis.callConnector', { connector: action.title })
      : t('thinking.node.basis.call.connector')
  const place = action.verb === 'read' || action.verb === 'look' ? null : actionPlace(action)
  if (place) {
    const kind = sentenceKind(action)
    const where = placeIn(t, place)
    if (kind === 'grep' && action.mode === 'regex' && action.query)
      return t('thinking.node.basis.callPlacePattern', {
        place: where,
        query: quoteQuery(t, action.query),
      })
    const call = t(`thinking.node.basis.call.${kind}`)
    return action.query
      ? t('thinking.node.basis.callPlaceQuery', {
          call,
          place: where,
          query: quoteQuery(t, action.query),
        })
      : t('thinking.node.basis.callPlace', { call, place: where })
  }
  const call = t(`thinking.node.basis.call.${action.verb}`)
  const target = action.verb === 'list' ? breadcrumb(action.target ?? '') : documentName(action)
  if (TARGET_VERBS.has(action.verb) && target)
    return t('thinking.node.basis.callTarget', { call, target })
  if (action.query)
    return t('thinking.node.basis.callQuery', { call, query: quoteQuery(t, action.query) })
  return call
}

const openPoint = (
  t: Translator,
  row: WorkRow,
  cards: readonly CitedDocument[]
): string | null => {
  const interrupted = isInterrupted(row)
  if (row.running || (!interrupted && row.action.status !== 'error' && row.action.status !== 'empty'))
    return null
  const card = row.action.target ? cardForTarget(row.action.target, cards) : undefined
  const action = card ? { ...row.action, title: cardName(card) } : row.action
  if (outcomeUnclear(action)) return t('thinking.node.basis.openUnclear', { name: operationName(t, action) })
  if (action.failure === 'not_open') return t('thinking.node.basis.openModelNotOpen')
  if (action.failure === 'other_model')
    return action.openModel
      ? t(`thinking.node.basis.openOtherModel.${action.openModel.link}`, { name: action.openModel.name })
      : t('thinking.node.basis.openOtherModel.unnamed')
  if (action.failure === 'not_answering') return t('thinking.node.basis.openModelNotAnswering')
  if (action.failure === 'misfit')
    return isKnownChange(action)
      ? t('thinking.node.basis.openMisfitChange', { name: operationName(t, action) })
      : t('thinking.node.basis.openMisfit', { call: callNoun(t, action) })
  if (action.status === 'error' && operationWording(action) && !isConnectorStep(action))
    return t('thinking.node.basis.openFailedOperation', { name: operationName(t, action) })
  if (action.status === 'error') return t('thinking.node.basis.openFailed', { call: callNoun(t, action) })
  if (interrupted) return t('thinking.node.basis.openInterrupted', { call: callNoun(t, action) })
  if (action.incomplete)
    return t('thinking.node.basis.openIncomplete', { call: callNoun(t, action) })
  const missing = missingName(t, action)
  if (missing)
    return t(
      action.verb === 'read'
        ? 'thinking.node.basis.openNotFoundDocument'
        : 'thinking.node.basis.openNotFoundFolder',
      { name: missing }
    )
  const place = actionPlace(action)
  const kind = sentenceKind(action)
  if (place && action.query && kind === 'grep')
    return t('thinking.node.basis.openNoHitPlace', { call: callNoun(t, action) })
  if (place && action.query && kind === 'glob')
    return t('thinking.node.basis.openNoFile', {
      place: placeIn(t, place),
      what: namePattern(t, action.query),
    })
  const { query, target } = action
  if (!query) {
    const parts = workParts(t, action)
    return t('thinking.node.basis.openEmpty', {
      what: [parts.verb, parts.object].filter(Boolean).join(' '),
    })
  }
  const quoted = quoteQuery(t, query)
  if (target)
    return t('thinking.node.basis.openNoHitIn', {
      target: card ? cardName(card) : searchedIn(action),
      query: quoted,
    })
  const shelfKey = row.action.shelf ? SHELF_KEYS[row.action.shelf.toLowerCase()] : undefined
  return shelfKey
    ? t('thinking.node.basis.openNoHitShelf', {
        shelf: t(`thinking.work.shelf.${shelfKey}`),
        query: quoted,
      })
    : t('thinking.node.basis.openNoHit', { query: quoted })
}

const missingName = (t: Translator, action: StoredAction): string | null => {
  if (!action.missing) return null
  if (action.verb === 'read') return nameForPerson(action.target)
  const place = actionPlace(action)
  return place ? placeLabel(t, place) : null
}

type SearchPlace = 'kb' | 'web' | 'law'

const SEARCHED: Partial<Record<StoredAction['verb'], SearchPlace>> = {
  search: 'kb',
  lookup: 'kb',
  law: 'law',
  web: 'web',
}

const foundIn = ({ origin }: CitedDocument): SearchPlace | undefined =>
  origin === 'kb' || origin === 'web' ? origin : origin ? 'law' : undefined

const searchedIn = (action: StoredAction): string =>
  SEARCHED[action.verb] === 'kb' ? breadcrumb(action.target ?? '') : bindAbbreviations(action.target ?? '')

const sameShelf = (action: StoredAction, doc: CitedDocument): boolean => {
  const wanted = action.shelf ? SHELF_KEYS[action.shelf.toLowerCase()] : undefined
  return !wanted || !doc.shelf || wanted === doc.shelf
}

const answerRestsOn = (action: StoredAction, cited: readonly CitedDocument[]): boolean => {
  const place = SEARCHED[action.verb]
  return Boolean(place) && cited.some((doc) => foundIn(doc) === place && sameShelf(action, doc))
}

const queryWords = (query: string | undefined): string[] =>
  (query ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 4)

const askedAgain = (action: StoredAction, rows: readonly WorkRow[]): boolean => {
  const asked = new Set(
    rows
      .filter((other) => other.action.verb === action.verb && other.action.status === 'ok')
      .flatMap((other) => queryWords(other.action.query))
  )
  const words = queryWords(action.query)
  return words.length > 0 && words.every((word) => asked.has(word))
}

const bindingNames = (action: StoredAction, cited: readonly CitedDocument[]): boolean => {
  const target = action.target?.trim()
  if (SEARCHED[action.verb] !== 'law' || !target) return false
  return cited.some((doc) => {
    const provision = doc.line?.role === 'binding' ? doc.line.route?.provision?.trim() : undefined
    return provision ? target.includes(provision) : false
  })
}

const settledBy = (row: WorkRow, rows: readonly WorkRow[], cited: readonly CitedDocument[]): boolean => {
  const { action } = row
  if (isInterrupted(row) || action.incomplete || action.missing) return false
  if (action.status !== 'empty' && action.status !== 'error') return false
  return (askedAgain(action, rows) && answerRestsOn(action, cited)) || bindingNames(action, cited)
}

export function openPoints(
  t: Translator,
  rounds: readonly WorkRound[],
  cards: readonly CitedDocument[] = []
): string[] {
  const all = rounds.flatMap(allRows)
  const cited = cards.filter(isCited)
  const rows = all.filter((row) => !row.recovered && !settledBy(row, all, cited))
  const ordered = [
    ...rows.filter((row) => row.action.status === 'error'),
    ...rows.filter((row) => row.action.status === 'empty' || isInterrupted(row)),
  ]
  return [...new Set(ordered.flatMap((row) => openPoint(t, row, cards) ?? []))]
}

export interface DerivationOverview {
  steps: number
  cited: number
  failed: number
  failedBy: FailedSteps
  open: number
  nothingWorked: boolean
  researched: boolean
  readOpenWork: boolean
  single: WorkRow | null
}

const ASK_USER_TOOL = 'ask_user'

export function derivationOverview(
  all: readonly StoredThinkingStep[],
  cards: readonly CitedDocument[]
): DerivationOverview {
  const steps = ownSteps(all)
  const delegated = subagentRounds(all)
  const work = workRounds(steps)
  const prefetch = prefetchRounds(steps)
  const rounds = withActionRounds(retrievalRounds(steps), steps).filter(
    (round) => !prefetch.has(round.index)
  )
  const rows = [...work, ...delegated].flatMap(allRows)
  const settled = rows.filter((row) => !row.running && !row.recovered)
  const only = rows.length === 1 && !rows[0].fold ? rows[0] : null
  const gists = new Map(work.map((round) => [round.round, roundGist(round)]))
  const drawn = rounds.map((round) => gists.get(round.index))
  const delegatedCalls = delegated.reduce((total, round) => total + roundGist(round).calls, 0)
  const cited = cards.filter(isCited).length
  return {
    steps: drawn.reduce((total, gist) => total + (gist?.calls ?? 1), delegatedCalls),
    cited,
    failed: drawn.reduce((total, gist) => total + (gist?.failed ?? 0), 0),
    failedBy: joinedSteps(drawn.map((gist) => gist?.failedBy)),
    open: drawn.reduce((total, gist) => total + (gist?.misses ?? 0), 0),
    nothingWorked:
      cited === 0 && settled.some((row) => row.action.status === 'error') && !settled.some((row) => row.action.status === 'ok'),
    researched:
      cards.length > 0 ||
      rounds.length > 0 ||
      prefetch.size > 0 ||
      all.some((step) => step.kind === 'look' || step.kind === 'sources' || (step.kind === 'tool' && step.tool !== ASK_USER_TOOL)),
    readOpenWork: steps.some((step) => step.kind === 'status' && step.turnEvent?.key === OPEN_WORK_STATUS),
    single:
      only &&
      !only.running &&
      only.action.status === 'ok' &&
      rounds.length === 1 &&
      cards.length <= 1
        ? only
        : null,
  }
}
