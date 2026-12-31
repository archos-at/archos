'use client'

import {
  type FC,
  memo,
  useCallback,
  useMemo,
  useState,
  useRef,
  useEffect,
} from 'react'
import { MessageSquare, Plus, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CountPill } from '@/components/ui/count-pill'
import { EmptyState } from '@/components/ui/empty-state'
import { ItemList } from '@/components/ui/item'
import { useRailChats } from '@/components/shell/rail-chats'
import { RecentChatsSection } from './sessions-panel/recent-chats-section'
import { SearchField } from '@/components/ui/search-field'
import { SectionLabel } from '@/components/ui/section-label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useBackCloses } from '@/hooks/use-back-closes'
import { PageSheet } from '@/components/ui/page-sheet'
import { AnimatePresence } from '@/components/motion'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useSaidInChats } from '../hooks/use-said-in-chats'
import { useLocale, useTranslations } from '@/i18n'
import { researchCopy } from '@/i18n/namespaces/research'
import { useLayoutStore } from '../store'
import { useChatStore } from '@/features/chat/store'
import { DeleteConfirmationModal } from './DeleteConfirmationModal'
import { DeleteAllSessionsConfirmationModal } from './DeleteAllSessionsConfirmationModal'
import { groupSessionsByDate } from '../lib/group-sessions-by-date'
import { SCOPE_LABEL_KEY, historyScopes, inHistoryScope, isHistoryScope, type HistoryScope } from '../lib/history-scope'
import type { Session } from '../types'
import { SessionItem } from './sessions-panel/session-item'

interface SessionsPanelProps {
  sessions?: Session[]
  selectedSessionId?: string
  onSelectSession?: (sessionId: string, messageId?: string) => void
  onNewSession?: () => void
  onDeleteSession?: (sessionId: string) => void | Promise<void>
  onDeleteAllSessions?: () => void | Promise<void>
  onRenameSession?: (sessionId: string, newTitle: string) => void
  side?: 'personal' | 'project'
  /** The project whose chats these are; none on the personal side. */
  projectId?: string | null
}

