'use client'

import type { JSX, ReactNode } from 'react'
import { useCallback, useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'

import { under } from '@/components/shell/org-sections'
import { PERSONAL_CHAT_PATH } from '@/components/shell/rail-mode'
import { readLastProjectId } from '@/components/shell/recent-projects'
import { shownSide, useRailSide, type RailSide } from '@/components/shell/rail-side'
import { useStandingSide } from '@/components/shell/use-standing-side'
import { railChatsOf } from '@/components/shell/rail-chat-order'
import { RAIL_CHAT_LIMIT, RailChatsSource, type RailChats } from '@/components/shell/rail-chats'
import { confirmedOnSide } from '@/features/chat/confirmed-on-side'
import { serverSideKey, useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { researchCopy } from '@/i18n/namespaces/research'
import { useCallingChats, useSessionRows, type SessionRow } from '../hooks/use-session-rows'
import { useAuth } from '@/adapters/auth'
import { useLiveEvents } from '@/features/collaboration/live-events'
import { useChatDeleteFeedback } from '../hooks/use-chat-delete-feedback'
import { useLayoutStore } from '../store'
import { DeleteConfirmationModal } from './DeleteConfirmationModal'

export function chatPathOf(projectId: string | null): string {
  return projectId ? `/app/projects/${encodeURIComponent(projectId)}/chat` : PERSONAL_CHAT_PATH
}

const REFRESH_AFTER_MS = 800

interface Opening {
  id: string
  path: string
  from: string
  openBefore: string | null
}

/** Loads the rail's lists again shortly after something changed in them; several changes at once ask once. */
function useRailRefresh(load: () => void): () => void {
  const loadLatest = useEffectEvent(load)
  const expireServerSides = useChatStore((s) => s.expireServerSides)
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    if (changes === 0) return
    const timer = setTimeout(() => {
      expireServerSides()
      loadLatest()
    }, REFRESH_AFTER_MS)
    return () => clearTimeout(timer)
  }, [changes, expireServerSides])
  return useCallback(() => setChanges((count) => count + 1), [])
}

