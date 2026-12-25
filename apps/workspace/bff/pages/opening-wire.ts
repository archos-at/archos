import type { CalloutTone, CardDirective } from '@/lib/text/page-directives'

export interface OpeningRun {
  text: string
  look?: 'strong' | 'link' | 'code'
}

export type OpeningBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; runs: OpeningRun[] }
  | { kind: 'text' | 'quote' | 'toggle'; runs: OpeningRun[] }
  | { kind: 'item'; mark: 'bullet' | 'done' | 'open' | number; depth: number; runs: OpeningRun[] }
  | { kind: 'callout'; tone: CalloutTone; icon: string | null; blocks: OpeningBlock[] }
  | { kind: 'columns'; columns: OpeningBlock[][] }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'picture'; documentId: string }
  | { kind: 'card'; card: CardDirective; title: string }
  | { kind: 'code'; text: string }
  | { kind: 'drawing' | 'rule' }

/** How a page starts, for a small picture of it. An empty list is an empty page. */
export type PageOpening = OpeningBlock[]