export const SessionsPanel: FC<SessionsPanelProps> = memo(function SessionsPanel({
  sessions = [],
  selectedSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onDeleteAllSessions,
  onRenameSession,
  side = 'personal',
  projectId = null,
}) {
  const t = useTranslations(researchCopy)
  const { locale } = useLocale()
  const isMobile = useIsMobile()
  const isSessionsPanelOpen = useLayoutStore((s) => s.isSessionsPanelOpen)
  const setSessionsPanelOpen = useLayoutStore((s) => s.setSessionsPanelOpen)

  const anySessionBusy = useChatStore((s) => s.hasAnyBusySession())
  const [searchQuery, setSearchQuery] = useState('')
  const [scopeFilter, setScopeFilter] = useState<HistoryScope>('all')
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [deleteAllModalOpen, setDeleteAllModalOpen] = useState(false)
  const [sessionToDelete, setSessionToDelete] = useState<string | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!isSessionsPanelOpen) {
      setSearchQuery('')
      setScopeFilter('all')
    }
  }, [isSessionsPanelOpen])

  const handleDeleteClick = useCallback((sessionId: string) => {
    setSessionToDelete(sessionId)
    setDeleteModalOpen(true)
  }, [])

  const handleConfirmDelete = useCallback(async () => {
    if (!sessionToDelete) return
    await onDeleteSession?.(sessionToDelete)
    setSessionToDelete(null)
  }, [sessionToDelete, onDeleteSession])

  const handleDeleteAllClick = useCallback(() => {
    setDeleteAllModalOpen(true)
  }, [])

  const handleConfirmDeleteAll = useCallback(async () => {
    await onDeleteAllSessions?.()
  }, [onDeleteAllSessions])

  const handleClose = useCallback(() => {
    setSessionsPanelOpen(false)
  }, [setSessionsPanelOpen])

  const handleNewSession = useCallback(() => {
    onNewSession?.()
    handleClose()
  }, [onNewSession, handleClose])


  const handleClearSearch = useCallback(() => {
    setSearchQuery('')
    searchInputRef.current?.focus()
  }, [])

  const untitledLabel = t('sessionsPanel.untitledSession')
  const trimmedQuery = searchQuery.trim()
  const isSearching = trimmedQuery !== ''
  const said = useSaidInChats(isSessionsPanelOpen ? trimmedQuery : '', projectId)
  const saidIn = said.byChat

  const handleSessionClick = useCallback(
    (sessionId: string) => {
      const messageId = saidIn.get(sessionId)?.messageId
      if (messageId) onSelectSession?.(sessionId, messageId)
      else onSelectSession?.(sessionId)
      handleClose()
    },
    [onSelectSession, handleClose, saidIn]
  )

  const railChats = useRailChats()
  const recentChats = useMemo(
    () => (isMobile && !isSearching && scopeFilter === 'all' ? (railChats?.items ?? []) : []),
    [isMobile, isSearching, scopeFilter, railChats]
  )
  const openRecent = useCallback(
    (id: string) => {
      railChats?.onOpen?.(id)
      handleClose()
    },
    [railChats, handleClose]
  )

  const scopes = useMemo(() => historyScopes(sessions), [sessions])

  const scope: HistoryScope = scopes.some((offered) => offered.scope === scopeFilter) ? scopeFilter : 'all'

  const filteredSessions = useMemo(() => {
    const words = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean)
    const shownAbove = new Set(recentChats.map((chat) => chat.id))
    return sessions.filter((s) => {
      if (shownAbove.has(s.id)) return false
      if (!inHistoryScope(s, scope)) return false
      if (saidIn.has(s.id)) return true
      const title = (s.title.trim() || untitledLabel).toLowerCase()
      return words.every((word) => title.includes(word))
    })
  }, [sessions, scope, trimmedQuery, untitledLabel, recentChats, saidIn])

  const todayLabel = t('sessionsPanel.today')
  const groupedSessions = useMemo(
    () =>
      groupSessionsByDate(
        filteredSessions,
        {
          today: todayLabel,
          yesterday: t('sessionsPanel.yesterday'),
        },
        locale
      ),
    [filteredSessions, t, todayLabel, locale]
  )
  const hasSessions = sessions.length > 0
  const deleteAllLabel =
    side === 'personal' ? t('sessionsPanel.deleteAllPersonal') : t('sessionsPanel.deleteAllProject')
  const isEmptyState = filteredSessions.length === 0 && recentChats.length === 0

  useBackCloses(isSessionsPanelOpen, handleClose)

  return (
    <PageSheet
      open={isSessionsPanelOpen}
      onOpenChange={(next) => {
        if (!next) handleClose()
      }}
      title={t('sessionsPanel.title')}
      subtitle={
        hasSessions
          ? sessions.length === 1
            ? t('sessionsPanel.countLabelOne')
            : t('sessionsPanel.countLabel', { count: sessions.length })
          : undefined
      }
      closeLabel={t('sessionsPanel.close')}
      initialFocusRef={isMobile ? undefined : searchInputRef}
      bodyClassName="flex min-h-0 flex-col"
    >
      {/* ---- Pinned block: the controls that must never scroll away ----
          The sheet's width is the place; the centred `max-w-3xl` column is the
          measure — the same geometry as the Inbox sheet, applied per band so
          the footer's border can still run edge to edge. */}
      <div className="shrink-0 px-4 pb-3 pt-4 md:px-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
          <Button
            variant="secondary"
            className="h-9 w-full justify-start gap-2 pointer-coarse:h-11"
            onClick={handleNewSession}
            aria-label={t('sessionsPanel.startNewSession')}
            title={t('sessionsPanel.startNewSession')}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span className="text-sm font-medium">{t('sessionsPanel.newSessionButton')}</span>
          </Button>

          {/* No list, nothing to search — the field would be a control that can
              only ever return nothing. */}
          {hasSessions && (
            <div className="flex flex-col gap-1.5">
              {/* Same molecule as every other search in the product (`DataToolbar`,
                  file search). `type="text"` so specs still query a textbox;
                  `inputRef` receives the sheet's initial focus (desktop). */}
              <SearchField
                type="text"
                inputRef={searchInputRef}
                value={searchQuery}
                onChange={setSearchQuery}
                onClear={handleClearSearch}
                placeholder={t('sessionsPanel.searchPlaceholder')}
                label={t('sessionsPanel.searchAria')}
                clearLabel={t('sessionsPanel.clearSearch')}
              />
              {/* Says how much of the list the query is hiding — announced, so a
                  screen-reader user learns it without scanning the list. */}
              {isSearching && (
                <p className="text-muted-foreground px-0.5 text-xs" aria-live="polite">
                  {said.looking
                    ? t('sessionsPanel.searching')
                    : t(said.failed ? 'sessionsPanel.searchResultsTitlesOnly' : 'sessionsPanel.searchResults', {
                        count: filteredSessions.length,
                        total: sessions.length,
                      })}
                </p>
              )}
            </div>
          )}

          {/* Scope filter (FB-10) — the inbox toolbar pattern. It composes with
              the search: the query still covers whichever list is showing. */}
          {scopes.length > 0 && (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={scope}
              onValueChange={(value) => {
                if (isHistoryScope(value)) setScopeFilter(value)
              }}
              aria-label={t('sessionsPanel.filterAria')}
            >
              {scopes.map((offered) => (
                <ToggleGroupItem key={offered.scope} value={offered.scope}>
                  {t(SCOPE_LABEL_KEY[offered.scope])}
                  {offered.count !== null && <CountPill count={offered.count} />}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
        </div>
      </div>

      {/* ---- The one scrolling region ----
          `scroll-fade-bottom` dissolves the last row at the edge instead of
          guillotining it (design language, "Scroll boundaries"). No row
          stagger, deliberately: the user opened this to reach a specific row,
          and a cascade delays precisely the row they are reaching for — the
          sheet's own rise is the arrival. */}
      <div className="scroll-fade-bottom flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain scroll-pt-8 px-4 pb-6 md:px-8">
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
          <RecentChatsSection chats={recentChats} onOpen={openRecent} />
          {groupedSessions.map(([dateLabel, dateSessions]) => (
              <div key={dateLabel} className="mb-4 flex flex-col gap-1.5 last:mb-0">
                {/* Sticky so the day you are scrolling through stays named. The
                    scroller is the offset parent, hence `top-0`; `-mx-2 px-2`
                    widens the opaque backing past the card's shadow so rows pass
                    UNDER it rather than beside it. */}
                <div className="sticky-head sticky top-0 z-10 -mx-2">
                  <SectionLabel className="fade-under-when-stuck bg-background block px-2 pb-1.5 pt-1">
                    {dateLabel}
                  </SectionLabel>
                </div>
                <ItemList as="ul" className="border-0 bg-card shadow-xs">
                  {/*Deleting a row removes it, so the list needs an exit —
                      which CSS cannot give it — and `layout` so the rows below
                      close the gap instead of jumping. The inbox's pattern,
                      for the same reason. */}
                  <AnimatePresence initial={false} mode="popLayout">
                    {dateSessions.map((session) => (
                      <SessionItem
                        key={session.id}
                        session={session}
                        isSelected={selectedSessionId === session.id}
                        showRelativeTime={dateLabel === todayLabel}
                        excerpt={saidIn.get(session.id)?.excerpt}
                        query={trimmedQuery}
                        onSelect={handleSessionClick}
                        onDelete={handleDeleteClick}
                        onRename={onRenameSession}
                      />
                    ))}
                  </AnimatePresence>
                </ItemList>
              </div>
            ))}

          {isEmptyState && !said.looking && (
            <div className="flex flex-1 flex-col items-center justify-center py-8">
              {isSearching ? (
                <EmptyState
                  variant="bare"
                  icon={Search}
                  title={t('sessionsPanel.noMatching')}
                  description={t('sessionsPanel.noMatchingDescription', { query: trimmedQuery })}
                  action={
                    <Button variant="secondary" size="sm" onClick={handleClearSearch}>
                      {t('sessionsPanel.clearSearch')}
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  variant="bare"
                  icon={MessageSquare}
                  title={t('sessionsPanel.noSessions')}
                  description={t('sessionsPanel.noSessionsDescription')}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {/* ---- Footer: what "saved" means, and the bulk destroyer at the far end ---- */}
      <div className="bg-background shrink-0 border-t px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 md:px-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          <p className="text-muted-foreground text-xs">{t('sessionsPanel.syncedNote')}</p>
          {/* Below the list, away from "New chat": it destroys everything above it. */}
          {hasSessions && (
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive -ml-2 h-8 w-fit justify-start px-2 pointer-coarse:h-11"
              onClick={handleDeleteAllClick}
              disabled={anySessionBusy}
              aria-label={deleteAllLabel}
              title={anySessionBusy ? t('sessionsPanel.cannotDeleteBusy') : deleteAllLabel}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              <span>{t('sessionsPanel.deleteAllButton')}</span>
            </Button>
          )}
        </div>
      </div>

      <DeleteConfirmationModal
        what="session"
        open={deleteModalOpen}
        onOpenChange={setDeleteModalOpen}
        onConfirm={handleConfirmDelete}
        name={sessions.find((s) => s.id === sessionToDelete)?.title}
      />

      <DeleteAllSessionsConfirmationModal
        open={deleteAllModalOpen}
        onOpenChange={setDeleteAllModalOpen}
        onConfirm={handleConfirmDeleteAll}
        side={side}
      />
    </PageSheet>
  )
})
