import type { Heading, Nodes, Paragraph, TableRow } from 'mdast'
import type { TextDirective } from 'mdast-util-directive'
import { wordsIn } from '@/lib/annotations/document-words'
import { excerptAround } from '@/lib/text/excerpt'
import { withoutCitations } from '@/lib/text/page-citations'
import { PERSON_DIRECTIVE } from '@/lib/text/page-directives'
import { pageTree } from '@/lib/text/page-tree'

const EXCERPT_LETTERS = 160

export interface NamedPerson {
  readonly targetId: string
  readonly display: string
  readonly excerpt: string
}

type Line = Paragraph | Heading | TableRow

const isLine = (node: Nodes): node is Line => node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableRow'
const isPerson = (node: Nodes): node is TextDirective => node.type === 'textDirective' && node.name === PERSON_DIRECTIVE

function found<Wanted extends Nodes>(node: Nodes, isWanted: (node: Nodes) => node is Wanted): Wanted[] {
  if (isWanted(node)) return [node]
  return 'children' in node ? node.children.flatMap((child) => found(child, isWanted)) : []
}

function lineInWords(line: Line, source: string): string {
  const parts = line.type === 'tableRow' ? line.children : [line]
  return parts
    .map((part) => wordsIn(part, source, '@').trim())
    .filter((words) => words !== '')
    .join(' · ')
}

export function peopleNamedIn(markdown: string): NamedPerson[] {
  if (!markdown.includes(`:${PERSON_DIRECTIVE}[`)) return []
  const { source, tree } = pageTree(withoutCitations(markdown))
  const named = new Map<string, NamedPerson>()
  for (const line of found(tree, isLine)) {
    for (const person of found(line, isPerson)) {
      const targetId = person.attributes?.user?.trim() ?? ''
      const display = wordsIn(person, source).trim()
      if (targetId === '' || person.children.length === 0 || display === '' || named.has(targetId)) continue
      named.set(targetId, { targetId, display, excerpt: excerptAround(lineInWords(line, source), `@${display}`, EXCERPT_LETTERS) })
    }
  }
  return [...named.values()]
}
