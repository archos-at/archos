import { z } from 'zod'
import type { TextSpan } from './find-passage'

export const MAX_PASSAGE_CHARS = 2000
export const PASSAGE_CONTEXT_CHARS = 64

export const passageSchema = z
  .object({
    exact: z
      .string()
      .min(1)
      .max(MAX_PASSAGE_CHARS)
      .refine((text) => text.trim().length > 0, 'a passage has words')
      .describe('The words the mark is about, as they read in the text file.'),
    prefix: z
      .string()
      .max(PASSAGE_CONTEXT_CHARS)
      .default('')
      .describe(`Up to ${PASSAGE_CONTEXT_CHARS} characters just before them, to tell apart words that occur twice.`),
    suffix: z.string().max(PASSAGE_CONTEXT_CHARS).default('').describe(`Up to ${PASSAGE_CONTEXT_CHARS} characters just after them.`),
  })
  .strict()
export type Passage = z.output<typeof passageSchema>

export const placeOnPassage = (passage: Passage) => ({ page: 1, shape: 'point' as const, x: 0.5, y: 0.5, w: null, h: null, passage })

export function checkPassageAnchor(
  value: { passage?: unknown; viewpoint?: unknown; page: number; shape: string; finding?: unknown },
  context: z.RefinementCtx
) {
  if (value.passage === undefined) return
  if (value.page !== 1 || value.shape !== 'point') {
    context.addIssue({ code: 'custom', message: 'a mark on a passage is a point on page 1', path: ['passage'] })
  }
  if (value.finding != null) context.addIssue({ code: 'custom', message: 'a finding sits on a page, not on a passage', path: ['passage'] })
  if (value.viewpoint !== undefined) context.addIssue({ code: 'custom', message: 'a mark has a passage or a view, not both', path: ['passage'] })
}

export const passageColumns = (passage: Passage | null | undefined) => ({
  passageExact: passage?.exact ?? null,
  passagePrefix: passage ? passage.prefix || null : null,
  passageSuffix: passage ? passage.suffix || null : null,
})

export const passageOfRow = (row: {
  passageExact: string | null
  passagePrefix: string | null
  passageSuffix: string | null
}): Passage | null => (row.passageExact === null ? null : { exact: row.passageExact, prefix: row.passagePrefix ?? '', suffix: row.passageSuffix ?? '' })

export function quoteOf(text: string, span: TextSpan): Passage {
  return {
    exact: text.slice(span.start, span.end),
    prefix: text.slice(Math.max(0, span.start - PASSAGE_CONTEXT_CHARS), span.start),
    suffix: text.slice(span.end, span.end + PASSAGE_CONTEXT_CHARS),
  }
}
