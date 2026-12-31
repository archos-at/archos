import type { Translator } from '@/i18n'
import type { ActionMount, StoredAction } from '@/lib/conversations/message-provenance'
import { isTextFileName } from '@/lib/documents/text-file-name'
import { bindAbbreviations, nameForPerson } from './document-names'
import { draftFileName, draftLinkPath } from './draft-links'
import { formatOfFile } from './file-format'
import { asItTurnedOut, isOpenModelCall, openModelWords } from './open-model-words'
import { isConnectorStep, isKnownChange, operationPhrase, outcomeUnclear, pageOfStep } from './workspace-operations'

export type WorkTone = 'ok' | 'running' | 'empty' | 'error' | 'interrupted' | 'incomplete'

export interface WorkParts {
  verb: string
  object: string
  result: string
  tone: WorkTone
  note?: string
  detail?: string
  times?: number
}

export interface WorkFold {
  count: number
  counts: StoredAction['counts']
}

export const SHELF_KEYS: Record<string, string> = {
  project: 'project',
  office: 'office',
  office_shelf: 'office',
  personal: 'personal',
  base: 'base',
  web: 'web',
  session: 'session',
}

export const MAX_READING_RESULT_CHARS = 48

const SEARCHING = new Set<StoredAction['verb']>(['search', 'lookup', 'law', 'web'])

