import { z } from 'zod'
import { defaultLocale, locales } from '@/i18n/config'

export const helpQuerySchema = z.object({
  page: z.string().min(1).max(100).optional().describe('The page to read, as listed: a feature (`docs.measure`) or a use case (`run-project`).'),
  query: z.string().trim().min(1).max(200).optional().describe('Without `page`: words a page must all mention; omit for every page.'),
  projectId: z.guid().optional().describe('The project that `opens` leads into.'),
  locale: z.enum(locales).default(defaultLocale).describe('The language to answer in: the person’s.'),
})

/** A help page as it is listed. `page` is a feature (`docs.measure`) or a use case (`run-project`). */
export interface HelpPageRow {
  page: string
  title: string
  summary: string
  href: string
}

export interface HelpPageText extends HelpPageRow {
  when: string[]
  /** What the reader clicks, one step each; names of controls stand in quotes. Empty on a use case. */
  steps: string[]
  /** A message that gets it done in the chat. */
  ask: string | null
  /** Where the feature opens in the app. */
  opens: string | null
}

export interface HelpAnswer {
  read: HelpPageText | null
  /** Every page, those the query found, or those the page read leads to. */
  pages: HelpPageRow[]
}
