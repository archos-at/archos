import type { Heading, RootContent } from 'mdast'
import { plainTextOf } from '@/features/documents/pages/lib/page-syntax'
import { MAX_PAGE_TITLE } from '@/lib/pages/page-limits'
import { pageTree } from '@/lib/text/page-tree'

const QUESTION_LENGTH = 80
const CITATION_NUMBERS = /\s*\[\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*\]/g
const NOT_IN_A_FILE_NAME = /\s*[/\\]\s*/g

const oneLine = (text: string): string => text.replace(/[\s\p{Cc}]+/gu, ' ').trim()

function shortened(text: string, most: number): string {
  if (text.length <= most) return text
  const cut = text.slice(0, most)
  const space = cut.lastIndexOf(' ')
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, '')}…`
}

const asTitle = (text: string, most: number): string => shortened(oneLine(text.replace(NOT_IN_A_FILE_NAME, '-')), most)

export const titleOfHeading = (heading: Heading): string => asTitle(plainTextOf(heading).replace(CITATION_NUMBERS, ''), MAX_PAGE_TITLE - 1)

const isHeading = (block: RootContent): block is Heading => block.type === 'heading'

export interface TitleSource {
  text: string
  question: string | null
  untitled: string
}

/** What a page made of an answer is called: its first heading, else what was asked. */
export function answerPageTitle({ text, question, untitled }: TitleSource): string {
  const headings = pageTree(text).tree.children.filter(isHeading).map(titleOfHeading)
  const asked = (question ?? '').split('\n').find((line) => line.trim() !== '') ?? ''
  return headings.find(Boolean) || asTitle(asked, QUESTION_LENGTH) || untitled
}
