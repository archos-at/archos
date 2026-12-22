'use client'

import type { JSX, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'

import { projectIdFromPathname } from '@/components/shell/org-sections'
import { PERSONAL_CHAT_PATH, railModeOf } from '@/components/shell/rail-mode'
import { readLastProjectId } from '@/components/shell/recent-projects'
import { shownSide, useRailSide } from '@/components/shell/rail-side'
import { RAIL_CHAT_LIMIT, RailChatsSource, type RailChats } from '@/components/shell/rail-chats'
import { serverSideKey, useChatStore, wasMintedHere, wasOnServerBefore } from '@/features/chat/store'
import { isOnlyInThisBrowser } from '@/features/chat/unsaved-chat'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { researchCopy } from '@/i18n/namespaces/research'
import { useSessionRows, type SessionRow } from '../hooks/use-session-rows'
import { useAuth } from '@/adapters/auth'
import { useChatDeleteFeedback } from '../hooks/use-chat-delete-feedback'
import { useLayoutStore } from '../store'
import { DeleteSessionConfirmationModal } from './DeleteSessionConfirmationModal'

export function chatPathOf(projectId: string | null): string {
  return projectId ? `/app/projects/${encodeURIComponent(projectId)}/chat` : PERSONAL_CHAT_PATH
}

export function confirmedOnSide<T extends { id: string; createdAt: Date; untouched: boolean }>(
  rows: readonly T[],
  listing: { ids: readonly string[]; since: number } | undefined,
  isOpen: (row: T) => boolean
): T[] {
  const confirmed = new Set(listing?.ids ?? [])
  return rows.filter(
    (row) =>
      !row.untouched &&
      (isOpen(row) ||
        (wasMintedHere(row.id) && !(listing && wasOnServerBefore(row.id, listing.since))) ||
        isOnlyInThisBrowser(row.id) ||
        confirmed.has(row.id) ||
        (listing !== undefined && +new Date(row.createdAt) >= listing.since))
  )
}

export function newestWithCurrent<T>(rows: readonly T[], limit: number, isCurrent: (row: T) => boolean): T[] {
  const newest = rows.slice(0, limit)
  if (newest.some(isCurrent)) return newest
  const current = rows.find(isCurrent)
  return current ? [...rows.slice(0, limit - 1), current] : newest
}

const under = (pathname: string, base: string): boolean => pathname === base || pathname.startsWith(`${base}/`)

export function RailChatsProvider({
  children,
  projectIds,
  pathname: pathnameOverride,
}: {
  children: ReactNode
  projectIds: readonly string[]
  pathname?: string
}): JSX.Element {
  const routerPathname = usePathname()
  const pathname = pathnameOverride ?? routerPathname ?? ''
  const routeMode = railModeOf(pathname)
  const pending = useRailSide((state) => state.pending)
  const shown = shownSide(pending, routeMode ? { mode: routeMode, projectId: projectIdFromPathname(pathname) } : null)
  const mode = shown?.mode ?? null
  const projectId = shown?.projectId ?? null
  const side = mode === 'project' ? projectId : null
  const sideRows = useSessionRows(side)
  const listing = useChatStore((s) => (mode === null ? undefined : s.serverSides[serverSideKey(mode, side)]))
  const loadServerConversations = useChatStore((s) => s.loadServerConversations)
  const openId = useChatStore((s) => s.currentConversation?.id ?? null)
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

  const onOpen = useCallback(
    (id: string) => {
      if (onChatPath(projectOf.get(id) ?? null)) selectConversation(id)
    },
    [onChatPath, projectOf, selectConversation]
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
  const loading = mode !== null && listing === undefined && loadingSides.has(serverSideKey(mode, side))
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
  const warmedOnMount = useRef(false)
  useEffect(() => {
    if (mode === null || warmedOnMount.current) return
    warmedOnMount.current = true
    onWarmOtherSide()
  }, [mode, onWarmOtherSide])

  const value = useMemo<RailChats | null>(() => {
    if (mode === null) return null
    return {
      items: newestWithCurrent(rows, RAIL_CHAT_LIMIT, (row) => onChatPath(row.projectId) && row.id === openId).map((row) => ({
        id: row.id,
        title: row.contentLocked ? tCollab('rightsLost.neutralTitle') : row.title.trim() || (row.titleProvisional ? '' : t('sessionsPanel.untitledSession')),
        provisional: !row.contentLocked && row.titleProvisional,
        href: `${chatPathOf(row.projectId)}?session=${encodeURIComponent(row.id)}`,
        current: onChatPath(row.projectId) && row.id === openId,
        temporary: row.temporary,
        projectId: row.projectId,
        shared: row.shared,
        locked: row.contentLocked,
        activity: row.activity,
      })),
      chatOpen: rows.some((row) => onChatPath(row.projectId) && row.id === openId),
      allHref,
      onAllHref: pathname === allHref,
      onOpen,
      onOpenAll,
      onRename: updateConversationTitle,
      onDelete: setDeleting,
      onWarmOtherSide,
      more: rows.length > RAIL_CHAT_LIMIT,
      loading,
    }
  }, [mode, rows, loading, allHref, pathname, onChatPath, openId, onOpen, onOpenAll, updateConversationTitle, onWarmOtherSide, t, tCollab])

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
    <RailChatsSource value={value}>
      {children}
      <DeleteSessionConfirmationModal
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={confirmDelete}
        sessionTitle={rows.find((row) => row.id === deleting)?.title || t('sessionsPanel.untitledSession')}
      />
    </RailChatsSource>
  )
}
