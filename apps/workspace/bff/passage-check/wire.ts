import { z } from 'zod'
import type { PageRegion } from '@/shared/page-region'
import type { SourceKind } from '@/lib/source-kinds'

export const MOST_QUOTES = 20
const LONGEST_QUOTE = 2_000
const LONGEST_ANSWER = 20_000

export const passageCheckSchema = z
  .object({
    question: z.string().trim().min(1).max(2_000).optional().describe('The question that was answered, shown above the answer.'),
    answer: z
      .string()
      .trim()
      .min(1)
      .max(LONGEST_ANSWER)
      .optional()
      .describe('The answer as Markdown, citing each quote by its `number` in square brackets, as in "at least 1.20 m [1]".'),
    quotes: z
      .array(
        z
          .object({
            number: z.number().int().min(1).max(99).optional().describe('The number the answer cites it by; its place in the list when left out.'),
            documentId: z.guid().describe('The document it is quoted from: `id` from document-list, workspace-search, document-find or knowledge-search (base knowledge included).'),
            page: z.number().int().min(1).optional().describe('The page it stands on. Left out, the whole document is searched.'),
            quote: z.string().trim().min(4).max(LONGEST_QUOTE).describe('The words exactly as the document prints them, in its own language; "[...]" for what was left out.'),
          })
          .strict(),
      )
      .min(1)
      .max(MOST_QUOTES),
  })
  .strict()
export type PassageCheckRequest = z.infer<typeof passageCheckSchema>

/** `verbatim`: the words stand there. `absent`: they do not. `unread`: the text cannot be compared (not read yet, or a held copy). `no-document`: neither a document of the person nor base knowledge released to their office. `not-checked`: the day's checks of a licensed copy are used up; nothing is known about the quote. */
export const QUOTE_VERDICTS = ['verbatim', 'absent', 'unread', 'no-document', 'not-checked'] as const
export type QuoteVerdict = (typeof QUOTE_VERDICTS)[number]

export interface CheckedQuote {
  numbers: number[]
  documentId: string
  storedDocumentId?: string
  name: string
  kind?: SourceKind
  page?: number
  quote: string
  verdict: QuoteVerdict
  reason?: string
  regions?: PageRegion[]
  url?: string
}

export interface PassageCheckResult {
  state: 'completed'
  author: 'assistant'
  question: string | null
  answer: { text: string | null; sources: CheckedQuote[] }
}
