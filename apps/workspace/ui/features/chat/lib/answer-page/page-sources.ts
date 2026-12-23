import type { ListItem, PhrasingContent } from 'mdast'
import { conversationHref, hrefAtPassage, hrefOfDocument } from '@/features/documents/pages/lib/page-place'
import { writeMarkdown } from '@/features/documents/pages/lib/page-syntax'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { getStoreTranslator } from '@/i18n/store-translator'
import { citedPlace } from '@/lib/pages/cited-place'
import type { Shelf } from '@/lib/source-kinds'
import { outsideCode } from '@/lib/text/outside-code'
import { writtenCitation } from '@/lib/text/page-citations'
import { listedSources, sourceLabel, sourceTitle, type ListedSource } from '@/shared/citation-sources'
import { documentProjectId } from '../../components/source-preview/citation-label'
import { loadSourcePreviewIndex, type SourcePreviewIndex } from '../../components/source-preview/source-preview-index'
import type { AnswerSourceLabels } from '../answer-markdown'
import { CITATION_PARAM, citedFileName, encodeCitationLink, isHttpUrl, openAtLocus, referencesByNumber, resolveCitationTarget, type CitationRef, type CitedDocument } from '../citations'
import { wordsBehind } from './words-behind'

export interface AnswerPlace {
  /** Null while the server does not hold the chat yet, so no link can lead there. */
  conversationId: string | null
  projectId: string | null
}

const CLAUSE_PATH = ' › '
const CLAUSE_NUMBER = /^\d+(?:\.\d+)*[a-z]?(?![\w.]*\d)/
const NOTHING_STORED: SourcePreviewIndex = { storedDocuments: [], baseCorpusFiles: [] }

const IN_THE_CHAT_ONLY: ReadonlySet<Shelf> = new Set<Shelf>(['session', 'base'])

function inChat(ref: CitationRef, { conversationId, projectId }: AnswerPlace): string | null {
  return conversationId ? `${conversationHref(conversationId, projectId)}&${CITATION_PARAM}=${encodeCitationLink(ref)}` : null
}

type StoredAt =
  | { readonly document: string; readonly href: string | null }
  | { readonly url: string }
  | { readonly href: string | null }

const isAddress = (url: string | undefined): url is string => url !== undefined && isHttpUrl(url)
const A_FILE_OF_THE_BASE = /\.pdf$/i

async function whereItLies(ref: CitationRef, place: AnswerPlace): Promise<StoredAt> {
  const { document, locus } = ref
  if (isAddress(document.url)) return { url: document.url }
  const { storedDocumentId, shelf } = document
  const projectId = documentProjectId(document, place.projectId)
  const stored = (id: string, lies: Shelf, passage: { page?: number; highlight?: string }): StoredAt => ({
    document: id,
    href: hrefAtPassage(hrefOfDocument({ scope: lies, projectId: lies === 'project' ? projectId : null }, id), passage),
  })
  if (shelf === 'personal' && storedDocumentId) {
    const cited = openAtLocus(document, locus)
    return stored(storedDocumentId, shelf, { page: cited?.page, highlight: cited?.snippet })
  }
  const fileName = citedFileName(document)
  const index = await loadSourcePreviewIndex(projectId, place.conversationId, { fileName, storedDocumentId: storedDocumentId ?? null }).catch(() => NOTHING_STORED)
  const target = resolveCitationTarget(document, { ...index, locus })
  if ('url' in target) return { url: target.url }
  if ((target.kind === 'document' || target.kind === 'download') && target.document.type === 'stored') {
    const { id } = target.document
    const lies = index.storedDocuments.find((row) => row.id === id)?.shelf ?? 'project'
    if (!IN_THE_CHAT_ONLY.has(lies)) return stored(id, lies, target.kind === 'document' ? { page: target.page, highlight: target.snippet } : {})
  }
  const published = document.line?.public_url
  const address = isAddress(published) ? published : inChat(ref, place)
  if (storedDocumentId && shelf !== undefined && !IN_THE_CHAT_ONLY.has(shelf)) return { document: storedDocumentId, href: address }
  if (shelf === 'base' && fileName !== null && A_FILE_OF_THE_BASE.test(fileName)) return { document: fileName, href: address }
  return isAddress(published) ? { url: published } : { href: address }
}

const hrefOf = (lies: StoredAt): string | null => ('url' in lies ? lies.url : lies.href)

const isOnThePage = (url: string): boolean => url.startsWith('https://')

