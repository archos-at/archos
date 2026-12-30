'use client'

import type { JSX } from 'react'
import { createContext, useContext } from 'react'
import type { LucideIcon } from 'lucide-react'
import { ArrowRight, Building2, CircleCheck, FileText, Folder, MessageSquare, MessageSquareWarning, RotateCw, SpellCheck } from 'lucide-react'

import { CommandGroup, CommandItem } from '@/components/ui/command'
import { useDelayedFlag } from '@/hooks/use-transient-flag'
import { useLocale, useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { cn } from '@/lib/utils'
import { SEARCH_KINDS, type SearchHit, type SearchKind, type SearchResponse, type SearchScopeQuery } from '@/lib/search/search-wire'
import { PALETTE_HITS_PER_KIND } from '../hooks/use-palette-search'
import type { OpenedEntry } from '../lib/recent-opened'
import { hitHref } from '../lib/search-hrefs'
import {
  PALETTE_HIT_CLASS,
  PALETTE_STALE_CLASS,
  PaletteEmpty,
  PaletteGlyph,
  PaletteGroupHeading,
  PaletteHitsSkeleton,
  PaletteLabel,
  PaletteScopeLine,
  PaletteStatusLine,
} from './palette-atoms'
import { ResultRowFrameProvider, type ResultRowFrameProps } from './search-atoms'
import { HitRow, HitScopeProvider } from './search-result-list'
import { understoodNone } from './understood-chips'

export const PALETTE_SEARCH_VALUE_PREFIX = 'search:'
export const PALETTE_ALL_RESULTS_VALUE = `${PALETTE_SEARCH_VALUE_PREFIX}all`
export const PALETTE_SUGGESTION_VALUE = `${PALETTE_SEARCH_VALUE_PREFIX}suggestion`
export const PALETTE_RETRY_VALUE = `${PALETTE_SEARCH_VALUE_PREFIX}retry`
const hitValue = (href: string): string => `${PALETTE_SEARCH_VALUE_PREFIX}hit:${href}`
export const paletteHitValue = (hit: SearchHit): string => hitValue(hitHref(hit))
export const isPaletteHitValue = (value: string): boolean => value.startsWith(`${PALETTE_SEARCH_VALUE_PREFIX}hit:`)
export const paletteHitHref = (value: string): string => value.slice(`${PALETTE_SEARCH_VALUE_PREFIX}hit:`.length)

const OpenContext = createContext<(href: string) => void>(() => {})

function PaletteHitFrame({ href, testId, className, children }: ResultRowFrameProps): JSX.Element {
  const open = useContext(OpenContext)
  return (
    <CommandItem
      forceMount
      value={hitValue(href)}
      onSelect={() => open(href)}
      className={`${className} ${PALETTE_HIT_CLASS}`}
      data-testid={testId ? `palette-${testId}` : undefined}
    >
      {children}
    </CommandItem>
  )
}

export interface PaletteSearchResultsProps {
  text: string
  answered: string
  response: SearchResponse | null
  loading: boolean
  failed: boolean
  onOpen: (href: string) => void
  onRetry?: () => void
  onSuggestion?: (text: string) => void
  onPick?: (hit: SearchHit) => void
  allHref: string | null
  perKind?: number
  scope?: SearchScopeQuery
  itemClassName?: string
}

export const PALETTE_LATE_ANSWER_MS = 300
export const PALETTE_LATE_HOLD_MS = 200

export function PaletteSearchResults({
  text,
  answered,
  response,
  loading,
  failed,
  onOpen,
  onRetry,
  onSuggestion,
  onPick,
  allHref,
  perKind = PALETTE_HITS_PER_KIND,
  scope = {},
  itemClassName,
}: PaletteSearchResultsProps): JSX.Element {
  const t = useTranslations(searchCopy)
  const words = text.trim()
  const stale = answered !== words
  const highlight = response?.understood ? response.understood.terms.join(' ') : answered
  const shown = paletteHits(response, perKind)
  const anyHits = shown.length > 0
  const busy = !failed && (loading || stale)
  const late = useDelayedFlag(busy && anyHits, PALETTE_LATE_ANSWER_MS, PALETTE_LATE_HOLD_MS)
  const tCount = (kind: (typeof SEARCH_KINDS)[number]): string | null => {
    const section = response?.sections[kind]
    const shownHere = Math.min(section?.hits.length ?? 0, perKind)
    const matching = section ? section.total - (section.similar ?? 0) : 0
    const counted = section && matching > shownHere ? matching : (section?.total ?? 0)
    if (!section || counted <= shownHere) return null
    const total = section.totalIsLowerBound ? t('totalAtLeast', { count: counted }) : String(counted)
    return t('palette.ofTotal', { shown: shownHere, total })
  }
  const contentFailed = !busy && !failed && response?.contentFailed === true
  const firstAnswer = loading && !failed && response === null
  const suggestion = busy || failed ? null : (response?.suggestion ?? null)
  const empty = !busy && (failed || (response !== null && !anyHits))
  const oneProject = scope.scope === 'project' ? null : sharedProject(shown)
  const rowScope: SearchScopeQuery = oneProject ? { scope: 'project', projectId: oneProject.id } : scope
  const select = onPick
    ? (href: string): void => {
        const hit = shown.find((entry) => hitHref(entry) === href)
        if (hit) onPick(hit)
      }
    : onOpen
  return (
    <OpenContext.Provider value={select}>
      {oneProject ? <PaletteScopeLine project={oneProject.name} dimmed={late} /> : null}
      <HitScopeProvider scope={rowScope}>
      <ResultRowFrameProvider value={PaletteHitFrame}>
        {SEARCH_KINDS.map((kind) => {
          const hits = response?.sections[kind]?.hits.slice(0, perKind) ?? []
          if (hits.length === 0) return null
          return (
            <CommandGroup
              key={kind}
              heading={<PaletteGroupHeading count={tCount(kind)}>{t(`kinds.${kind}`)}</PaletteGroupHeading>}
              forceMount
              className={late ? PALETTE_STALE_CLASS : undefined}
              data-testid={`palette-group-${kind}`}
            >
              {hits.map((hit) => (
                <HitRow key={`${hit.kind}:${hit.id}`} hit={hit} text={highlight} />
              ))}
            </CommandGroup>
          )
        })}
      </ResultRowFrameProvider>
      </HitScopeProvider>
      {firstAnswer ? <PaletteHitsSkeleton /> : null}
      {allHref === null ? null : (
          <CommandGroup forceMount>
            {suggestion && onSuggestion ? (
              <CommandItem
                forceMount
                value={PALETTE_SUGGESTION_VALUE}
                onSelect={() => onSuggestion(suggestion)}
                className={itemClassName}
                data-testid="palette-search-suggestion"
              >
                <PaletteGlyph icon={SpellCheck} />
                <PaletteLabel>{t('suggestion.ask', { text: suggestion })}</PaletteLabel>
              </CommandItem>
            ) : null}
            {(failed || contentFailed) && onRetry ? (
              <CommandItem forceMount value={PALETTE_RETRY_VALUE} onSelect={onRetry} className={itemClassName} data-testid="palette-search-retry">
                <PaletteGlyph icon={RotateCw} />
                <PaletteLabel>{t('palette.retry')}</PaletteLabel>
              </CommandItem>
            ) : null}
            <CommandItem
              forceMount
              value={PALETTE_ALL_RESULTS_VALUE}
              onSelect={() => onOpen(allHref)}
              className={cn(itemClassName, 'font-medium', firstAnswer && 'data-[selected=true]:bg-transparent')}
              data-testid="palette-workspace-search"
            >
              {/* Nothing here is no promise of nothing there: the page searches with filters, and further than a few of a kind. */}
              <span className="min-w-0 truncate">{response?.projectsOnServer && !failed ? t(empty ? 'palette.searchServer' : 'palette.allAndServer') : empty ? t('palette.continueInSearch') : allResultsLabel(t, response)}</span>
              <ArrowRight className="text-muted-foreground" aria-hidden />
            </CommandItem>
          </CommandGroup>
      )}
    </OpenContext.Provider>
  )
}

export type PaletteSearchStatusProps = Pick<
  PaletteSearchResultsProps,
  'text' | 'answered' | 'response' | 'loading' | 'failed' | 'perKind' | 'scope'
> & { retryable?: boolean; inline?: boolean }

export function PaletteSearchStatus({
  text,
  answered,
  response,
  loading,
  failed,
  perKind = PALETTE_HITS_PER_KIND,
  scope = {},
  retryable = false,
  inline = false,
}: PaletteSearchStatusProps): JSX.Element | null {
  const t = useTranslations(searchCopy)
  const { locale } = useLocale()
  const words = text.trim()
  const anyHits = paletteHits(response, perKind).length > 0
  const busy = !failed && (loading || answered !== words)
  const status = failed ? t('error') : busy ? t('loading') : response && !anyHits ? t('palette.noHits') : null
  const contentFailed = !busy && !failed && response?.contentFailed === true
  if (contentFailed && (inline || anyHits)) {
    return <PaletteStatusLine testId="palette-search-status">{t(anyHits ? 'contentFailed.hits' : 'contentFailed.title')}</PaletteStatusLine>
  }
  if (inline) {
    return status ? (
      <PaletteStatusLine busy={loading && !failed} testId="palette-search-status">
        {status}
      </PaletteStatusLine>
    ) : null
  }
  if (busy || (!failed && (response === null || anyHits))) {
    return (
      <span className="sr-only" aria-live="polite" data-testid="palette-search-status">
        {status}
      </span>
    )
  }
  if (failed) return <PaletteEmpty title={t('error')} hint={retryable ? t('palette.retryHint') : undefined} testId="palette-search-status" />
  if (contentFailed) return <PaletteEmpty title={t('contentFailed.title')} hint={t('contentFailed.empty')} testId="palette-search-status" />
  const older = SEARCH_KINDS.some((kind) => response?.sections[kind]?.olderHidden)
  const reading = response?.stillReading ?? 0
  const readingHint = reading > 0 ? t('stillReading.none', { count: reading }) : null
  const narrowed = scope.scope !== undefined && scope.scope !== 'office' && scope.scope !== 'office_and_own'
  const elsewhere = response?.projectsOnServer ? t('palette.notOnServer') : null
  return (
    <PaletteEmpty
      title={t('palette.noHitsFor', { text: words })}
      hint={older ? t('older.onlyOlder') : (understoodNone(t, response?.understood, narrowed, locale) ?? readingHint ?? (elsewhere ?? (response?.suggestion ? undefined : t('palette.noHitsHint'))))}
      testId="palette-search-status"
    />
  )
}

export function sharedProject(hits: readonly SearchHit[]): { id: string; name: string } | null {
  if (hits.length < 2) return null
  let shared: { id: string; name: string } | null = null
  for (const hit of hits) {
    if (hit.kind === 'project' || !hit.projectId || !hit.projectName) return null
    if ('shelf' in hit && hit.shelf !== 'project') return null
    if (shared && shared.id !== hit.projectId) return null
    shared = { id: hit.projectId, name: hit.projectName }
  }
  return shared
}

export function paletteHits(response: SearchResponse | null, perKind: number = PALETTE_HITS_PER_KIND): SearchHit[] {
  return SEARCH_KINDS.flatMap((kind): SearchHit[] => response?.sections[kind]?.hits.slice(0, perKind) ?? [])
}

type Translate = (key: string, values?: Record<string, string | number>) => string

function allResultsLabel(t: Translate, response: SearchResponse | null): string {
  const sections = SEARCH_KINDS.map((kind) => response?.sections[kind]).filter((section) => section !== undefined)
  const total = sections.reduce((sum, section) => sum + section.total, 0)
  if (total === 0 || sections.some((section) => section.totalIsLowerBound)) return t('palette.allResults')
  return t('palette.allResultsCount', { count: total })
}

const OPENED_ICON: Record<SearchKind, LucideIcon> = {
  document: FileText,
  annotation: MessageSquareWarning,
  decision: CircleCheck,
  folder: Folder,
  project: Building2,
  conversation: MessageSquare,
}

function openedWhere(t: Translate, entry: OpenedEntry): string {
  const kind = entry.kind === 'document' ? null : t(`palette.opened.${entry.kind}`)
  const place = entry.officeShelf ? t('where.officeShelf') : entry.projectName
  return [kind, place, entry.folderName].filter((part): part is string => Boolean(part)).join(t('where.separator'))
}

export interface PaletteRecentOpenedProps {
  entries: readonly OpenedEntry[]
  onOpen: (href: string) => void
  itemClassName?: string
}

export function PaletteRecentOpened({ entries, onOpen, itemClassName }: PaletteRecentOpenedProps): JSX.Element | null {
  const t = useTranslations(searchCopy)
  if (entries.length === 0) return null
  return (
    <CommandGroup heading={t('palette.recentOpened')} forceMount data-testid="palette-recent-opened">
      {entries.map((entry) => (
        <CommandItem
          key={entry.href}
          forceMount
          value={`${PALETTE_SEARCH_VALUE_PREFIX}opened:${entry.href}`}
          onSelect={() => onOpen(entry.href)}
          className={cn(itemClassName, PALETTE_HIT_CLASS, 'gap-3')}
        >
          <PaletteGlyph icon={OPENED_ICON[entry.kind]} top />
          <PaletteLabel hint={openedWhere(t, entry) || undefined}>{entry.title}</PaletteLabel>
        </CommandItem>
      ))}
    </CommandGroup>
  )
}