export const breadcrumb = (path: string): string =>
  bindAbbreviations(
    path
      .split(/[\\/]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .join(' › ')
  )

const ANY_QUOTE = /["„“”«»]/
const WRAPPED = /^["„“«](.*)["“”»]$/
const INNER_PAIR = /["„“«]([^"„“”«»]*)["“”»]/g

export function quoteQuery(t: Translator, query: string): string {
  const trimmed = query.trim()
  const wrapped = WRAPPED.exec(trimmed)
  const bare = wrapped && !ANY_QUOTE.test(wrapped[1]) ? wrapped[1].trim() : trimmed
  return bare.replace(INNER_PAIR, (_, inner: string) =>
    t('thinking.work.innerQuote', { text: inner })
  )
}

const REGION_KEYS: Record<string, string> = {
  'oben links': 'topLeft',
  'oben rechts': 'topRight',
  'oben in der Mitte': 'topCenter',
  'unten links': 'bottomLeft',
  'unten rechts': 'bottomRight',
  'unten in der Mitte': 'bottomCenter',
  'in der Mitte links': 'middleLeft',
  'in der Mitte rechts': 'middleRight',
  'in der Seitenmitte': 'pageCenter',
}

export const regionWords = (t: Translator, where: string): string => {
  const key = REGION_KEYS[where.trim()]
  return key ? t(`thinking.look.region.${key}`) : where
}

const isClause = (pages: string): boolean => /^\s*pkt/i.test(pages)

export const firstPage = (pages: string | undefined): number | null => {
  if (!pages || isClause(pages)) return null
  const match = /\d+/.exec(pages)
  const page = match ? Number(match[0]) : 0
  return page >= 1 ? page : null
}

export const pageRange = (pages: string): string => pages.replace(/(\d)\s*-\s*(\d)/g, '$1–$2')

const shelfPhrase = (t: Translator, action: StoredAction): string => {
  const key = action.shelf ? SHELF_KEYS[action.shelf.toLowerCase()] : undefined
  return key ? t(`thinking.work.shelf.${key}`) : ''
}

export interface ActionPlace {
  mount: ActionMount
  folder: string
}

export const actionPlace = (action: StoredAction): ActionPlace | null =>
  action.mount
    ? { mount: action.mount, folder: (action.target ?? '').replace(/^\/+|\/+$/g, '') }
    : null

const bareFolder = (place: ActionPlace): boolean =>
  place.mount === 'project' || place.mount === 'estate'

export const placeLabel = (t: Translator, place: ActionPlace): string => {
  const crumbs = breadcrumb(place.folder)
  if (!place.folder) return t(`thinking.work.place.${place.mount}`)
  return bareFolder(place)
    ? crumbs
    : t('thinking.work.place.folderIn', {
        place: t(`thinking.work.place.crumb.${place.mount}`),
        folder: crumbs,
      })
}

const placedFolder = (t: Translator, place: ActionPlace, form: 'object' | 'in'): string =>
  t('thinking.work.place.folderIn', {
    place: `${t(`thinking.work.place.article.${place.mount}.${form}`)} ${t(`thinking.work.place.crumb.${place.mount}`)}`.trim(),
    folder: breadcrumb(place.folder),
  })

export const placeName = (t: Translator, place: ActionPlace): string => {
  if (!place.folder) return t(`thinking.work.place.${place.mount}`)
  return bareFolder(place) ? breadcrumb(place.folder) : placedFolder(t, place, 'object')
}

export const placeIn = (t: Translator, place: ActionPlace): string => {
  if (!place.folder) return t(`thinking.work.placeIn.${place.mount}`)
  return bareFolder(place)
    ? t('thinking.work.placeIn.folder', { folder: breadcrumb(place.folder) })
    : placedFolder(t, place, 'in')
}

const GLOB_EXTENSION = /^(?:\*\*\/)?\*\.([A-Za-z0-9]{1,5})$/
const GLOB_WORD = /^(?:\*\*\/)?\*([^*?[\]{}/\\]+)\*(?:\.([A-Za-z0-9]{1,5}))?$/

export function namePattern(t: Translator, pattern: string): string {
  const trimmed = pattern.trim()
  const typed = GLOB_EXTENSION.exec(trimmed)
  if (typed) return t('thinking.work.object.namesWhat.ext', { ext: typed[1].toUpperCase() })
  const named = GLOB_WORD.exec(trimmed)
  const word = named?.[1].trim()
  if (named && word) {
    return named[2]
      ? t('thinking.work.object.namesWhat.extWord', { ext: named[2].toUpperCase(), word })
      : t('thinking.work.object.namesWhat.word', { word })
  }
  return t('thinking.work.object.namesWhat.pattern', { query: quoteQuery(t, trimmed) })
}

const REGEX_WORDS = /^[\p{L}\p{N} -]+(?:\|[\p{L}\p{N} -]+)*$/u

export const regexWords = (pattern: string): string[] | null =>
  REGEX_WORDS.test(pattern.trim())
    ? pattern
        .split('|')
        .map((word) => word.trim())
        .filter(Boolean)
    : null

const wordList = (t: Translator, words: readonly string[]): string => {
  const quoted = words.map((word) => t('thinking.work.object.query', { query: word }))
  const last = quoted.pop() ?? ''
  return quoted.length ? `${quoted.join(', ')} ${t('thinking.work.object.or')} ${last}` : last
}

const FOLDED_LETTERS = /[äöüß]|ae|oe|ue|ss/i

const grepObject = (t: Translator, action: StoredAction, place: ActionPlace): string => {
  const words = action.mode === 'regex' && action.query ? regexWords(action.query) : null
  const where = placeName(t, place)
  if (words) {
    const literal = !words.some((word) => FOLDED_LETTERS.test(word))
    return t(literal ? 'thinking.work.object.grepAny' : 'thinking.work.object.grepWords', {
      place: where,
      words: wordList(t, words),
    })
  }
  const query = action.query ? quoteQuery(t, action.query) : ''
  return t(
    action.mode === 'regex' ? 'thinking.work.object.grepRegex' : 'thinking.work.object.grepExact',
    { place: where, query }
  )
}

export type WorkSentenceKind = StoredAction['verb'] | 'grep' | 'glob'

export const sentenceKind = (action: StoredAction): WorkSentenceKind => {
  if (!action.mount) return action.verb
  if (action.verb === 'search' && action.mode !== 'meaning') return 'grep'
  if (action.verb === 'list' && action.query) return 'glob'
  return action.verb
}

const placeVerbAndObject = (
  t: Translator,
  action: StoredAction
): { verb: string; object: string } | null => {
  const place = actionPlace(action)
  if (!place) return null
  switch (sentenceKind(action)) {
    case 'grep':
      return { verb: t('thinking.work.verb.grep'), object: grepObject(t, action, place) }
    case 'glob':
      return {
        verb: t('thinking.work.verb.glob'),
        object: t('thinking.work.object.names', {
          what: namePattern(t, action.query ?? ''),
          place: placeIn(t, place),
        }),
      }
    case 'list':
      return { verb: t('thinking.work.verb.list'), object: placeName(t, place) }
    default:
      return null
  }
}

const searchVerb = (t: Translator, action: StoredAction): string => {
  const mode = action.mode === 'exact' ? 'Exact' : action.mode === 'regex' ? 'Regex' : ''
  return t(`thinking.work.verb.search${mode}${action.target ? 'In' : ''}`)
}

const searchObject = (t: Translator, action: StoredAction): string =>
  action.title?.trim() || (action.target ? breadcrumb(action.target) : shelfPhrase(t, action))

const quotedQuery = (t: Translator, query: string | undefined): string =>
  query ? t('thinking.work.object.query', { query: quoteQuery(t, query) }) : ''

const SEARCHED_FOR = new Set<StoredAction['verb']>(['search', 'law', 'lookup', 'web'])

const searchedFor = (t: Translator, action: StoredAction): string | undefined =>
  SEARCHED_FOR.has(action.verb) && !action.mount ? quotedQuery(t, action.query) || undefined : undefined

export const documentName = (action: Pick<StoredAction, 'title' | 'target'>): string =>
  action.title?.trim() ||
  (action.target && draftLinkPath(action.target) ? draftFileName(action.target) : nameForPerson(action.target)) ||
  ''

const onServer = (t: Translator, action: StoredAction, object: string): string =>
  action.mount === 'server' ? `${object} ${placeIn(t, { mount: 'server', folder: '' })}`.trim() : object

const placeObject = (
  t: Translator,
  target: string,
  pages: string | undefined,
  where?: string
): string => {
  const name = bindAbbreviations(target)
  if (!name) return ''
  if (!pages) return name
  if (isClause(pages))
    return t('thinking.work.object.clause', { target: name, pages: clauseLabel(pages) })
  const range = pageRange(pages)
  if (formatOfFile(target) === 'powerpoint')
    return t('thinking.work.object.slides', { target: name, pages: range, count: /\D/.test(range) ? 2 : 1 })
  return where
    ? t('thinking.work.object.where', { target: name, pages: range, where: regionWords(t, where) })
    : t('thinking.work.object.pages', { target: name, pages: range })
}

const clauseLabel = (pages: string): string => pages.trim().replace(/^(pkt\.?)\s*/i, '$1\u00A0')

const FOLD_KEEPS_VERB = new Set<WorkSentenceKind>(['read', 'look', 'list'])

const FOLDED_KEYS: Record<WorkSentenceKind, string> = {
  grep: 'searches',
  glob: 'nameSearches',
  read: 'documents',
  look: 'documents',
  list: 'folders',
  search: 'searches',
  law: 'lawSearches',
  web: 'webSearches',
  lookup: 'lookupSearches',
  model: 'modelQueries',
  workspace: 'workspaceCalls',
  measure: 'measures',
}

const foldedObject = (t: Translator, action: StoredAction, count: number): string =>
  t(`thinking.work.many.${isOpenModelCall(action) ? 'openModelCalls' : FOLDED_KEYS[sentenceKind(action)]}`, { count })

const verbAndObject = (
  t: Translator,
  action: StoredAction,
  where: string | undefined
): { verb: string; object: string } => {
  const placed = placeVerbAndObject(t, action)
  if (placed) return placed
  const { verb, target } = action
  const pages = isTextFileName(target) && !isClause(action.pages ?? '') ? undefined : action.pages
  const named = documentName(action)
  switch (verb) {
    case 'search':
      return { verb: searchVerb(t, action), object: searchObject(t, action) }
    case 'list':
      return { verb: t('thinking.work.verb.list'), object: target ? breadcrumb(target) : '' }
    case 'read':
      return { verb: t('thinking.work.verb.read'), object: onServer(t, action, placeObject(t, named, pages)) }
    case 'look':
      return { verb: t('thinking.work.verb.look'), object: onServer(t, action, placeObject(t, named, pages, where)) }
    case 'law':
      return { verb: t('thinking.work.verb.law'), object: target ? bindAbbreviations(target) : '' }
    case 'model':
      return named
        ? { verb: t('thinking.work.verb.read'), object: placeObject(t, named, pages) }
        : { verb: t('thinking.work.verb.model'), object: '' }
    case 'lookup':
    case 'web':
      return { verb: t(`thinking.work.verb.${verb}`), object: '' }
    case 'workspace': {
      const named = openModelWords(t, action, 'doing')
      if (named) return { verb: '', object: named }
      const doing = operationPhrase(t, action, 'doing')
      return doing
        ? { verb: '', object: doing }
        : { verb: t('thinking.work.verb.workspace'), object: '' }
    }
    case 'measure':
      return {
        verb: t(
          action.measure?.basis === 'printed'
            ? 'thinking.work.verb.measurePrinted'
            : 'thinking.work.verb.measure'
        ),
        object: placeObject(t, named, pages),
      }
  }
}

const foundOf = (t: Translator, action: StoredAction, counts: StoredAction['counts']): string => {
  const { hits, documents, files, folders, items } = counts ?? {}
  if (action.verb === 'workspace' && items !== undefined)
    return t(isOpenModelCall(action) ? 'thinking.work.found.elements' : 'thinking.work.found.items', { count: items })
  if (action.verb === 'list') {
    if (!action.query && files === 0 && !folders) return t('thinking.work.found.emptyFolder')
    if (action.mount === 'estate' && !action.query && files !== undefined && folders !== undefined)
      return t('thinking.work.found.places', { files, folders })
    if (files !== undefined && folders !== undefined && files > 0 && folders > 0)
      return t('thinking.work.found.listing', { files, folders })
    if (folders !== undefined && folders > 0 && !files)
      return t('thinking.work.found.folders', { count: folders })
    if (files !== undefined) return t('thinking.work.found.files', { count: files })
    if (folders !== undefined) return t('thinking.work.found.folders', { count: folders })
    return ''
  }
  if (action.verb === 'read' || action.verb === 'look') {
    return hits !== undefined ? t('thinking.work.found.passages', { count: hits }) : ''
  }
  if (hits !== undefined) {
    const key = action.mount ? 'hitsFiles' : 'hitsDocuments'
    return documents !== undefined
      ? t(`thinking.work.found.${key}`, { hits, documents })
      : t('thinking.work.found.hits', { count: hits })
  }
  return documents !== undefined ? t('thinking.work.found.documents', { count: documents }) : ''
}

const sameWords = (a: string, b: string): boolean => {
  const bare = (text: string) => bindAbbreviations(text).replace(/["„“”]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
  return bare(a) === bare(b)
}

export function workParts(
  t: Translator,
  called: StoredAction,
  options: { running?: boolean; fold?: WorkFold; where?: string; reading?: string; measured?: string } = {}
): WorkParts {
  const action = asItTurnedOut(called)
  const { running = false, fold, where, reading, measured } = options
  const folded = fold && fold.count > 1 ? fold : undefined
  const named = verbAndObject(t, action, where)
  const countedInWords = folded !== undefined && !isConnectorStep(action) && !action.proposed && !pageOfStep(action)
  const object = countedInWords ? foldedObject(t, action, folded.count) : named.object
  const times = folded && !countedInWords ? { times: folded.count } : {}
  const verb = folded && !FOLD_KEEPS_VERB.has(sentenceKind(action)) ? '' : named.verb
  const asked = folded ? undefined : searchedFor(t, action)
  const detail = asked && sameWords(asked, object) ? undefined : asked
  const parts = {
    ...(object ? { verb, object } : { verb: '', object: t(`thinking.work.fallback.${action.verb}`) }),
    ...(detail ? { detail } : {}),
    ...times,
  }
  if (running) return { ...parts, result: t('thinking.work.running'), tone: 'running' }
  if (action.status === 'running')
    return { ...parts, result: t('thinking.work.interrupted'), tone: 'interrupted' }
  if (action.status === 'error')
    return { ...parts, result: failedResult(t, action), tone: 'error', note: failureNote(t, action) }
  if (action.proposed)
    return { verb: '', object: operationName(t, action), result: t('thinking.work.proposed'), tone: 'ok', ...times }
  if (action.status === 'empty') {
    const result = emptyResult(t, action)
    if (action.incomplete) return { ...parts, ...incomplete(t, result, false) }
    return action.verb === 'measure' && !action.missing
      ? { ...parts, result, tone: 'empty', note: t('thinking.work.noNumberNote') }
      : { ...parts, result, tone: 'empty' }
  }
  const found = foundOf(t, action, folded ? folded.counts : action.counts)
  if (action.incomplete) return { ...parts, ...incomplete(t, found, true) }
  const short = reading && reading.length <= MAX_READING_RESULT_CHARS ? reading : ''
  return { ...parts, result: found || (action.verb === 'look' ? short : '') || (measured ?? ''), tone: 'ok' }
}


const failedWord = (action: StoredAction): 'notOpen' | 'noReply' | 'failed' => {
  if (action.failure === 'not_open') return 'notOpen'
  return action.failure === 'not_answering' || outcomeUnclear(action) ? 'noReply' : 'failed'
}

const failedResult = (t: Translator, action: StoredAction): string => {
  if (action.failure !== 'other_model') return t(`thinking.work.${failedWord(action)}`)
  const open = action.openModel
  return open ? t(`thinking.work.otherModel.${open.link}`, { name: open.name }) : t('thinking.work.otherModel.unnamed')
}

const failureNote = (t: Translator, action: StoredAction): string => {
  if (outcomeUnclear(action)) return t('thinking.work.failure.unclear')
  if (action.failure === 'other_model') return t(`thinking.work.failure.otherModel.${action.openModel?.link ?? 'other_project'}`)
  if (!action.failure) return t(isOpenModelCall(action) ? 'thinking.work.failure.openModel' : 'thinking.work.failedNote')
  if (action.failure === 'misfit' && isKnownChange(action)) return t('thinking.work.failure.misfitChange')
  return t(`thinking.work.failure.${action.failure === 'unclear' ? 'unreachable' : action.failure}`)
}

export const operationName = (t: Translator, action: StoredAction): string =>
  operationPhrase(t, action, 'name') ?? t('thinking.work.someChange')

const emptyResult = (t: Translator, action: StoredAction): string => {
  if (action.missing) return t('thinking.work.notFound')
  if (action.verb === 'measure') return t('thinking.work.noNumber')
  if (isOpenModelCall(action)) return t('thinking.work.noElement')
  if (sentenceKind(action) === 'glob') return t('thinking.work.noFile')
  if (!SEARCHING.has(action.verb)) return t('thinking.work.nothingFound')
  const searched = action.counts?.searched
  if (!searched) return t('thinking.work.noHit')
  return t(action.mount ? 'thinking.work.noHitInFiles' : 'thinking.work.noHitIn', { count: searched })
}

const incomplete = (
  t: Translator,
  found: string,
  hit: boolean
): Pick<WorkParts, 'result' | 'tone' | 'note'> => ({
  result: found || t('thinking.work.incomplete'),
  tone: 'incomplete',
  note: t(hit ? 'thinking.work.incompleteNote.hits' : 'thinking.work.incompleteNote.noHit'),
})

export function settledHead(t: Translator, action: StoredAction, name?: string): string {
  if (action.proposed) return t('thinking.work.proposedHead', { name: operationName(t, action) })
  const done = operationPhrase(t, action, 'done')
  if (done && !name) return openModelWords(t, action, 'done') ?? done
  const parts = workParts(t, action)
  const searched = SEARCHED_FOR.has(action.verb) && !action.mount
  const object = name || (parts.verb && !searched ? parts.object : '')
  return object
    ? t(`thinking.work.done.${sentenceKind(action)}`, { name: object })
    : t(`thinking.work.doneFallback.${action.verb}`)
}

export const workPartsText = (parts: WorkParts): string => {
  const head = [parts.verb, parts.object].filter(Boolean).join(' ')
  const said = parts.result ? `${head}: ${parts.result}` : head
  const noted = parts.tone === 'incomplete' && parts.note ? `${said} (${parts.note})` : said
  return parts.detail ? `${noted} – ${parts.detail}` : noted
}