const MARKER = /(?<!\\)[^\S\n]*\[(\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*)\](?!\()/g
const RANGE = /(\d{1,3})\s*[–-]\s*(\d{1,3})/g
const LONGEST_RANGE = 20
const BLANKS_BEFORE = /^[^\S\n]*/
const HIDES_WHAT_FOLLOWS = /[:\\]$/
const SENTENCE_START = /(?<=[.!?])\s+(?=\p{Lu})/u

function numbersIn(marker: string): number[] {
  const spelled = marker.replace(RANGE, (whole, first: string, last: string) => {
    const length = Number(last) - Number(first)
    return length > 0 && length <= LONGEST_RANGE ? Array.from({ length: length + 1 }, (_, at) => Number(first) + at).join(',') : whole
  })
  return [...new Set((spelled.match(/\d+/g) ?? []).map(Number))]
}

function markedNumbers(text: string): Set<number> {
  const numbers = new Set<number>()
  outsideCode(text, (words) => {
    for (const [, marker = ''] of words.matchAll(MARKER)) for (const number of numbersIn(marker)) numbers.add(number)
    return words
  })
  return numbers
}

type Placed = (claim: string) => string

function citedInText(ref: CitationRef, lies: StoredAt, untitled: string): Placed {
  const { document } = ref
  const locus = openAtLocus(document, ref.locus)
  const heading = locus?.clause?.split(CLAUSE_PATH).at(-1)?.trim() || null
  const clause = heading && (CLAUSE_NUMBER.exec(heading)?.[0] ?? heading)
  const page = locus?.page ?? null
  const title = sourceTitle(document, untitled)
  const label = [title, ...citedPlace({ page, clause: clause && !title.includes(clause) ? clause : null }, getStoreTranslator(pagesCopy))].join(', ')
  const href = hrefOf(lies)
  const source = 'document' in lies ? { document: lies.document, url: null } : href !== null && isOnThePage(href) ? { document: null, url: href } : null
  if (source === null) {
    const named = writeMarkdown({ type: 'paragraph', children: [href ? { type: 'link', url: href, children: [{ type: 'text', value: label }] } : { type: 'text', value: label }] })
    return () => ` (${named.trim()})`
  }
  const isPrivate = document.shelf === 'personal'
  const passage = isPrivate || locus?.reading ? '' : (locus?.snippet ?? '')
  return (claim) => writtenCitation({ label, ...source, page, clause, quote: passage ? wordsBehind(claim, passage) : null })
}

const claimIn = (line: string): string => (line.replace(MARKER, ' ').trim().split(SENTENCE_START).at(-1) ?? '')

export interface SourcedText {
  text: string
  /** The sources the text names nowhere, as a list, each one a link where one can lead there. */
  list: string
}

/** The text of an answer with each source behind the words it proves, where the chat shows a number. */
export async function withSourcesInPlace(text: string, documents: CitedDocument[], place: AnswerPlace, { untitled }: Pick<AnswerSourceLabels, 'untitled'>): Promise<SourcedText> {
  const marked = markedNumbers(text)
  const refs = [...referencesByNumber(documents)].filter(([number]) => marked.has(number))
  const placed = new Map(await Promise.all(refs.map(async ([number, ref]) => [number, citedInText(ref, await whereItLies(ref, place), untitled)] as const)))
  const cited = outsideCode(text, (words) =>
    words.replace(MARKER, (whole: string, marker: string, at: number) => {
      const sources = numbersIn(marker).flatMap((number) => placed.get(number) ?? [])
      if (sources.length === 0) return whole
      const before = words.slice(0, at)
      const claim = claimIn(before)
      const blanks = BLANKS_BEFORE.exec(whole)?.[0] || (HIDES_WHAT_FOLLOWS.test(before) ? ' ' : '')
      return `${blanks}${sources.map((source) => source(claim)).join('')}`
    })
  )
  const unnamed = listedSources(documents).filter(({ number }) => number === undefined || !placed.has(number))
  return { text: cited, list: await sourcesText(unnamed, place, untitled) }
}

async function sourcesText(sources: readonly ListedSource[], place: AnswerPlace, untitled: string): Promise<string> {
  if (sources.length === 0) return ''
  const items = await Promise.all(
    sources.map(async ({ ref }): Promise<ListItem> => {
      const label = sourceLabel(ref, { untitled })
      const title = sourceTitle(ref.document, untitled)
      const named = label.startsWith(title) ? title : label
      const href = hrefOf(await whereItLies(ref, place))
      const words: PhrasingContent[] = [
        href ? { type: 'link', url: href, children: [{ type: 'text', value: named }] } : { type: 'text', value: named },
        ...(label === named ? [] : [{ type: 'text' as const, value: label.slice(named.length) }]),
      ]
      return { type: 'listItem', spread: false, children: [{ type: 'paragraph', children: words }] }
    })
  )
  return writeMarkdown({ type: 'list', ordered: false, spread: false, children: items })
}
