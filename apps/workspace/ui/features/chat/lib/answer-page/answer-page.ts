import type { Heading, Nodes } from 'mdast'
import { answerExportCopy } from '@/i18n/namespaces/answer-export'
import { chatCopy } from '@/i18n/namespaces/chat'
import { getStoreTranslator } from '@/i18n/store-translator'
import type { Translator } from '@/i18n/translate'
import { splitReportSources } from '@/features/layout/report-sources'
import { escapeInline } from '@/lib/text/markdown-escape'
import { stripDirectives, type StripOptions } from '@/lib/text/answer-directives'
import { stripCardMarkers, viewCardLabels } from '@/lib/text/card-markers'
import { pageTree } from '@/lib/text/page-tree'
import type { AnswerCard } from '@/shared/cards/schemas'
import type { AnswerSourceLabels } from '../answer-markdown'
import type { CitedDocument } from '../citations'
import { cardText } from '@/features/cards/lib/card-text'
import { withSourcesInPlace, type AnswerPlace } from './page-sources'
import { answerPageTitle, titleOfHeading } from './page-title'

export interface KeptAnswer {
  question: string | null
  /** The short answer the chat shows above the text. */
  lead?: string
  body: string
  cards?: readonly (AnswerCard | undefined)[]
  documents: CitedDocument[]
  sourceLabels: AnswerSourceLabels
  strip?: StripOptions
  place: AnswerPlace
}

export interface AnswerPage {
  title: string
  markdown: string
}

const SECTION_LEVEL = 2
const DEEPEST_LEVEL = 6

const blocksOf = (parts: readonly string[]): string =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n')

function cardWords(card: unknown): string {
  const t = getStoreTranslator(answerExportCopy)
  const tChat = getStoreTranslator(chatCopy)
  const words: Translator = (key, vars) => (key === 'liveCard' ? tChat('answerPage.liveCard') : t(key, vars))
  return cardText(card, words)
}

/** Each card's content where the answer places it, and below the text where it places none. */
function withCards(prose: string, cards: readonly (AnswerCard | undefined)[]): string {
  const placed = new Set<number>()
  const labels = viewCardLabels(cards)
  const text = stripCardMarkers(prose, (number) => {
    placed.add(number)
    const words = labels?.(number) ?? cardWords(cards[number - 1])
    return words ? `\n${words}\n` : undefined
  })
  return blocksOf([text, ...cards.flatMap((card, at) => (placed.has(at + 1) ? [] : [cardWords(card)]))])
}

function headingsIn(node: Nodes): Heading[] {
  if (node.type === 'heading') return [node]
  return 'children' in node ? node.children.flatMap(headingsIn) : []
}

const startOf = (node: Nodes): number => node.position?.start.offset ?? 0
const endOf = (node: Nodes): number => node.position?.end.offset ?? 0

function withoutOpeningTitle(text: string, title: string): string {
  const { source, tree } = pageTree(text)
  const [first] = tree.children
  return first?.type === 'heading' && titleOfHeading(first) === title ? source.slice(endOf(first)).trimStart() : text
}

function headingsBelow(level: number, text: string): string {
  const { source, tree } = pageTree(text)
  const headings = headingsIn(tree)
  const deeper = Math.max(0, level + 1 - Math.min(...headings.map(({ depth }) => depth)))
  if (deeper === 0) return text
  return headings.reduceRight((written, heading) => {
    const [first, last] = [heading.children.at(0), heading.children.at(-1)]
    const words = first && last ? source.slice(startOf(first), endOf(last)).replace(/\s*\n\s*/g, ' ') : ''
    const marks = '#'.repeat(Math.min(DEEPEST_LEVEL, heading.depth + deeper))
    return `${written.slice(0, startOf(heading))}${marks} ${words}${written.slice(endOf(heading))}`
  }, source)
}

interface AnswerParts {
  title: string
  text: string
  sources: string
  sourcesHeading: string
}

async function partsOf({ question, lead = '', body, cards = [], documents, sourceLabels, strip, place }: KeptAnswer): Promise<AnswerParts> {
  const split = documents.length > 0 ? splitReportSources(body, { unnumbered: true }) : { body, heading: null }
  const prose = stripDirectives(split.body, strip)
  const title = answerPageTitle({ text: stripCardMarkers(prose), question, untitled: getStoreTranslator(chatCopy)('answerPage.untitled') })
  const written = blocksOf([stripDirectives(lead, strip), withCards(withoutOpeningTitle(prose, title), cards)])
  const { text, list } = await withSourcesInPlace(written, documents, place, sourceLabels)
  return {
    title,
    text,
    sources: list,
    sourcesHeading: split.heading ?? sourceLabels.heading,
  }
}

const heading = (level: number, words: string): string => `${'#'.repeat(level)} ${escapeInline(words)}`

/** An answer as a page of its own: the text without anything only the chat can draw, each source behind the words it proves. */
export async function answerAsPage(answer: KeptAnswer): Promise<AnswerPage> {
  const { title, text, sources, sourcesHeading } = await partsOf(answer)
  return { title, markdown: blocksOf([text, ...(sources ? [heading(2, sourcesHeading), sources] : [])]) }
}

export async function answerAsSection(answer: KeptAnswer): Promise<AnswerPage> {
  const { title, text, sources, sourcesHeading } = await partsOf(answer)
  return {
    title,
    markdown: blocksOf([
      heading(SECTION_LEVEL, title),
      headingsBelow(SECTION_LEVEL, text),
      ...(sources ? [heading(SECTION_LEVEL + 1, sourcesHeading), sources] : []),
    ]),
  }
}
