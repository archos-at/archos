import 'server-only'
import type { z } from 'zod'
import type { Locale } from '@/i18n/config'
import { NotFoundError } from '@/lib/api/errors'
import { asFeatureId, featureHelp, helpEntries, helpByUseCase, type HelpLink, type OpenProject } from './help'
import type { Holder } from './held'
import { findHelp } from './help-search'
import type { StepPart } from './help-text'
import type { HelpAnswer, HelpPageRow, helpQuerySchema } from './help-wire'

const row = ({ page, title, summary, href }: HelpLink): HelpPageRow => ({ page, title, summary, href })
const inWords = (step: readonly StepPart[]): string => step.map((part) => ('control' in part ? `"${part.control}"` : part.words)).join('')

interface HelpAsked extends Pick<z.output<typeof helpQuerySchema>, 'page' | 'query'> {
  project: OpenProject | null
  locale: Locale
}

export function answerHelp(reader: Holder, { page, query, project, locale }: HelpAsked): HelpAnswer {
  if (page) return readPage(reader, page, { project, locale })
  const entries = helpEntries(reader, locale)
  return { read: null, pages: (query ? findHelp(entries, query) : entries).map(row) }
}

function readPage(reader: Holder, page: string, { project, locale }: Pick<HelpAsked, 'project' | 'locale'>): HelpAnswer {
  const useCase = helpByUseCase(reader, locale).find((each) => each.page === page)
  if (useCase) {
    return { read: { ...row(useCase), when: [...useCase.when], steps: [], ask: null, opens: null }, pages: useCase.features.map(row) }
  }
  const id = asFeatureId(page)
  const feature = id && featureHelp(reader, id, { locale, project })
  if (!feature) throw new NotFoundError('No help page has this name. Leave `page` out to list them.')
  const { when, steps, ask = null, opens = null, parts, related } = feature
  return { read: { ...row(feature), when: [...when], steps: steps.map(inWords), ask, opens }, pages: [...parts, ...related].map(row) }
}
