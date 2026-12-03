import { v5 as uuidv5 } from 'uuid'
import { MAX_ANNOTATION_BASIS, MAX_ANNOTATION_BODY, MAX_PROPOSALS_PER_CALL, type AnnotationProposal } from '@/lib/annotations/types'
import type { CompareRegion, RevisionVisualChanges } from '@/lib/documents/revision-compare-types'
import { changeWords } from '@/lib/documents/revision-change-words'
import { isAgentKind } from '@/lib/agent-kind'
import type { Locale } from '@/i18n/config'
import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import type { Translator } from '@/i18n/translate'

export const DEFAULT_MAX_PAGES = 3
export const MAX_PAGES_CEILING = 10
export const DEFAULT_DELAY_SECONDS = 120
const MAX_DELAY_SECONDS = 3600

export function revisionNoticeId(newerId: string, olderId: string): string {
  return uuidv5(`grid:revision-notice:${newerId}:${olderId}`, uuidv5.URL)
}

export function revisionNoticeMessageId(noticeId: string): string {
  return uuidv5(`grid:revision-notice-message:${noticeId}`, uuidv5.URL)
}

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number.parseInt(raw ?? '', 10)
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

export function maxNoticePages(env: Record<string, string | undefined> = process.env): number {
  return boundedInt(env.REVISION_NOTICE_MAX_PAGES, DEFAULT_MAX_PAGES, 1, MAX_PAGES_CEILING)
}

export function noticeDelaySeconds(env: Record<string, string | undefined> = process.env): number {
  return boundedInt(env.REVISION_NOTICE_DELAY_SECONDS, DEFAULT_DELAY_SECONDS, 0, MAX_DELAY_SECONDS)
}

export function pagesToCompare(
  changed: { pages: readonly number[]; newerPageCount: number; comparable: boolean },
  maxPages: number,
): { pages: number[]; skipped: number[] } {
  if (!changed.comparable) {
    const count = Math.max(1, Math.min(maxPages, changed.newerPageCount || maxPages))
    return { pages: Array.from({ length: count }, (_, index) => index + 1), skipped: [] }
  }
  const sorted = [...new Set(changed.pages)].sort((a, b) => a - b)
  return { pages: sorted.slice(0, maxPages), skipped: sorted.slice(maxPages) }
}

export interface PageComparison {
  page: number
  changes: RevisionVisualChanges
}

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, ' ').trim()
  return one.length <= max ? one : `${one.slice(0, max - 1).trimEnd()}…`
}

export interface NoticeWords {
  notice: Translator
  files: Translator
}

export const noticeWords = (locale: Locale): NoticeWords => ({
  notice: translatorFor(planChecksCopy, locale, 'notice'),
  files: translatorFor(filesCopy, locale),
})

function sentenceFor(changes: RevisionVisualChanges, index: number): string | null {
  if (changes.regions[index]?.change || changes.summary.length !== changes.regions.length) return null
  return changes.summary[index]?.trim() || null
}

const regionLabel = (region: CompareRegion, words: NoticeWords): string =>
  (region.change ? changeWords(words.files, region.change) : region.label).trim().replace(/[.!]+$/, '')

export function markBody(region: CompareRegion, sentence: string | null, olderName: string, words: NoticeWords): string {
  const label = regionLabel(region, words)
  const older = clip(olderName, 120)
  const said = sentence && sentence.toLowerCase() !== label.toLowerCase() ? sentence : null
  const body = said ? words.notice('markBodySaid', { older, label, sentence: said }) : words.notice('markBody', { older, label })
  return clip(body, MAX_ANNOTATION_BODY)
}

export function markBasis(page: number, olderName: string, words: NoticeWords): string {
  return clip(words.notice('markBasis', { older: clip(olderName, 160), page }), MAX_ANNOTATION_BASIS)
}

export interface ExistingMark {
  page: number
  x: number
  y: number
  w: number | null
  h: number | null
  body: string
  authorKind: string
}

const samePlace = (mark: ExistingMark, proposal: AnnotationProposal): boolean =>
  isAgentKind(mark.authorKind) &&
  mark.page === proposal.page &&
  mark.body.trim() === proposal.body.trim() &&
  Math.abs(mark.x - proposal.x) < 1e-4 &&
  Math.abs(mark.y - proposal.y) < 1e-4 &&
  Math.abs((mark.w ?? 0) - (proposal.w ?? 0)) < 1e-4 &&
  Math.abs((mark.h ?? 0) - (proposal.h ?? 0)) < 1e-4

export function alreadyProposed<T extends ExistingMark>(
  found: readonly AnnotationProposal[],
  existing: readonly T[],
): T[] {
  const marks: T[] = []
  for (const proposal of found) {
    const mark = existing.find((candidate) => samePlace(candidate, proposal) && !marks.includes(candidate))
    if (mark) marks.push(mark)
  }
  return marks
}

export function proposalsFrom(
  comparisons: readonly PageComparison[],
  olderName: string,
  words: NoticeWords,
  existing: readonly ExistingMark[] = [],
): AnnotationProposal[] {
  const proposals: AnnotationProposal[] = []
  for (const { page, changes } of [...comparisons].sort((a, b) => a.page - b.page)) {
    changes.regions.forEach((region, index) => {
      const proposal: AnnotationProposal = {
        page,
        shape: 'region',
        x: region.x,
        y: region.y,
        w: Math.min(region.w, 1 - region.x),
        h: Math.min(region.h, 1 - region.y),
        kind: 'hint',
        body: markBody(region, sentenceFor(changes, index), olderName, words),
        basis: markBasis(page, olderName, words),
      }
      if (!existing.some((mark) => samePlace(mark, proposal))) proposals.push(proposal)
    })
  }
  return proposals.slice(0, MAX_PROPOSALS_PER_CALL)
}

const pageList = (pages: readonly number[], words: NoticeWords): string =>
  words.notice('pages', { count: pages.length, list: pages.join(', ') })

export function noticeMessage(
  input: {
    newerName: string
    olderName: string
    compared: readonly number[]
    skipped: readonly number[]
    proposals: readonly AnnotationProposal[]
  },
  words: NoticeWords,
): string {
  const { proposals } = input
  const t = words.notice
  const lines = [
    t('revisionIntro', {
      newer: input.newerName,
      older: input.olderName,
      pages: pageList(input.compared, words),
      count: proposals.length,
    }),
    '',
    ...proposals.map((proposal, index) => t('item', { index: index + 1, page: proposal.page, body: proposal.body })),
  ]
  if (input.skipped.length > 0) lines.push('', t('revisionSkipped', { pages: pageList(input.skipped, words) }))
  lines.push('', t('revisionClosing'))
  return lines.join('\n')
}

export function noticeExcerpt(proposals: readonly AnnotationProposal[], words: NoticeWords): string | null {
  const first = proposals[0]
  return first ? clip(words.notice('excerpt', { page: first.page, body: first.body }), 200) : null
}
