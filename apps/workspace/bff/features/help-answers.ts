import 'server-only'
import type { z } from 'zod'
import type { Locale } from '@/i18n/config'
import { NotFoundError } from '@/lib/api/errors'
import { asFeatureId, featureHelp, helpEntries, useCasesHelp, type HelpLink } from './help'
import type { Holder } from './held'
import { findHelp } from './help-search'
import type { StepPart } from './help-text'
import type { HelpAnswer, HelpPageRow, helpQuerySchema } from './help-wire'

const row = ({ page, title, summary, href }: HelpLink): HelpPageRow => ({ page, title, summary, href })
const inWords = (step: readonly StepPart[]): string => step.map((part) => ('control' in part ? `"${part.control}"` : part.words)).join('')

export function answerHelp(reader: Holder, { page, query, projectId, locale }: z.output<typeof helpQuerySchema>): HelpAnswer {
  if (page) return readPage(reader, page, { projectId: projectId ?? null, locale })
  const entries = helpEntries(reader, locale)
  return { read: null, pages: (query ? findHelp(entries, query) : entries).map(row) }
}

function readPage(reader: Holder, page: string, { projectId, locale }: { projectId: string | null; locale: Locale }): HelpAnswer {
  const useCase = useCasesHelp(reader, locale).find((each) => each.page === page)
  if (useCase) {
    return { read: { ...row(useCase), when: [...useCase.when], steps: [], ask: null, opens: null }, pages: useCase.features.map(row) }
  }
  const id = asFeatureId(page)
  const feature = id && featureHelp(reader, id, { locale, projectId })
  if (!feature) throw new NotFoundError('No help page has this name. Leave `page` out to list them.')
  const { when, steps, ask = null, opens = null, parts, related } = feature
  return { read: { ...row(feature), when: [...when], steps: steps.map(inWords), ask, opens }, pages: [...parts, ...related].map(row) }
}