export function RailChatsProvider({
  children,
  projectIds,
  lastSide,
  pathname: pathnameOverride,
}: {
  children: ReactNode
  projectIds: readonly string[]
  lastSide?: RailSide
  pathname?: string
}): JSX.Element {
  const routerPathname = usePathname()
  const pathname = pathnameOverride ?? routerPathname ?? ''
  const pending = useRailSide((state) => state.pending)
  const standing = useStandingSide(pathname, lastSide, projectIds)
  const { mode, projectId } = shownSide(pending, standing.side)
  const side = mode === 'project' ? projectId : null
  const sideRows = useSessionRows(side)
  const [lastProjectId, setLastProjectId] = useState<string | null>(null)
  useEffect(() => setLastProjectId(readLastProjectId(projectIds)), [projectIds, mode])
  const callingOnOtherSide = useCallingChats(mode === 'personal' ? lastProjectId : null, mode === 'project' || lastProjectId !== null)
  const listing = useChatStore((s) => s.serverSides[serverSideKey(mode, side)])
  const loadServerConversations = useChatStore((s) => s.loadServerConversations)
  const openId = useChatStore((s) => s.currentConversation?.id ?? null)
  const runIsOpen = useChatStore((s) => Boolean(s.currentConversation?.startedByAgent))
  const selectConversation = useChatStore((s) => s.selectConversation)
  const setSessionsPanelOpen = useLayoutStore((s) => s.setSessionsPanelOpen)
  const updateConversationTitle = useChatStore((s) => s.updateConversationTitle)
  const deleteConversation = useChatStore((s) => s.deleteConversation)
  const deleteFeedback = useChatDeleteFeedback()
  const router = useRouter()
  const [deleting, setDeleting] = useState<string | null>(null)
  const t = useTranslations(researchCopy)
  const tCollab = useTranslations(collaborationCopy)

  const allHref = chatPathOf(mode === 'personal' ? null : projectId)
  const onChatPath = useCallback((rowProjectId: string | null) => under(pathname, chatPathOf(rowProjectId)), [pathname])
  const rows = useMemo(
    () => {
      const isOpen = (row: SessionRow): boolean => onChatPath(row.projectId) && row.id === openId
      return confirmedOnSide(sideRows, listing, isOpen).filter((row) => !row.startedByAgent || isOpen(row))
    },
    [sideRows, listing, onChatPath, openId]
  )
  const projectOf = useMemo(() => new Map(rows.map((row) => [row.id, row.projectId])), [rows])

  const [opening, setOpening] = useState<Opening | null>(null)
  const held = opening && !pending && openId === opening.openBefore && (pathname === opening.from || under(pathname, opening.path)) ? opening : null
  if (opening && !held) setOpening(null)

  const onOpen = useCallback(
    (id: string) => {
      const path = chatPathOf(projectOf.get(id) ?? null)
      setOpening({ id, path, from: pathname, openBefore: openId })
      if (under(pathname, path)) selectConversation(id)
    },
    [projectOf, pathname, openId, selectConversation]
  )
  const onOpenAll = useCallback(() => setSessionsPanelOpen(true), [setSessionsPanelOpen])

  const [loadingSides, setLoadingSides] = useState<ReadonlyMap<string, number>>(() => new Map())
  const loadSide = useCallback(
    (sideProjectId: string | null): void => {
      const key = sideProjectId ? serverSideKey('project', sideProjectId) : serverSideKey('personal')
      const count = (step: 1 | -1) => (was: ReadonlyMap<string, number>) => {
        const next = new Map(was)
        const left = (was.get(key) ?? 0) + step
        if (left > 0) next.set(key, left)
        else next.delete(key)
        return next
      }
      setLoadingSides(count(1))
      const settled = (): void => setLoadingSides(count(-1))
      const load = sideProjectId ? loadServerConversations(sideProjectId, 'project') : loadServerConversations(undefined, 'personal')
      void Promise.resolve(load).then(settled, settled)
    },
    [loadServerConversations]
  )
  const loading = listing === undefined && loadingSides.has(serverSideKey(mode, side))
  const onWarmOtherSide = useCallback((): void => {
    if (mode === 'project') loadSide(null)
    const recent = mode === 'personal' ? readLastProjectId(projectIds) : null
    if (recent) loadSide(recent)
  }, [mode, loadSide, projectIds])

  const userId = useChatStore((s) => s.currentUserId)
  const setCurrentUser = useChatStore((s) => s.setCurrentUser)
  const signedInId = useAuth().user?.id ?? null
  useEffect(() => {
    if (signedInId !== null) setCurrentUser(signedInId)
  }, [signedInId, setCurrentUser])
  useEffect(() => {
    if (mode === 'personal') loadSide(null)
    else if (mode === 'project' && projectId) loadSide(projectId)
  }, [mode, projectId, loadSide, userId])
  const refreshSides = useRailRefresh(() => {
    loadSide(side)
    onWarmOtherSide()
  })
  useLiveEvents({
    enabled: userId !== null,
    onEvent: (event) => {
      if (event.kind !== 'conversation.message' && event.kind !== 'conversation.awaiting') return
      if (event.conversationId !== useChatStore.getState().chatOnScreen) refreshSides()
    },
    onRefresh: refreshSides,
  })
  const warmedOnMount = useRef(false)
  useEffect(() => {
    if (warmedOnMount.current) return
    warmedOnMount.current = true
    onWarmOtherSide()
  }, [onWarmOtherSide])

  const leaving = pending !== null
  const value = useMemo<RailChats>(() => {
    const isOpen = (row: SessionRow): boolean => (held ? row.id === held.id : onChatPath(row.projectId) && row.id === openId)
    const isCurrent = (row: SessionRow): boolean => !leaving && isOpen(row)
    return {
      items: railChatsOf(rows, RAIL_CHAT_LIMIT, isOpen).map((row) => ({
        id: row.id,
        title: row.contentLocked ? tCollab('rightsLost.neutralTitle') : row.title.trim() || (row.titleProvisional ? '' : t('sessionsPanel.untitledSession')),
        provisional: !row.contentLocked && row.titleProvisional,
        href: `${chatPathOf(row.projectId)}?session=${encodeURIComponent(row.id)}`,
        current: isCurrent(row),
        temporary: row.temporary,
        projectId: row.projectId,
        shared: row.shared,
        locked: row.contentLocked,
        activity: row.activity,
        lastAt: new Date(row.date).toISOString(),
      })),
      chatOpen: rows.some(isCurrent) || (!leaving && !held && runIsOpen && onChatPath(side)),
      openingPath: held?.path,
      allHref,
      onAllHref: pathname === allHref,
      onOpen,
      onOpenAll,
      onRename: updateConversationTitle,
      onDelete: setDeleting,
      onWarmOtherSide,
      callingOnOtherSide,
      loading,
    }
  }, [leaving, held, runIsOpen, side, rows, loading, allHref, pathname, onChatPath, openId, onOpen, onOpenAll, updateConversationTitle, onWarmOtherSide, callingOnOtherSide, t, tCollab])

  // Deferred, so a list that lands while the page is still hydrating does not throw its server HTML away; what a press changes shows at once.
  const pressed = [allHref, pathname, openId, held?.id, leaving].join('|')
  const latest = useMemo(() => ({ pressed, value }), [pressed, value])
  const deferred = useDeferredValue(latest)
  const shown = deferred.pressed === pressed ? deferred.value : value

  const confirmDelete = async (): Promise<void> => {
    if (!deleting) return
    const deletedChatPath = chatPathOf(projectOf.get(deleting) ?? null)
    const wasOpen = deleting === openId
    try {
      await deleteConversation(deleting)
    } catch (error) {
      deleteFeedback.failed(error, 'one')
      throw error
    }
    if (under(pathname, deletedChatPath) && wasOpen) router.replace(deletedChatPath)
    setDeleting(null)
  }

  return (
    <RailChatsSource value={shown}>
      {children}
      <DeleteConfirmationModal
        what="session"
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={confirmDelete}
        name={rows.find((row) => row.id === deleting)?.title || t('sessionsPanel.untitledSession')}
      />
    </RailChatsSource>
  )
}
