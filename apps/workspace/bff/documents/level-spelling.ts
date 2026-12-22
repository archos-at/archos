import 'server-only'
import { correctedText, initialsOf } from '@/lib/search/spelling'
import { listDocumentLevelPage, listLevelNameWords, type CompleteLevelPage } from './repository'

export const withNearestSpelling: CompleteLevelPage = async (page, shelf, organizationId, options) => {
  const { q, cursor } = options.level
  if (page.rows.length > 0 || !q || cursor) return page
  const initials = initialsOf(q)
  if (initials.length === 0) return page
  const suggestion = correctedText(q, await listLevelNameWords(shelf, organizationId, options, initials))
  if (!suggestion) return page
  const { rows } = await listDocumentLevelPage(shelf, organizationId, { ...options, level: { ...options.level, q: suggestion, limit: 1 } })
  return rows.length > 0 ? { ...page, suggestion } : page
}
